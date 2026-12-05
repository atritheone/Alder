"""Transactional local persistence, recoverable history, and portable archives."""
from __future__ import annotations

from contextlib import closing, contextmanager
from copy import deepcopy
import hashlib
import json
import mimetypes
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import sqlite3
import tempfile
from threading import RLock
from zipfile import ZipFile, ZIP_DEFLATED, BadZipFile

from .models import ValidationError, create_project, now, uid, validate_project
from .system_voices import is_system, references
from .performance import span
from .bounded_cache import ByteCache


class ConflictError(ValueError):
    def __init__(self, message: str, current: dict | None = None):
        super().__init__(message)
        self.current = current


class Store:
    def __init__(self, data_dir: Path | str):
        self.data_dir = Path(data_dir).resolve()
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.db_path = self.data_dir / "alder.sqlite3"
        self._lock = RLock()
        self._version_metadata = ByteCache(4*1024*1024,32)
        from .version_metadata import VersionMetadata
        self._version_metadata_files=VersionMetadata(self.data_dir)
        with self.connection() as conn:
            # Check compatibility before DDL, journal-mode changes, or any write.
            # Version 1 is the only released schema; future migrations must take
            # a verified backup before changing this compatibility boundary.
            try:
                tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
                if tables:
                    version = conn.execute("SELECT value FROM metadata WHERE key='schema_version'").fetchone() if "metadata" in tables else None
                    if version is None or version[0] != "1":
                        raise ValidationError("This Alder database uses an unsupported schema version. Its files have been preserved.")
            except sqlite3.DatabaseError as exc:
                raise ValidationError("This Alder database could not be read. Its files have been preserved; restore a collected project archive.") from exc
            conn.execute("PRAGMA journal_mode=WAL")
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS projects (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, revision INTEGER NOT NULL,
                    updated_at TEXT NOT NULL, cursor INTEGER NOT NULL, snapshot TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS history (
                    project_id TEXT NOT NULL, seq INTEGER NOT NULL, snapshot TEXT NOT NULL,
                    PRIMARY KEY(project_id, seq));
                CREATE TABLE IF NOT EXISTS archives (
                    path TEXT PRIMARY KEY, project_id TEXT NOT NULL, digest TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            """)
            conn.execute("INSERT OR IGNORE INTO metadata VALUES ('schema_version','1')")
            conn.commit()
        from .archive_files import ArchiveWrites
        ArchiveWrites.recover(self)

    @contextmanager
    def connection(self):
        conn = sqlite3.connect(self.db_path, timeout=30)
        conn.row_factory = sqlite3.Row
        try:
            try:
                conn.execute("PRAGMA foreign_keys=ON")
                conn.execute("PRAGMA synchronous=FULL")
            except sqlite3.DatabaseError as exc:
                raise ValidationError("This Alder database could not be read. Its files have been preserved; restore a collected project archive.") from exc
            yield conn
        finally:
            conn.close()

    def list_projects(self, *, open_list=False) -> list[dict]:
        fields = "id,name,revision,updated_at AS updatedAt"
        if open_list:
            fields += """,
                json_array_length(snapshot,'$.book.chapters') AS chapterCount,
                CASE WHEN json_array_length(snapshot,'$.book.chapters') = 1
                     THEN json_extract(snapshot,'$.lastImport.name') END AS filename"""
        with self.connection() as conn:
            return [dict(row) for row in conn.execute(f"SELECT {fields} FROM projects ORDER BY updated_at DESC")]

    def get(self, project_id: str) -> dict:
        with self.connection() as conn:
            row = conn.execute("SELECT snapshot FROM projects WHERE id=?", (project_id,)).fetchone()
            if row is None:
                raise KeyError("Project does not exist.")
            project = json.loads(row[0])
            return validate_project(project) if project.get("schemaVersion", 1) != 2 else project

    def project_payload(self, project_id: str) -> str:
        """Send a canonical snapshot without re-encoding every document node."""
        with self.connection() as conn:
            row = conn.execute("SELECT snapshot,json_extract(snapshot,'$.schemaVersion') FROM projects WHERE id=?", (project_id,)).fetchone()
            if row is None:
                raise KeyError("Project does not exist.")
            if row[1] == 2:
                return row[0]
            return json.dumps(validate_project(json.loads(row[0])), ensure_ascii=False)

    def proofreading_context(self, project_id: str) -> dict:
        """Read language configuration without hydrating manuscript snapshots."""
        settings = ('customRules', 'ignoredRules', 'longSentenceWords', 'proofreadingDialect',
                    'proofreadingStyle', 'ignoredRuleIds', 'sentenceRevisionProfile')
        paths = ('$.language', '$.dictionary', '$.ideas', *(f'$.settings.{key}' for key in settings))
        sql = 'SELECT ' + ','.join('json_extract(snapshot,?)' for _ in paths) + ' FROM projects WHERE id=?'
        with self.connection() as conn:
            row = conn.execute(sql, (*paths, project_id)).fetchone()
            if row is None:
                raise KeyError("Project does not exist.")
        context = {'language': row[0], 'dictionary': json.loads(row[1] or '[]'),
                   'ideas': json.loads(row[2] or '[]'), 'settings': {}}
        for key, value in zip(settings, row[3:]):
            if value is None:
                continue
            if key == 'proofreadingStyle': value = bool(value)
            elif key in ('customRules', 'ignoredRules', 'ignoredRuleIds'): value = json.loads(value)
            context['settings'][key] = value
        return context

    def create(self, name: str | None = None, template: str = "demo") -> dict:
        return self.insert(create_project(name, template))

    def insert(self, project: dict) -> dict:
        return self.insert_many([project])[0]

    def insert_many(self, projects: list[dict]) -> list[dict]:
        """Publish a generated group with one durable commit, or none of it."""
        return self._insert_validated_many([validate_project(project) for project in projects])

    def _insert_validated_many(self, projects: list[dict]) -> list[dict]:
        """Internal handoff of owned, validated snapshots (never request bodies)."""
        prepared = []
        for p in projects:
            p["revision"] = 1
            p["updatedAt"] = now()
            prepared.append((p, json.dumps(p, ensure_ascii=False)))
        with self._lock, self.connection() as conn:
            try:
                conn.execute('BEGIN IMMEDIATE')
                for p, payload in prepared:
                    conn.execute("INSERT INTO projects VALUES (?,?,?,?,?,?)", (p["id"], p["name"], 1, p["updatedAt"], 0, payload))
                    conn.execute("INSERT INTO history VALUES (?,?,?)", (p["id"], 0, payload))
                conn.commit()
            except sqlite3.IntegrityError as exc:
                raise ConflictError("A project with this identity is already open.") from exc
            for p,_ in prepared:
                self._cache_versions(p['id'],{'revision':1,'sourceUpdatedAt':p['updatedAt'],'cursor':0,'rows':[{'sequence':0,'revision':1,'name':p['name'],'updatedAt':p['updatedAt']}]})
        return [p for p, _ in prepared]

    def update(self, project_id: str, project: dict, expected_revision: int, *, _base=None, _changes=None) -> dict:
        # Validation uses an owned read snapshot, never a live SQLite row. The
        # revision is checked again after acquiring the writer transaction.
        with span('save.base-read'):
            current = _base if _base is not None else self.get(project_id)
        if expected_revision != current['revision']:
            raise ConflictError("A newer revision is already saved. Reload before applying this change.", current)
        if not isinstance(project,dict) or project.get('id')!=project_id:
            raise ValidationError("The project identity cannot change during an edit.")
        with span('save.validate'):
            p = None
            if _base is not None and _changes is not None:
                from .project_changes import plain_text_edit
                p = plain_text_edit(current,project,_changes)
            incremental = p is not None
            if p is None: p = validate_project(project,current)
        p['createdAt'] = current['createdAt']
        p['updatedAt'] = now()
        p['revision'] = expected_revision + 1
        with span('save.serialize'):
            payload = json.dumps(p,ensure_ascii=False,allow_nan=False)
        if incremental:
            from .models import MAX_PROJECT_BYTES
            from .project_changes import plain_input_bytes
            too_large=plain_input_bytes(project,p,payload)>MAX_PROJECT_BYTES
        else: too_large=False
        if too_large:
            # Retain the complete route's exact structured-size semantics at the
            # boundary, including any canonicalisation which adds metadata.
            p = validate_project(project,current)
            p.update(createdAt=current['createdAt'],updatedAt=now(),revision=expected_revision+1)
            payload = json.dumps(p,ensure_ascii=False,allow_nan=False)
        with span('save.lock-wait'):
            self._lock.acquire()
        try:
            return self._update_locked(project_id, p, payload, expected_revision)
        finally:
            self._lock.release()

    def _update_locked(self, project_id, p, payload, expected_revision):
        with self.connection() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT revision,cursor,updated_at FROM projects WHERE id=?", (project_id,)).fetchone()
            if row is None:
                raise KeyError("Project does not exist.")
            if expected_revision != row["revision"]:
                current = json.loads(conn.execute('SELECT snapshot FROM projects WHERE id=?',(project_id,)).fetchone()[0])
                raise ConflictError("A newer revision is already saved. Reload before applying this change.", current)
            cursor = row["cursor"] + 1
            conn.execute("DELETE FROM history WHERE project_id=? AND seq>?", (project_id, row["cursor"]))
            conn.execute("INSERT INTO history VALUES (?,?,?)", (project_id, cursor, payload))
            # Bound full-document history while preserving the current durable snapshot.
            # Keep 200 acknowledged authoring operations, independently per project.
            conn.execute("DELETE FROM history WHERE project_id=? AND seq<?", (project_id, max(0, cursor - 200)))
            conn.execute("UPDATE projects SET name=?,revision=?,updated_at=?,cursor=?,snapshot=? WHERE id=?",
                         (p["name"], p["revision"], p["updatedAt"], cursor, payload, project_id))
            with span('save.commit'):
                conn.commit()
            cached=self._version_metadata.get(project_id) or self._version_metadata_files.read(project_id,expected_revision,row['updated_at'])
            if cached and cached['revision']==expected_revision and cached['cursor']==row['cursor']:
                rows=[{'sequence':cursor,'name':p['name'],'revision':p['revision'],'updatedAt':p['updatedAt']},
                      *(item for item in cached['rows'] if max(0,cursor-200)<=item['sequence']<cursor)]
                self._cache_versions(project_id,{'revision':p['revision'],'sourceUpdatedAt':p['updatedAt'],'cursor':cursor,'rows':rows})
            return p

    def history_step(self, project_id: str, direction: int) -> dict:
        with self._lock, self.connection() as conn:
            conn.execute("BEGIN IMMEDIATE")
            current = conn.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
            if current is None:
                raise KeyError("Project does not exist.")
            row = conn.execute("SELECT snapshot FROM history WHERE project_id=? AND seq=?", (project_id, current["cursor"] + direction)).fetchone()
            if row is None:
                return json.loads(current["snapshot"])
            previous = json.loads(current["snapshot"])
            p = validate_project(json.loads(row[0]), previous)
            p["revision"] = current["revision"] + 1
            p["updatedAt"] = now()
            conn.execute("UPDATE projects SET name=?,revision=?,updated_at=?,cursor=?,snapshot=? WHERE id=?",
                         (p["name"], p["revision"], p["updatedAt"], current["cursor"] + direction, json.dumps(p, ensure_ascii=False), project_id))
            conn.commit()
            return p

    def versions(self, project_id: str) -> list[dict]:
        with self._lock,self.connection() as conn:
            conn.execute('BEGIN')
            current = conn.execute("SELECT cursor,revision,updated_at FROM projects WHERE id=?", (project_id,)).fetchone()
            if current is None:
                raise KeyError("Project does not exist.")
            cached=self._version_metadata.get(project_id)
            if not cached or cached['revision']!=current['revision']:
                cached=self._version_metadata_files.read(project_id,current['revision'],current['updated_at'])
                if cached:self._version_metadata[project_id]=cached
            if cached and cached['revision']==current['revision']:
                self._version_metadata.move_to_end(project_id)
                return [{**row,'current':row['sequence']==current['cursor']} for row in cached['rows']]
            rows=[dict(row) for row in conn.execute(
                "SELECT seq AS sequence, json_extract(snapshot,'$.name') AS name, "
                "json_extract(snapshot,'$.revision') AS revision, json_extract(snapshot,'$.updatedAt') AS updatedAt "
                "FROM history WHERE project_id=? ORDER BY seq DESC LIMIT 201", (project_id,))]
            self._cache_versions(project_id,{'revision':current['revision'],'sourceUpdatedAt':current['updated_at'],'cursor':current['cursor'],'rows':rows})
            return [{**row,'current':row['sequence']==current['cursor']} for row in rows]

    def _cache_versions(self, identity, value):
        self._version_metadata[identity]=value
        self._version_metadata_files.write(identity,value)

    def recover_version(self, project_id: str, sequence: int) -> dict:
        with self.connection() as conn:
            row = conn.execute("SELECT snapshot FROM history WHERE project_id=? AND seq=?", (project_id, sequence)).fetchone()
            if row is None:
                raise KeyError("This saved version is no longer available.")
            recovered = json.loads(row[0])
        new_id = uid("project_")
        def relocate(value):
            if isinstance(value, dict):
                attrs = value.get("attrs") or {}
                if value.get("type") in ("image", "inline_image") and str(attrs.get("src", "")).startswith(f"/api/projects/{project_id}/"):
                    attrs["src"] = attrs["src"].replace(f"/api/projects/{project_id}/", f"/api/projects/{new_id}/", 1)
                for child in value.values():
                    relocate(child)
            elif isinstance(value, list):
                for child in value:
                    relocate(child)
        relocate(recovered)
        recovered.update(id=new_id, name=recovered["name"][:280] + " — recovered", createdAt=now())
        recovered = validate_project(recovered)
        # History stores metadata, not another copy of each image. Collect the
        # snapshot's assets before inserting the recovered project; otherwise
        # its relocated image URLs would point to an empty asset directory.
        assets = self.data_dir / 'assets'
        assets.mkdir(exist_ok=True)
        source_root = self.asset_dir(project_id).resolve()
        destination = assets / new_id
        if destination.exists():
            raise ValidationError('Could not allocate an independent recovery directory.')
        with tempfile.TemporaryDirectory(prefix='.recover-', dir=assets) as stage:
            for asset in recovered['assets']:
                filename = asset.get('path')
                if not filename:
                    if asset.get('data'):
                        continue
                    raise ValidationError(f"Saved version asset is unavailable: {asset.get('name', asset['id'])}")
                source = (source_root / filename).resolve()
                if not source.is_relative_to(source_root) or not source.is_file():
                    raise ValidationError(f"Saved version asset is missing: {asset.get('name', asset['id'])}")
                target = Path(stage) / filename
                shutil.copyfile(source, target)
                with target.open('rb+') as stream:
                    actual = hashlib.file_digest(stream, 'sha256').hexdigest()
                    os.fsync(stream.fileno())
                if actual != filename.split('.')[0].lower():
                    raise ValidationError('Saved version asset failed its integrity check.')
            os.replace(stage, destination)
        return self.insert(recovered)

    def history_status(self, project_id: str) -> dict:
        with self.connection() as conn:
            row = conn.execute("SELECT cursor FROM projects WHERE id=?", (project_id,)).fetchone()
            if row is None:
                raise KeyError("Project does not exist.")
            bounds = conn.execute("SELECT MIN(seq),MAX(seq) FROM history WHERE project_id=?", (project_id,)).fetchone()
            return {"canUndo": row[0] > bounds[0], "canRedo": row[0] < bounds[1]}

    def asset_dir(self, project_id: str) -> Path:
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}", project_id):
            raise ValidationError("Invalid project identity.")
        directory = self.data_dir / "assets" / project_id
        directory.mkdir(parents=True, exist_ok=True)
        return directory

    def store_asset(self, project_id: str, name: str, content: bytes, mime: str | None = None, asset_id: str | None = None) -> dict:
        if len(content) > 64 * 1024 * 1024:
            raise ValidationError("Individual assets are limited to 64 MB.")
        safe_name = Path(name.replace("\\", "/")).name or "asset"
        ext = Path(safe_name).suffix.lower()
        if not re.fullmatch(r"\.[a-z0-9]{1,12}", ext):
            ext = ""
        stored_name = hashlib.sha256(content).hexdigest() + ext
        target = self.asset_dir(project_id) / stored_name
        if not target.exists():
            self._atomic_bytes(target, content)
        return {"id": asset_id or uid("asset_"), "name": safe_name, "mime": mime or mimetypes.guess_type(safe_name)[0] or "application/octet-stream",
                "path": stored_name, "size": len(content), "sha256": hashlib.sha256(content).hexdigest()}

    def asset_path(self, project_id: str, asset_id: str) -> tuple[Path, dict]:
        project = self.get(project_id)
        asset = next((a for a in project["assets"] if a["id"] == asset_id), None)
        if asset is None or not asset.get("path"):
            raise KeyError("Asset is not registered in this project.")
        root = self.asset_dir(project_id).resolve()
        target = (root / asset["path"]).resolve()
        if not target.is_relative_to(root) or not target.is_file():
            raise KeyError("Asset is missing. Relink it from the project browser.")
        return target, asset

    @staticmethod
    def _atomic_bytes(path: Path, content: bytes) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, temporary = tempfile.mkstemp(prefix=".alder-", suffix=".tmp", dir=path.parent)
        try:
            with os.fdopen(fd, "wb") as out:
                out.write(content)
                out.flush()
                os.fsync(out.fileno())
            os.replace(temporary, path)
        finally:
            Path(temporary).unlink(missing_ok=True)

    def save_archive(self, project_id: str, path: str | None = None, overwrite_external: bool = False) -> Path:
        p = self.get(project_id)
        safe_stem = re.sub(r"[^\w .-]", "_", p["name"]).rstrip(" .")[:80] or "Untitled"
        if safe_stem.split(".", 1)[0].upper() in {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}:
            safe_stem = "Alder-" + safe_stem
        destination = Path(path).expanduser().resolve() if path else (self.data_dir / "projects" / (safe_stem + ".alder")).resolve()
        if destination.suffix.lower() != ".alder":
            destination = destination.with_suffix(".alder")
        destination.parent.mkdir(parents=True, exist_ok=True)
        with self.connection() as conn:
            prior = conn.execute("SELECT digest FROM archives WHERE path=?", (str(destination),)).fetchone()
        if destination.exists() and prior and not overwrite_external and hashlib.sha256(destination.read_bytes()).hexdigest() != prior[0]:
            raise ConflictError("This project file changed outside Alder. Use Save As to preserve both versions.")
        voice_ids = {entry.get("voiceId") for entry in p["tracks"] + p["clips"] + p.get("book", {}).get("chapters", []) + p.get("pronunciation", [])} - {None, "", "default"}
        metadata = references(self.data_dir / "speech")
        entries: dict[str, bytes] = {"project.json": json.dumps(p, ensure_ascii=False, indent=2).encode("utf-8")}
        if any(is_system(v) for v in voice_ids):
            saved_system = [metadata.get(v, {"id": v, "name": v}) for v in sorted(voice_ids) if is_system(v)]
            entries["system-voices.json"] = json.dumps(saved_system, ensure_ascii=False).encode("utf-8")
        saved_voices = []
        for voice_id in sorted(voice_ids):
            if is_system(voice_id):
                continue  # System voices are machine resources, never archived.
            if not isinstance(voice_id, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}", voice_id):
                raise ValidationError("A project refers to an invalid voice profile.")
            voice_dir = self.data_dir / "speech" / "voices" / voice_id
            if not (voice_dir / "voice.json").is_file() or not (voice_dir / "reference.wav").is_file():
                raise ValidationError("A reference voice is missing. Choose an available voice before collecting this project.")
            for voice_file in ("voice.json", "reference.wav"):
                entries[f"voices/{voice_id}/{voice_file}"] = (voice_dir / voice_file).read_bytes()
            saved_voices.append(voice_id)
        for asset in p["assets"]:
            file_path, _ = self.asset_path(project_id, asset["id"])
            entries["assets/" + asset["path"]] = file_path.read_bytes()
        with tempfile.TemporaryDirectory(prefix="alder-save-") as scratch:
            # Construct a project-scoped SQLite snapshot, then use the backup API.
            # Other open projects and historical deleted writing stay private.
            with closing(sqlite3.connect(":memory:")) as source:
                source.execute("CREATE TABLE project (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL)")
                source.execute("INSERT INTO project VALUES (?,?)", (p["id"], entries["project.json"].decode("utf-8")))
                source.commit()
                database = Path(scratch) / "snapshot.sqlite3"
                with closing(sqlite3.connect(database)) as backup:
                    source.backup(backup)
            entries["snapshot.sqlite3"] = database.read_bytes()
            manifest = {"format": "alder-project", "schemaVersion": 1, "createdAt": now(), "projectId": p["id"], "voices": saved_voices,
                        "revision": p["revision"], "files": {n: {"sha256": hashlib.sha256(b).hexdigest(), "size": len(b)} for n, b in entries.items()}}
            archive = Path(scratch) / "project.alder"
            with ZipFile(archive, "w", ZIP_DEFLATED) as out:
                out.writestr("manifest.json", json.dumps(manifest, indent=2))
                for name, content in entries.items():
                    out.writestr(name, content)
            with ZipFile(archive) as check:
                if check.testzip():
                    raise ValidationError("Archive verification failed; original file was preserved.")
            if destination.exists():
                shutil.copy2(destination, destination.with_suffix(".alder.bak"))
            self._atomic_bytes(destination, archive.read_bytes())
        with self.connection() as conn:
            conn.execute("INSERT OR REPLACE INTO archives VALUES (?,?,?)", (str(destination), project_id, hashlib.sha256(destination.read_bytes()).hexdigest()))
            conn.commit()
        return destination

    def open_archive(self, path: str) -> dict:
        return self.commit_archive(self.prepare_archive(path))

    def prepare_archive(self, path: str) -> dict:
        """Validate every collected component without changing user data."""
        source = Path(path).expanduser().resolve()
        if not source.is_file() or source.suffix.lower() != ".alder":
            raise ValidationError("Select an existing .alder project file.")
        if source.stat().st_size > 512 * 1024 * 1024:
            raise ValidationError("Project archive exceeds 512 MB.")
        try:
            with ZipFile(source) as archive:
                members = archive.infolist()
                if len(members) > 10_000 or sum(m.file_size for m in members) > 1024 * 1024 * 1024:
                    raise ValidationError("Project archive expands beyond the supported limit.")
                names: set[str] = set()
                for member in members:
                    path_bits = PurePosixPath(member.filename)
                    if member.filename in names or path_bits.is_absolute() or ".." in path_bits.parts or "\\" in member.filename or ":" in member.filename:
                        raise ValidationError("Project archive contains unsafe or duplicate paths.")
                    names.add(member.filename)
                manifest = json.loads(archive.read("manifest.json"))
                if not isinstance(manifest, dict) or manifest.get("format") != "alder-project" or manifest.get("schemaVersion") != 1:
                    raise ValidationError("Unsupported project archive version.")
                if not isinstance(manifest.get("files"), dict) or not isinstance(manifest.get("voices", []), list):
                    raise ValidationError("Invalid project archive manifest.")
                payloads = {}
                for name, info in manifest.get("files", {}).items():
                    if not isinstance(info, dict):
                        raise ValidationError("Invalid project archive component metadata.")
                    if name not in names:
                        raise ValidationError("An archive component is missing.")
                    if name not in ('project.json', 'system-voices.json') and not name.startswith(('assets/', 'voices/')):
                        # Recovery snapshots and optional components still need
                        # integrity verification, but not another retained copy.
                        digest, size = hashlib.sha256(), 0
                        with archive.open(name) as component:
                            while chunk := component.read(1024 * 1024):
                                digest.update(chunk); size += len(chunk)
                        if size != info.get('size') or digest.hexdigest() != info.get('sha256'):
                            raise ValidationError('A project component failed its integrity check.')
                        continue
                    payload = archive.read(name)
                    if len(payload) != info.get("size") or hashlib.sha256(payload).hexdigest() != info.get("sha256"):
                        raise ValidationError("A project component failed its integrity check.")
                    payloads[name] = payload
                p = validate_project(json.loads(payloads["project.json"]))
        except (BadZipFile, KeyError, json.JSONDecodeError, UnicodeDecodeError) as exc:
            raise ValidationError("This is not a complete, readable Alder project archive.") from exc
        try:
            saved_system = json.loads(payloads.get("system-voices.json", b"[]"))
            if not isinstance(saved_system, list):
                raise ValueError("Expected a list.")
        except (ValueError, UnicodeDecodeError) as exc:
            raise ValidationError("Invalid system voice metadata.") from exc
        voices = []
        for voice_id in manifest.get("voices", []):
            if not isinstance(voice_id, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,127}", voice_id):
                raise ValidationError("Archive contains an invalid voice identity.")
            metadata_key = f"voices/{voice_id}/voice.json"
            reference_key = f"voices/{voice_id}/reference.wav"
            if metadata_key not in payloads or reference_key not in payloads:
                raise ValidationError("Archive is missing a reference voice component.")
            try:
                voice = json.loads(payloads[metadata_key])
            except (ValueError, UnicodeDecodeError) as exc:
                raise ValidationError("Archive contains invalid voice metadata.") from exc
            if not isinstance(voice, dict) or voice.get("id") != voice_id or voice.get("hash") != hashlib.sha256(payloads[reference_key]).hexdigest():
                raise ValidationError("Archive reference voice failed its integrity check.")
            voices.append((voice, payloads[reference_key]))
        for asset in p['assets']:
            relative = 'assets/' + asset['path']
            if relative not in payloads:
                raise ValidationError(f"Archive is missing asset: {asset.get('name', asset['id'])}")
            if not asset['path'].startswith(hashlib.sha256(payloads[relative]).hexdigest()):
                raise ValidationError('Archive asset name does not match its content.')
        assets = {'assets/' + asset['path']: payloads['assets/' + asset['path']] for asset in p['assets']}
        return {'project': p, 'payloads': assets, 'voices': voices, 'system': saved_system,
                'source': str(source), 'digest': hashlib.sha256(source.read_bytes()).hexdigest()}

    def commit_archive(self, prepared: dict) -> dict:
        # Resolve collisions at publication time, not when parsing began: the
        # user can continue editing an existing workspace during preparation.
        from .archive_files import ArchiveWrites
        from .system_voices import _catalog_lock
        with self._lock, _catalog_lock, ArchiveWrites(self.data_dir, self._atomic_bytes) as writes:
            result = self._commit_archive(prepared, writes)
        if not writes.directory.exists():
            try:
                with self.connection() as conn:
                    conn.execute('DELETE FROM metadata WHERE key=?', (writes.key,)); conn.commit()
            except sqlite3.Error:
                pass  # A committed marker is safe for startup to clean later.
        return result

    def _commit_archive(self, prepared: dict, writes) -> dict:
        p, payloads = deepcopy(prepared['project']), prepared['payloads']
        original_id = p['id']
        writes.remember(self.data_dir / 'speech' / 'voices' / 'system-catalog.json')
        references(self.data_dir / 'speech', prepared['system'])
        for original_voice, reference in prepared['voices']:
            voice = deepcopy(original_voice)
            voice_id = voice['id']
            destination = self.data_dir / "speech" / "voices" / voice_id
            if (destination / "reference.wav").is_file() and hashlib.sha256((destination / "reference.wav").read_bytes()).hexdigest() != voice["hash"]:
                replacement = uid()
                for entry in p["tracks"] + p["clips"] + p.get("book", {}).get("chapters", []) + p.get("pronunciation", []):
                    if entry.get("voiceId") == voice_id:
                        entry["voiceId"] = replacement
                voice["id"] = replacement
                destination = self.data_dir / "speech" / "voices" / replacement
            writes.write(destination / "reference.wav", reference)
            try:
                current_voice = json.loads((destination / 'voice.json').read_text('utf-8'))
            except (OSError, ValueError):
                current_voice = None
            if not isinstance(current_voice, dict) or current_voice.get('id') != voice['id'] or current_voice.get('hash') != voice['hash']:
                writes.write(destination / "voice.json", json.dumps(voice).encode("utf-8"))
        try:
            existing = self.get(p["id"])
        except KeyError:
            existing = None
        same_snapshot = existing is not None and existing == p
        if existing and not same_snapshot:
            # Reopening an older saved file must never erase newer autosaved work.
            p["id"] = uid("project_")
            p["name"] = p["name"][:289] + " (imported)"
            p["restoredFrom"] = original_id
        for asset in p["assets"]:
            relative = "assets/" + asset.get("path", "")
            content = payloads[relative]
            writes.write(self.data_dir / 'assets' / p['id'] / asset['path'], content)
        # Opening a collected archive also repairs missing authored assets when
        # the working snapshot itself is unchanged. Do not skip the collection.
        result = existing if same_snapshot else validate_project(p)
        if not same_snapshot:
            result['revision'] = 1
            result['updatedAt'] = now()
        payload = json.dumps(result, ensure_ascii=False)
        with self.connection() as conn:
            conn.execute('BEGIN IMMEDIATE')
            if not same_snapshot:
                conn.execute('INSERT INTO projects VALUES (?,?,?,?,?,?)', (result['id'], result['name'], 1, result['updatedAt'], 0, payload))
                conn.execute('INSERT INTO history VALUES (?,?,?)', (result['id'], 0, payload))
            conn.execute("INSERT OR REPLACE INTO archives VALUES (?,?,?)", (prepared['source'], result["id"], prepared['digest']))
            conn.execute('INSERT INTO metadata VALUES (?,?)', (writes.key, 'committed'))
            conn.commit()
        return result
