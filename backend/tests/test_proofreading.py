from copy import deepcopy
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest

from alder.models import ValidationError
from alder.proofreading.contracts import blocks, configuration, diagnostic, model_correction, shift, slice16, u16
from alder.proofreading.service import ProofreadingService


def finish(service, identifier, timeout=3):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        job = service.get(identifier)
        if job['status'] in ('completed', 'partial', 'cancelled', 'failed'):
            return job
        time.sleep(.01)
    raise AssertionError('Check did not finish')


def test_superseded_revision_preparation_is_skipped_and_does_not_hold_job_lock(service, monkeypatch):
    queued, prepared, reviewed = [], [], []
    monkeypatch.setattr(service.resources, 'capabilities', lambda: {'model':{'available':True}})
    monkeypatch.setattr(service.advanced_pool, 'submit', lambda fn,*args: queued.append((fn,args)))
    def passages(text, *_args):
        prepared.append(text)
        # Job observation/cancellation must remain available during preparation.
        with ThreadPoolExecutor(1) as observer:
            assert observer.submit(service.get, latest['id']).result(timeout=1)['status']=='running'
        yield {'start':0,'text':text,'eligible':True,'language':'en-GB'}
    monkeypatch.setattr('alder.proofreading.service.revision_passages', passages)
    monkeypatch.setattr(service, '_advanced', lambda *args: reviewed.append(args))
    first = service.start({'text':'Old sentence.','targetId':'same:revision','revision':True})
    latest = service.start({'text':'Latest sentence.','targetId':'same:revision','revision':True})
    assert prepared == []
    for fn,args in queued: fn(*args)
    assert prepared == ['Latest sentence.']
    assert service.get(first['id'])['status']=='cancelled'
    assert service.get(latest['id'])['coverage']['totalBlocks']==1
    assert len(reviewed)==1


def test_sentence_preparation_failure_reports_incomplete_coverage(service, monkeypatch):
    monkeypatch.setattr(service.resources, 'capabilities', lambda: {'model':{'available':True}})
    def failed(*args): raise RuntimeError('Synthetic preparation failure')
    monkeypatch.setattr('alder.proofreading.service.revision_passages', failed)
    job = service.start({'text':'A sentence.','targetId':'revision','revision':True})
    result = finish(service,job['id'])
    assert result['status']=='partial' and result['warnings']


@pytest.fixture
def service(tmp_path, monkeypatch):
    # These tests intentionally construct absent/damaged packs. A developer's
    # installed model override must not turn the unit fixture into a real job.
    monkeypatch.delenv('ALDER_PROOFREADING_RESOURCES', raising=False)
    instance = ProofreadingService(tmp_path / 'resources', tmp_path / 'data')
    yield instance
    instance.shutdown()


def test_unicode_offsets_and_linked_edits():
    text = '😀 He go and buy apples.'
    correction = model_correction(text, '😀 He goes and buys apples.', [])
    assert len(correction['alternatives'][0]['edits']) == 2
    result = text.encode('utf-16-le')
    for edit in reversed(correction['alternatives'][0]['edits']):
        assert slice16(text, edit['start'], edit['end']) == edit['originalText']
        result = result[:edit['start'] * 2] + edit['replacement'].encode('utf-16-le') + result[edit['end'] * 2:]
    assert result.decode('utf-16-le') == '😀 He goes and buys apples.'


@pytest.mark.parametrize('source,target', [
    ('I must attend.', 'I may attend.'), ('It costs 45 dollars.', 'It costs 54 dollars.'),
    ('We saw Alice yesterday.', 'We saw Alicia yesterday.'), ('Do not move.', 'Do move.'),
    ('Alice arrived.', 'Alicia arrived.'), ('Alice paid 27 pounds.', 'Alice paid £27.'),
    ('Correct text.', 'Correct\ntext.'), ('Hello.', ''),
])
def test_model_rejects_protected_or_structural_changes(source, target):
    assert model_correction(source, target, []) is None


def test_accepted_vocabulary_and_correct_text_are_protected():
    assert model_correction('We like Alderism.', 'We like activism.', ['Alderism']) is None
    assert model_correction('All is well.', 'All is well.', []) is None
    assert model_correction('“Not today,” she said.', '"Not today," she said.', []) is None


def test_zero_width_and_deletion_are_actions():
    item = diagnostic('the the cat', 4, 8, 'grammar', 'repeat', 'Repeated word', [''], 'rules')
    assert item['alternatives'][0]['edits'][0]['replacement'] == ''
    item = diagnostic('cats', 4, 4, 'punctuation', 'stop', 'Add punctuation', ['.'], 'rules')
    shifted = shift(deepcopy(item), 3)
    assert shifted['alternatives'][0]['edits'][0]['start'] == 7
    assert item['start'] == 4


def test_paragraph_offsets_do_not_normalize_text():
    result = list(blocks('😀 café\n\nTwo\tThree'))
    assert [item['start'] for item in result] == [0, 9, 13]
    assert result[0]['text'] == '😀 café'
    with pytest.raises(UnicodeError):
        slice16('😀', 0, 1)


def test_configuration_validation():
    assert configuration({'language': 'en-AU'})['dialect'] == 'en-AU'
    for invalid in ({'dialect': 'fr'}, {'acceptedWords': 'bad'}, {'acceptedWords': ['']}, {'style': 'true'}):
        with pytest.raises(ValidationError):
            configuration({}, invalid)


def test_missing_resources_never_report_a_clean_check(service):
    job = finish(service, service.start({'text': 'She go home.', 'targetId': 'chapter-a', 'advanced': True})['id'])
    assert job['status'] == 'partial'
    assert job['coverage']['skippedBlocks'] == 1
    assert len(job['warnings']) == 2


def test_missing_pack_retains_basic_spelling_and_personal_dictionary(service):
    result = finish(service, service.start({'text': 'This is mispelled.', 'targetId': 'a'})['id'])
    assert result['status'] == 'partial'
    spelling = [item for item in result['annotations'] if item['type'] == 'spelling']
    assert spelling[0]['originalText'] == 'mispelled'
    assert spelling[0]['alternatives'][0]['edits'][0]['replacement'] == 'misspelled'
    assert 'Full grammar and dialect checks were not performed' in result['warnings'][0]
    service.save_personal_words(['mispelled'])
    result = finish(service, service.start({'text': 'This is mispelled.', 'targetId': 'a'})['id'])
    assert not any(item['type'] == 'spelling' for item in result['annotations'])


def test_oversized_sentences_are_checked_in_full(service, monkeypatch):
    monkeypatch.setattr(service.resources, 'capabilities', lambda: {'rules': {'available': True}, 'model': {'available': False}})
    calls = []
    monkeypatch.setattr(service.rules, 'check', lambda text, config: calls.append(text) or [])
    job = finish(service, service.start({'text': 'Good.\n' + 'x' * 2500, 'targetId': 'chapter-a'})['id'])
    assert calls == ['Good.', 'x' * 2400, 'x' * 100]
    assert job['status'] == 'completed'
    assert job['coverage'] == {'totalBlocks': 3, 'checkedBlocks': 3, 'advancedBlocks': 0, 'skippedBlocks': 0}


def test_no_document_or_finding_cap(service, monkeypatch):
    monkeypatch.setattr(service.resources, 'capabilities', lambda: {'rules': {'available': True}, 'model': {'available': False}})
    calls = []
    def check(text, config):
        calls.append(text)
        return [diagnostic(text, 0, 3, 'spelling', 'test', 'Fix', ['Good'], 'rules')] if text.startswith('Bad') else []
    monkeypatch.setattr(service.rules, 'check', check)
    # Over one million characters, over 2,000 findings, and non-BMP offsets.
    text = ('Bad 😀 ' + 'word ' * 100 + '\n') * 2200
    job = finish(service, service.start({'text': text, 'targetId': 'long'})['id'], timeout=15)
    assert job['status'] == 'completed'
    assert len(job['annotations']) == 2200
    assert job['coverage']['checkedBlocks'] == 2200
    assert not job['truncated']
    last = job['annotations'][-1]
    assert slice16(text, last['start'], last['end']) == 'Bad'
    assert service.capabilities()['maximumTextLength'] is None
    assert service.capabilities()['maximumFindings'] is None


def test_basic_checker_has_no_finding_cap():
    from alder.language import analyze
    text = '😀 word  word\n' * 2200
    result = analyze(text, rules=['punctuation'])
    assert len(result['annotations']) == 2200
    assert not result['truncated']
    for issue in (result['annotations'][0], result['annotations'][-1]):
        assert slice16(text, issue['start'], issue['end']) == '  '


def test_long_sentence_chunks_preserve_unicode_and_whitespace():
    text = ('word 😀 ' * 1800) + 'x' * 5000
    passages = list(blocks(text))
    assert ''.join(p['text'] for p in passages) == text
    assert all(len(p['text']) <= 2400 and p['eligible'] for p in passages)
    for passage in passages:
        assert slice16(text, passage['start'], passage['start'] + u16(passage['text'])) == passage['text']


def test_superseded_request_is_cancelled(service, monkeypatch):
    monkeypatch.setattr(service.resources, 'capabilities', lambda: {'rules': {'available': True}, 'model': {'available': False}})
    entered = threading.Event()
    release = threading.Event()
    def check(text, config):
        if text == 'First.':
            entered.set()
            assert release.wait(2)
        return []
    monkeypatch.setattr(service.rules, 'check', check)
    first = service.start({'text': 'First.', 'targetId': 'same'})
    assert entered.wait(1)
    second = service.start({'text': 'Second.', 'targetId': 'same'})
    release.set()
    assert finish(service, first['id'])['status'] == 'cancelled'
    assert finish(service, second['id'])['status'] == 'completed'
    assert first['sourceHash'] != second['sourceHash']


@pytest.mark.parametrize("finish_passage", [False, True])
def test_sentence_review_cancellation_controls_inflight_model(service, monkeypatch, finish_passage):
    monkeypatch.setattr(service.resources, "capabilities", lambda: {"model": {"available": True}})
    entered = threading.Event()
    release = threading.Event()
    interrupted = threading.Event()

    def check(text, config, cancelled):
        entered.set()
        while not release.wait(.01):
            if cancelled():
                interrupted.set()
                raise InterruptedError()
        return text

    monkeypatch.setattr(service.model, "check", check)
    job = service.start({"text": "She walked home.", "targetId": "chapter:revision", "revision": True})
    try:
        assert entered.wait(1)
        service.cancel(job["id"], finish_passage=finish_passage)
        if finish_passage:
            assert not interrupted.wait(.15)
            assert service.get(job["id"])["status"] == "running"
            release.set()
        else:
            assert interrupted.wait(1)
        result = finish(service, job["id"])
        assert result["status"] == "cancelled"
        assert result["annotations"] == []
    finally:
        release.set()


def test_personal_words_persist_without_manuscript(service):
    assert service.save_personal_words(['Alderism', 'Alderism']) == ['Alderism']
    assert service.personal_words() == ['Alderism']
    assert list(service.data_dir.iterdir())[0].name == 'proofreading-dictionary.json'


def test_rule_failure_is_not_hidden(service, monkeypatch):
    monkeypatch.setattr(service.resources, 'capabilities', lambda: {'rules': {'available': True}, 'model': {'available': False}})
    def fail(*args):
        raise RuntimeError('Local checker unavailable')
    monkeypatch.setattr(service.rules, 'check', fail)
    job = finish(service, service.start({'text': 'Words.', 'targetId': 'a'})['id'])
    assert job['status'] == 'failed'
    assert 'Local checker unavailable' in job['warnings']


def test_project_rule_keeps_empty_replacement(service):
    project = {'settings': {'customRules': [{'id': 'remove', 'match': 'filler', 'replacement': '', 'message': 'Remove filler'}]}}
    job = finish(service, service.start({'text': 'filler', 'targetId': 'a'}, project)['id'])
    assert job['annotations'][0]['alternatives'][0]['edits'][0]['replacement'] == ''


def test_input_validation_before_any_worker(service):
    for data in ({'text': 'hello'}, {'text': 2, 'targetId': 'a'}, {'text': '\ud800', 'targetId': 'a'},
                 {'text': 'hello', 'targetId': 'a', 'advanced': 'yes'}):
        with pytest.raises(ValidationError):
            service.start(data)


def test_api_auth_and_cancellation(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from alder.app import create_app
    app = create_app(tmp_path, session_token='test-token')
    with TestClient(app) as client:
        assert client.get('/api/proofreading/capabilities').status_code == 401
        headers = {'Authorization': 'Bearer test-token'}
        reply = client.post('/api/proofreading/check', headers=headers, json={'text': 'Hello.', 'targetId': 'a'})
        assert reply.status_code == 200
        assert client.delete('/api/proofreading/jobs/' + reply.json()['id'], headers=headers).status_code == 200
        assert client.put('/api/proofreading/dictionary', headers=headers, json={'words': ['Alderism']}).json() == {'words': ['Alderism']}


def test_long_paragraph_segmentation_keeps_every_character_and_offset():
    text = ('A complete sentence with an emoji 😀. ' * 150).rstrip()
    passages = list(blocks(text))
    assert len(passages) > 1
    assert ''.join(p['text'] for p in passages) == text
    assert all(p['eligible'] for p in passages)
    for passage in passages:
        assert slice16(text, passage['start'], passage['start'] + u16(passage['text'])) == passage['text']


def test_selected_passage_offsets_include_unicode_prefix(service, monkeypatch):
    monkeypatch.setattr(service.resources, 'capabilities', lambda: {'rules': {'available': True}, 'model': {'available': False}})
    def check(text, config):
        assert text == 'Bad'
        return [diagnostic(text, 0, 3, 'spelling', 'test', 'Fix', ['Good'], 'rules')]
    monkeypatch.setattr(service.rules, 'check', check)
    result = finish(service, service.start({'text': '😀 Bad end', 'targetId': 'a', 'range': {'start': 3, 'end': 6}})['id'])
    assert result['annotations'][0]['start'] == 3
    assert result['annotations'][0]['alternatives'][0]['edits'][0]['end'] == 6
    with pytest.raises(ValidationError):
        service.start({'text': '😀 Bad', 'targetId': 'a', 'range': {'start': 1, 'end': 3}})


def test_advanced_queue_never_blocks_fast_checks(service, monkeypatch):
    monkeypatch.setattr(service.resources, 'capabilities', lambda: {'rules': {'available': True}, 'model': {'available': True}})
    monkeypatch.setattr(service.rules, 'check', lambda text, config: [])
    entered = threading.Event()
    def inference(text, config, cancelled):
        entered.set()
        while not cancelled():
            time.sleep(.01)
        raise InterruptedError()
    monkeypatch.setattr(service.model, 'check', inference)
    first = service.start({'text': 'First.', 'targetId': 'a', 'advanced': True})
    assert entered.wait(1)
    second = service.start({'text': 'Second.', 'targetId': 'b', 'advanced': True})
    fast = service.start({'text': 'Fast.', 'targetId': 'c'})
    assert finish(service, fast['id'])['status'] == 'completed'
    service.cancel(first['id']); service.cancel(second['id'])
    assert finish(service, first['id'])['status'] == 'cancelled'


def test_model_memory_pressure_is_visible(monkeypatch):
    from alder.proofreading import memory
    monkeypatch.setattr(memory, 'available_memory', lambda: 2 * 2**30)
    with pytest.raises(RuntimeError, match='available memory'):
        memory.require_model_memory()


def test_model_checksum_failure_does_not_launch(tmp_path, monkeypatch):
    from alder.proofreading.engines import ModelEngine, Resources
    from alder.proofreading import engines
    resources = Resources(tmp_path)
    resources.model = tmp_path / 'wrong.gguf'; resources.model.write_bytes(b'corrupt')
    resources.model_hash = '0' * 64
    monkeypatch.setattr(resources, 'capabilities', lambda: {'model': {'available': True}})
    monkeypatch.setattr(engines, 'require_model_memory', lambda: None)
    def forbidden(*args, **kwargs):
        pytest.fail('Must not start an unverified model')
    monkeypatch.setattr(engines, 'launch', forbidden)
    with pytest.raises(RuntimeError, match='checksum'):
        ModelEngine(resources).check('Test.', configuration({}), lambda: False)


def test_malformed_pack_metadata_does_not_stop_alder(tmp_path, monkeypatch):
    from alder.proofreading.engines import Resources
    monkeypatch.delenv('ALDER_PROOFREADING_RESOURCES', raising=False)
    directory = tmp_path / 'proofreading'; directory.mkdir()
    for data in ('[]', '{"model": null}', '{"model": {"file": 3, "sha256": null}}', '{broken'):
        (directory / 'manifest.json').write_text(data)
        assert Resources(tmp_path).capabilities()['model']['available'] is False

def test_language_ranges_preserve_selected_unicode_offsets_and_engine_dialects(service,monkeypatch):
    monkeypatch.setattr(service.resources,'capabilities',lambda:{'rules':{'available':True},'model':{'available':True}})
    monkeypatch.setattr(service.rules,'resolve_language',lambda tag:{'fr-FR':'fr','de-DE':'de-DE'}.get(tag))
    rules=[];model=[]
    def check(text,config):
        rules.append((text,config['dialect']))
        return [diagnostic(text,0,u16(text),'spelling','test','Fix',['changed'],'rules')]
    monkeypatch.setattr(service.rules,'check',check)
    monkeypatch.setattr(service.model,'check',lambda text,config,cancelled:model.append((text,config['dialect'])) or text)
    text='😀 Intro\nBonjour\ncolour\nDeutsch\n日本語\nCITATION'
    ranges=[]
    for word,tag in [('Bonjour','fr-FR'),('colour','en-US'),('Deutsch','de-DE'),('日本語','ja'),('CITATION','zxx')]:
        start=u16(text,text.index(word));ranges.append({'start':start,'end':start+u16(word),'language':tag})
    request={'text':text,'targetId':'mixed','advanced':True,'languageRanges':ranges,'range':{'start':9,'end':u16(text)}}
    job=finish(service,service.start(request)['id'])
    assert rules==[('Bonjour','fr'),('colour','en-US'),('Deutsch','de-DE')]
    assert model==[('colour','en-US')]
    assert job['status']=='partial' and any('ja' in w for w in job['warnings'])
    assert job['coverage']=={'totalBlocks':5,'checkedBlocks':3,'advancedBlocks':1,'skippedBlocks':2}
    for item in job['annotations']:assert slice16(text,item['start'],item['end'])==item['originalText']
    request['languageRanges'][0]['language']='de-DE';request['advanced']=False
    revised=finish(service,service.start(request)['id'])
    assert revised['sourceHash']==job['sourceHash']
    assert revised['configurationHash']!=job['configurationHash']

@pytest.mark.parametrize('ranges',[
    'fr',[{'start':0,'end':1,'language':'fr'}],[{'start':0,'end':3,'language':'fr'},{'start':2,'end':4,'language':'de'}],
    [{'start':True,'end':3,'language':'fr'}],[{'start':0,'end':3,'language':'invalid_language'}],
    [{'start':0,'end':50,'language':'fr'}],[{'start':0,'end':3,'language':'fr','x':1}],
])
def test_language_ranges_are_validated_before_workers(service,ranges):
    with pytest.raises(ValidationError):service.start({'text':'😀 Words','targetId':'bad','languageRanges':ranges})
    assert not service.jobs

def test_missing_pack_does_not_spellcheck_foreign_passages_as_english(service):
    text='mispelled\nbonjourr\nFRENCH'
    ranges=[{'start':10,'end':18,'language':'fr'},{'start':19,'end':25,'language':'zxx'}]
    result=finish(service,service.start({'text':text,'targetId':'a','languageRanges':ranges})['id'])
    assert [a['originalText'] for a in result['annotations'] if a['type']=='spelling']==['mispelled']
