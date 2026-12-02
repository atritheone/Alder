import { formatInteger } from "./numberDisplay";
import type { StartupIntent } from "./startupIntent";
import { version as releaseVersion } from "../../package.json";
import { prepareExport, type ExportProgress } from './documentExports';
import { useTypingPointer } from "./useTypingPointer";
import RunningMatterDialog from "./RunningMatterDialog";
import { isLayoutField } from "./documentFields";
import { isHeadingField } from "./runningHeadings";
import {
  defaultRunningMatter,
  resolveRunningMatter,
  assertProjectRunningMatterFits,
  runningMatterSignature,
  type RunningMatter,
  type StoryPart,
} from "./runningMatter";
import CommandSearch from "./CommandSearch";
import { useRuler } from "./ParagraphRuler";
import { useVerticalRuler } from "./PageRulers";
import { authoringCommand } from "./authoringCommands";
import DocumentReader from "./DocumentReader";
import { useSpeechTransport } from "./useSpeechTransport";
import { useSpeechJob } from "./useSpeechJob";
import ResizeHandle from "./ResizeHandle";
import { deferredComponent } from "./deferredComponent";
const VoiceManager = deferredComponent(() => import("./VoiceManager"));
const PronunciationManager = deferredComponent(() => import("./PronunciationManager"));
import NativeMenu from "./NativeMenu";
import MenuItems, { type MenuEntry } from "./MenuItems";
import { ArrangementGlyph, WriteGlyph } from "./WorkspaceGlyphs";
import AlderLogo from "./AlderLogo";
import type { SettingsCategory } from "./SettingsWindow";
const SettingsWindow = deferredComponent(() => import("./SettingsWindow"));
import { useStoredPreference } from "./useStoredPreference";
import { useProofreading } from "./useProofreading";
import ProofreadingPanel from "./ProofreadingPanel";
import ProofreadingPopups from "./ProofreadingPopups";
import { sentenceRange } from './sentenceRevisions';
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { countSentences } from "./textCounts";
import {
  Play,
  Pause,
  Square,
  Plus,
  ChevronDown,
  ChevronLeft,
  PanelLeftClose,
  PanelLeftOpen,
  AlignJustify,
  BookOpen,
  FileText,
  Volume2,
  Repeat2,
  Settings2,
  Download,
  FolderOpen,
  Save,
  Undo2,
  Redo2,
  Search,
  Check,
  X,
  Link,
  GitBranch,
  Copy,
  Scissors,
  Combine,
  Trash2,
  SlidersHorizontal,
  AudioLines,
  CircleHelp,
  LoaderCircle,
  AlertCircle,
  ArrowRight,
  ChevronRight,
} from "lucide-react";
import type {
  Project,
  Clip,
  Idea,
  Job,
  Voice,
  Analysis,
  Lexicon,
  DocNode,
  Track,
} from "./types";
import {
  api,
  upload,
  download,
  mediaUrl,
  uid,
  textDoc,
  newClip,
  chosenClip,
  words,
  collatedText,
} from "./api";
import { useProject } from "./useProject";
import Browser, { deviceCatalog } from "./Browser";
import BookWorkspace from "./BookWorkspace";
import TextFileTools from "./TextFileTools";
import { isPlainDocument } from "./plainTextTools";
import OpenTextFindDialog from "./OpenTextFindDialog";
import TextFolderWorkspace from "./TextFolderWorkspace";
import type { BookSearchGroup } from "./bookFind";
import type { TextMatch } from "./findText";
import { bookText, newChapter } from "./book";
import Editor, { schema as editorSchema, type EditorHandle } from "./Editor";
const DefinitionStudio = deferredComponent(() => import("./DefinitionStudio"));
const NarrationReview = deferredComponent(() => import("./NarrationReview"));
const StylesManager = deferredComponent(() => import("./StylesManager"));
const DocumentVersions = deferredComponent(() => import("./DocumentVersions"));
const DocumentTemplates = deferredComponent(() => import("./DocumentTemplates"));
import { DEFAULT_SPEECH_OPTIONS } from "./SpeechOptions";

import DocumentTabs from "./DocumentTabs";
import StartScreen, { NewDocument } from "./StartScreen";
import { openDocuments, rememberDocumentFile, type OpeningProgress } from "./openDocuments";
import { usesPageWorkspace } from "./documentCapabilities";
import type { PreviewMode } from "./PublicationPreview";
import FindPanel from "./FindPanel";
import { replaceBookMatches } from "./bookFind";
import DocumentOutline from "./OutlinePanel";
import LinkDialog from "./LinkDialog";
import { bookmarkTargets, bookBookmarkTargets } from "./bookmarkTargets";
import ReferenceDialog from "./ReferenceDialog";
import FieldDialog from "./FieldDialog";
import MailMergeDialog from "./MailMergeDialog";
import CompareDocumentsDialog from "./CompareDocumentsDialog";
import ContentsDialog from "./ContentsDialog";
import SourcesDialog from './SourcesDialog';
import AccessibilityDialog from './AccessibilityDialog';
import {accessibilityIssues,projectAccessibilitySources,type AccessibilityIssue} from './documentAccessibility';
import { refreshProjectCitations, projectHasCitations, documentCitationSources, replaceCitationSources } from './documentCitations';
import type { CitationItem, CitationStyle, CitationSource } from './citationTypes';
import {
  hasPageReferences,
  updatePageReferences,
  type PageReferenceValues,
} from "./pageReferences";
import { refreshedContents } from "./documentContents";
import { commentSummary } from "./documentComments";
import { revisionCount } from "./trackedReview";
import {
  projectReferenceIndex,
  projectContentsIndex,
  updateProjectReferences,
  type ReferenceIndex,
} from "./documentReferences";
import { helpFor } from "./contextHelp";
import { useStructurePreference } from "./structurePreference";
import { useNarrationGain } from "./audioPlayback";
import PlaybackSpeed from "./PlaybackSpeed";
import { useWheelSlider } from "./useWheelSlider";
import { usePlaybackSettings } from "./usePlaybackSettings";

type Field = {
  name: string;
  label: string;
  value?: string | number;
  type?: string;
  options?: { value: string; label: string }[];
  required?: boolean;
};
type FormSpec = {
  title: string;
  description?: string;
  fields: Field[];
  submit: string;
  action: (values: Record<string, string>) => Promise<void> | void;
  danger?: { label: string; action: () => void };
};
function FormDialog({
  spec,
  onClose,
  onError,
}: {
  spec: FormSpec;
  onClose: () => void;
  onError: (s: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <div
      className="modal-backdrop form-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        className="modal"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const values = Object.fromEntries(
            new FormData(e.currentTarget).entries(),
          ) as Record<string, string>;
          try {
            await spec.action(values);
            onClose();
          } catch (e) {
            onError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <header>
          <strong>{spec.title}</strong>
          <button type="button" aria-label="Close dialog" onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        {spec.description && <p>{spec.description}</p>}
        <div className="modal-fields">
          {spec.fields.map((f) => (
            <label key={f.name}>
              {f.label}
              {f.options ? (
                <select
                  aria-label={f.label}
                  name={f.name}
                  defaultValue={f.value}
                >
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : f.type === "textarea" ? (
                <textarea
                  name={f.name}
                  defaultValue={f.value}
                  required={f.required}
                  rows={4}
                />
              ) : (
                <input
                  name={f.name}
                  type={f.type || "text"}
                  defaultValue={f.value}
                  required={f.required}
                  autoFocus={f === spec.fields[0]}
                />
              )}
            </label>
          ))}
        </div>
        <footer>
          {spec.danger && (
            <button
              type="button"
              className="danger"
              onClick={() => {
                spec.danger!.action();
                onClose();
              }}
            >
              {spec.danger.label}
            </button>
          )}
          <span />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="accent" disabled={busy} type="submit">
            {busy ? "Working…" : spec.submit}
          </button>
        </footer>
      </form>
    </div>
  );
}

const UI_SCALES = Array.from({ length: 11 }, (_, index) =>
  String((50 + index * 10) / 100),
);

function savedChoice(key: string, choices: string[], fallback: string) {
  const value = localStorage.getItem(key);
  return value && choices.includes(value) ? value : fallback;
}
function savedNumber(key: string, fallback: number, min: number, max: number) {
  const raw = localStorage.getItem(key),
    value = raw === null ? fallback : Number(raw);
  return Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
}
export default function App({ initialIntent }: { initialIntent?: StartupIntent } = {}) {
  const [ruler, toggleRuler] = useRuler();
  const [verticalRuler, toggleVerticalRuler] = useVerticalRuler();
  const [sandboxRuler, toggleSandboxRuler] = useRuler(false, "sandbox");
  const [commandSearch, setCommandSearch] = useState(false);
  useEffect(()=>{
    const search=(event:KeyboardEvent)=>{
      if(!event.defaultPrevented && (event.ctrlKey||event.metaKey) && event.shiftKey && !event.altKey &&
        event.key.toLowerCase()==="p" && !document.querySelector("dialog[open]")){
        event.preventDefault();setCommandSearch(true);
      }
    };
    window.addEventListener("keydown",search);return()=>window.removeEventListener("keydown",search);
  },[]);
  const [, setAuthoringVersion] = useState(0);
  useEffect(() => {
    const changed = () => setAuthoringVersion(value => value + 1);
    window.addEventListener("alder-authoring-state", changed);
    return () => window.removeEventListener("alder-authoring-state", changed);
  }, []);
  useTypingPointer();
  const {
    project,
    retain,
    documents,
    activate,
    close,
    findSource,
    change,
    load,
    flush,
    saveState,
    error,
    setError,
    history,
    openDocumentSnapshots,
    currentProject,
    reopenClosed,
  } = useProject();
  const workspaceOpen = Boolean(project);
  const openSnapshotsRef = useRef(openDocumentSnapshots);
  openSnapshotsRef.current = openDocumentSnapshots;
  useEffect(() => {
    void window.alder?.setWindowLayout(workspaceOpen ? "workspace" : "start");
  }, [workspaceOpen]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsEditor = useRef<{
    origin: EditorHandle;
    identity: string;
  } | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [settingsCategory, setSettingsCategory] =
    useState<SettingsCategory>("Appearance");
  const [newOpen, setNewOpen] = useState(false);
  const {
    speed,
    setSpeed,
    volume: narrationVolume,
    setVolume: setNarrationVolume,
  } = usePlaybackSettings("narration");
  const narrationVolumeSlider = useWheelSlider(
    narrationVolume,
    setNarrationVolume,
    0,
    4,
    0.05,
  );
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpText, setHelpText] = useState(
    "Hover over a control or focus it with the keyboard to learn what it does.",
  );
  const [dropping, setDropping] = useState(false);
  const [audioFormat, setAudioFormat] = useStoredPreference(
    "alder.narrationFormat",
    "wav",
  );
  const [completion, setCompletion] = useState<string[]>([]);
  const [openTextFind, setOpenTextFind] = useState(false);
  const [showTextFiles, setShowTextFiles] = useState(false),
    [showTextFolder, setShowTextFolder] = useState(false);
  useEffect(() => {
    const panel = (event: Event) => {
      const value = (event as CustomEvent<{ projectId: string; panel: string }>)
        .detail;
      if (value.projectId !== project?.id) return;
      if (value.panel === "file") setShowTextFiles(true);
      if (value.panel === "folder") setShowTextFolder(true);
    };
    window.addEventListener("alder-txt-panel", panel);
    return () => window.removeEventListener("alder-txt-panel", panel);
  }, [project?.id]);
  const [textFileStatuses, setTextFileStatuses] = useState<
    Record<string, { dirty: boolean; path?: string }>
  >({});
  useEffect(() => {
    const written = (event: Event) => {
      const value = (
          event as CustomEvent<{
            projectId: string;
            text: string;
            path?: string;
          }>
        ).detail,
        snapshot = openSnapshotsRef
          .current()
          .find((p) => p.id === value.projectId);
      if (
        snapshot?.settings.documentKind === "txt" &&
        snapshot.book?.chapters[0]?.text === value.text
      )
        setTextFileStatuses((previous) => ({
          ...previous,
          [value.projectId]: {
            dirty: false,
            path: value.path || previous[value.projectId]?.path,
          },
        }));
    };
    window.addEventListener("alder-document-written", written);
    return () => window.removeEventListener("alder-document-written", written);
  }, []);
  useEffect(() => {
    const status = (event: Event) => {
      const value = (
        event as CustomEvent<{
          projectId: string;
          dirty: boolean;
          path?: string;
        }>
      ).detail;
      setTextFileStatuses((previous) =>
        previous[value.projectId]?.dirty === value.dirty &&
        previous[value.projectId]?.path === value.path
          ? previous
          : {
              ...previous,
              [value.projectId]: { dirty: value.dirty, path: value.path },
            },
      );
    };
    window.addEventListener("alder-txt-file-status", status);
    return () => window.removeEventListener("alder-txt-file-status", status);
  }, []);
  const [writePreview, setWritePreview] = useState<PreviewMode | false>(false);
  useEffect(() => setWritePreview(false), [project?.id]);
  const [requestedView, setView] = useState(() =>
      savedChoice("alder.view", ["Write", "Pages"], "Write"),
    ),
    [detail, setDetail] = useState(() =>
      savedChoice("alder.detail", ["Clip", "Devices", "Narration"], "Clip"),
    ),
    [selected, setSelected] = useState<string | null>(null),
    [ideas, setIdeas] = useState<Idea[]>([]),
    [voices, setVoices] = useState<Voice[]>([
      { id: "default", name: "Default" },
    ]),
    [jobs, setJobs] = useState<Job[]>([]),
    [capabilities, setCapabilities] = useState<any>(null);
  const paged = !!project && usesPageWorkspace(project);
  const view = paged ? requestedView : "Write";
  const [browserCategory, setBrowserCategory] = useState("Words");
  const [findPanel, setFindPanel] = useState<{
    initial: string;
    selection: { start: number; end: number };
    identity: string;
    projectId: string;
    book: boolean;
  } | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [linkDialog, setLinkDialog] = useState<{
    origin: EditorHandle;
    identity: string;
    text: string;
    source: string;
    targets: { id: string; name: string; label: string }[];
  } | null>(null);
  useEffect(() => setOutlineOpen(false), [project?.id]);
  const [voiceTestPlaying, setVoiceTestPlaying] = useState(false);
  const [structure, toggleStructure] = useStructurePreference("write");
  const [sandboxStructure, toggleSandboxStructure] = useStructurePreference("sandbox");
  const [browserOpen, setBrowserOpen] = useState(
      () => localStorage.getItem("alder.browserOpen") === "true",
    ),
    [detailOpen, setDetailOpen] = useState(
      () => localStorage.getItem("alder.detailOpen") === "true",
    ),
    [loop, setLoop] = useState(false),
    [playing, setPlaying] = useState(false),
    [documentPlaying, setDocumentPlaying] = useState(false),
    [sandboxPlaying, setSandboxPlaying] = useState(false),
    [sandboxRange, setSandboxRange] = useState<{
      start: number;
      end: number;
    } | null>(null),
    [time, setTime] = useState(0),
    [audioDuration, setAudioDuration] = useState(0),
    [activeJob, setActiveJob] = useState<Job | null>(null),
    [hint, setHint] = useState(""),
    [word, setWord] = useState("I"),
    [selection, setSelection] = useState(""),
    [lexicon, setLexicon] = useState<Lexicon | null>(null),
    [lexTab, setLexTab] = useState("Alternatives"),
    [candidate, setCandidate] = useState(""),
    [form, setForm] = useState<FormSpec | null>(null),
    [panel, setPanel] = useState<string | null>(null),
    [menu, setMenu] = useState<string | null>(null),
    [projectList, setProjectList] = useState<
      { id: string; name: string; updatedAt: string }[]
    >([]),
    [exportResult, setExportResult] = useState<any>(null),
    [busy, setBusy] = useState(""),
    [seed, setSeed] = useState(42),
    [previewRevision, setPreviewRevision] = useState(0),
    [devicePreview, setDevicePreview] = useState<{
      type: string;
      text: string;
      original: string;
    } | null>(null);
  const [uiScale, setUiScale] = useState(() =>
      savedChoice("alder.uiScale", UI_SCALES, "1"),
    ),
    [browserWidth, setBrowserWidth] = useState(() =>
      savedNumber("alder.browserWidth", 342, 240, 800),
    ),
    [detailHeight, setDetailHeight] = useState(() => {
      // Older builds wrote detailHeight but read bookSandboxHeight. Recover
      // the last resized height; their automatically saved 230px default
      // should use the new default instead.
      const legacy = savedNumber("alder.detailHeight", 230, 180, 700);
      return legacy !== 230
        ? legacy
        : savedNumber("alder.bookSandboxHeight", 287.5, 180, 700);
    });
  const [workbenchWidth, setWorkbenchWidth] = useState(() =>
    savedNumber("alder.workbenchWidth", 254, 160, 600),
  );
  const [chapterId, setChapterId] = useState<string | null>(null);
  const [writingFocus, setWritingFocusState] = useState(true);
  const writingFocusRef = useRef(true);
  const setWritingFocus = useCallback((value: boolean) => {
    writingFocusRef.current = value;
    setWritingFocusState(value);
  }, []);
  const bookEditor = useRef<EditorHandle>(null);
  const imageDestination = useRef<{ book: boolean; identity: string } | null>(
    null,
  );
  const editor = useRef<EditorHandle>(null),
    audio = useRef<HTMLAudioElement>(null),
    importFile = useRef<HTMLInputElement>(null),
    openFile = useRef<HTMLInputElement>(null),
    imageFile = useRef<HTMLInputElement>(null),
    voiceFile = useRef<HTMLInputElement>(null),
    lastPlayed = useRef(""),
    root = useRef<HTMLDivElement>(null);
  const resumeAudio = useNarrationGain(audio, narrationVolume);
  const narrationTransport = useSpeechTransport(audio, () => {
    setPlaying(false);
    setActiveJob(null);
    if (activeJob)
      void api(`/api/speech/jobs/${activeJob.id}/cancel`, "POST").catch(
        () => {},
      );
  });
  useSpeechJob(activeJob, setActiveJob);
  useEffect(() => {
    document.title = project ? `${project.name} — Alder` : "Alder";
  }, [project?.name]);
  const [openingProgress, setOpeningProgress] = useState<OpeningProgress | null>(null);
  const openingController = useRef<AbortController | null>(null);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const exportController = useRef<AbortController | null>(null);
  const cancelExport = useCallback(() => {
    exportController.current?.abort();
    setExportProgress(value => value && { stage: 'Cancelling export', cancellable: false });
  }, []);
  useEffect(() => {
    if (!exportProgress?.cancellable) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); cancelExport(); }
    };
    window.addEventListener('keydown', cancel, true);
    return () => window.removeEventListener('keydown', cancel, true);
  }, [exportProgress?.cancellable, cancelExport]);
  useEffect(() => () => exportController.current?.abort(), []);
  const cancelOpening = useCallback(() => {
    openingController.current?.abort();
    setOpeningProgress(value => value && { ...value, stage: 'Cancelling', cancellable: false });
  }, []);
  useEffect(() => {
    if (!openingProgress?.cancellable) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); cancelOpening(); }
    };
    window.addEventListener('keydown', cancel, true);
    return () => window.removeEventListener('keydown', cancel, true);
  }, [openingProgress?.cancellable, cancelOpening]);
  useEffect(() => () => openingController.current?.abort(), []);
  const openFiles = useCallback(
    async (files: File[]) => {
      if (openingController.current) { setError('Finish or cancel the current file import first.'); return; }
      const controller = new AbortController();
      openingController.current = controller;
      try {
        await flush();
        await openDocuments(files, load, findSource, { signal: controller.signal, progress: value => setOpeningProgress(current =>
          current && current.name === value.name && current.index === value.index && current.total === value.total && current.stage === value.stage && current.cancellable === value.cancellable ? current : value) });
        setView("Write");
        setPanel(null);
        setNewOpen(false);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      } finally {
        openingController.current = null;
        setOpeningProgress(null);
      }
    },
    [flush, load, findSource, setError],
  );
  const initialHandled = useRef(false);
  useEffect(() => {
    if (initialHandled.current || !initialIntent) return;
    initialHandled.current = true;
    void (async () => {
      if (initialIntent.project) await load(initialIntent.project, initialIntent.fresh);
      if (initialIntent.files) await openFiles(initialIntent.files);
      for (const path of initialIntent.paths || []) {
        const opened = await api<Project>("/api/projects/open", "POST", { path });
        await rememberDocumentFile(opened.id, path);
        await load(opened);
      }
    })().catch(cause => setError(String(cause.message || cause)));
  }, [initialIntent, load, openFiles, setError]);
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDropping(true);
      }
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDropping(false);
    };
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault();
      e.stopPropagation();
      setDropping(false);
      const files = Array.from(e.dataTransfer.files);
      void openFiles(files);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop, true);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop, true);
    };
  }, [openFiles]);
  const clip = project?.clips.find((c) => c.id === selected) || null,
    track = project?.tracks.find((t) => t.id === clip?.trackId) || null,
    content = clip ? chosenClip(clip) : null;
  const [sandboxSelection, setSandboxSelection] = useState<{
    identity: string;
    text: string;
  } | null>(null);
  const sandboxIdentity = `${project?.id}:${clip?.id}:${clip?.activeVariantId || "original"}`;
  const countedDraftText =
    !writingFocus && sandboxSelection?.identity === sandboxIdentity
      ? sandboxSelection.text
      : content?.text || "";
  const draftCounts = useMemo(
    () => ({
      words: words(countedDraftText),
      sentences: countSentences(countedDraftText),
    }),
    [countedDraftText],
  );
  const chapter =
    project?.book?.chapters.find((c) => c.id === chapterId) ||
    project?.book?.chapters[0];
  const activeContent = writingFocus && chapter ? chapter : content;
  const [referenceDialog, setReferenceDialog] = useState<{
    origin: EditorHandle;
    identity: string;
    source: string;
    index: ReferenceIndex;
  } | null>(null);
  const [fieldDialog, setFieldDialog] = useState<{
    origin: EditorHandle;
    identity: string;
    source: string;
  } | null>(null);
  const fieldRefresh = useRef(0);
  const [mailMergeDialog,setMailMergeDialog]=useState<{project:Project;origin:EditorHandle;identity:string;source:string}|null>(null);
  const [compareDialog,setCompareDialog]=useState<{project:Project;mode:'compare'|'combine'}|null>(null);
  const [runningDialog, setRunningDialog] = useState<{
    projectId: string;
    sectionId?: string;
    initial: RunningMatter;
    previous: RunningMatter;
    part: StoryPart;
    variant?: import('./runningMatter').StoryVariant;
    source: string;
  } | null>(null);
  const openRunningMatter = (
    sectionId?: string,
    part: StoryPart = "header",
    variant?: import('./runningMatter').StoryVariant,
  ) => {
    if (!project) return;
    const base = defaultRunningMatter(project.settings),
      source = runningMatterSignature(project);
    if (!sectionId) {
      setRunningDialog({
        projectId: project.id,
        initial: structuredClone(project.settings.runningMatter || base),
        previous: base,
        part,
        variant,
        source,
      });
      return;
    }
    let previous = base,
      found: DocNode | undefined;
    for (const chapter of project.book?.chapters || []) {
      if (chapter.include === false) continue;
      for (const node of chapter.document.content || []) {
        if (node.type !== "section_break") continue;
        if (node.attrs?.blockId === sectionId) {
          found = node;
          break;
        }
        previous = resolveRunningMatter(previous, node.attrs?.runningMatter);
      }
      if (found) break;
    }
    if (found)
      setRunningDialog({
        projectId: project.id,
        sectionId,
        initial: structuredClone(found.attrs?.runningMatter || {}),
        previous,
        part,
        variant,
        source,
      });
  };
  const fieldInsertRequest = useRef(0);
  const contentsRequest = useRef(0);
  const [sourcesDialog,setSourcesDialog]=useState<{origin:EditorHandle;identity:string;initial?:DocNode;projectId:string}|null>(null);
  const [accessibilityDialog,setAccessibilityDialog]=useState<{origin:EditorHandle;identity:string;projectId:string;issues:AccessibilityIssue[];scope:string}|null>(null);
  const sourcesRequest = useRef(0);
  const sourcesAbort=useRef<AbortController|null>(null);
  useEffect(()=>{sourcesRequest.current++;sourcesAbort.current?.abort();setSourcesDialog(null);},[project?.id]);
  const [contentsDialog, setContentsDialog] = useState<{
    origin: EditorHandle;
    identity: string;
    source: string;
    node?: DocNode;
    index: ReferenceIndex;
  } | null>(null);
  const targetEditor = () =>
    writingFocus ? bookEditor.current : editor.current;
  const citationProjectSignature=(value:Project)=>JSON.stringify([value.id,value.book,value.clips,value.settings.citationStyle]);
  const applyCitationProject=(draft:Project,snapshot:Project)=>{draft.book=snapshot.book;draft.clips=snapshot.clips;draft.settings.citationStyle=snapshot.settings.citationStyle||'apa';};
  const sourcesAction=async(action:'insert'|'bibliography'|'update',style:CitationStyle,items:CitationItem[]=[],title='References',entryStyle:string|null=null,sources:CitationSource[]=[])=>{
    if(!sourcesDialog)throw new Error('Open Sources again.');
    const request=++sourcesRequest.current,{origin,identity,projectId}=sourcesDialog;
    sourcesAbort.current?.abort();const abort=new AbortController();sourcesAbort.current=abort;
    if(origin.getIdentity()!==identity)throw new Error('The document changed. Open Sources again.');
    let snapshot:Project|undefined;change(draft=>{snapshot=structuredClone(draft);});
    if(!snapshot||snapshot.id!==projectId)throw new Error('The document is no longer open.');
    const current=snapshot.book?.chapters.find(chapter=>identity===`${projectId}:${chapter.id}:formatted`);
    if(!current)throw new Error('Select a chapter in Write before opening Sources.');
    const before=citationProjectSignature(snapshot);
    const bibliography={type:'bibliography',attrs:{blockId:'block_'+crypto.randomUUID(),title,entryStyle,entryIds:[],renderedStyle:style},content:[{type:'paragraph'}]};
    const preparedCitation=action==='insert'?origin.prepareCitation({type:'citation',attrs:{items,renderedStyle:style},content:[{type:'text',text:'[Citation]'}]}):null;
    const preparedBibliography=action==='bibliography'?origin.prepareContents(bibliography):null;
    if(action!=='update'&&!preparedCitation&&!preparedBibliography)throw new Error('The document is unavailable.');
    current.document=preparedCitation?.document||preparedBibliography?.document||current.document;
    if(action==='update')for(const chapter of snapshot.book?.chapters||[])chapter.document=replaceCitationSources(chapter.document,new Map(sources.map(source=>[source.id,source])));
    snapshot.settings.citationStyle=style;
    await refreshProjectCitations(snapshot,abort.signal);
    let unchanged=false;change(draft=>{unchanged=citationProjectSignature(draft)===before;});
    if(request!==sourcesRequest.current)return;
    if(!unchanged||origin.getIdentity()!==identity)throw new Error('The document changed while citations were formatting. Try again.');
    const commit=(document:DocNode,text:string)=>{current.document=document;current.text=text;change(draft=>applyCitationProject(draft,snapshot!));};
    if(preparedCitation){if(!preparedCitation.apply(current.document,commit))throw new Error('The citation could not be applied. Check the current review settings and reopen Sources.');}
    else if(preparedBibliography){const find=(node:DocNode):DocNode|undefined=>node.attrs?.blockId===bibliography.attrs.blockId?node:node.content?.map(find).find(Boolean);const generated=find(current.document);if(!generated||!preparedBibliography.apply(generated,commit,current.document))throw new Error('The bibliography could not be applied. Reopen Sources.');}
    else change(draft=>applyCitationProject(draft,snapshot!));
  };
  const refreshCitationsBeforeSave=async()=>{
    const current = currentProject();
    if (!current || !projectHasCitations(current)) return;
    let snapshot:Project|undefined;change(draft=>{snapshot=structuredClone(draft);});if(!snapshot)return;
    const before=citationProjectSignature(snapshot);await refreshProjectCitations(snapshot);
    if(citationProjectSignature(snapshot)===before)return;
    let applied=false;change(draft=>{if(citationProjectSignature(draft)===before){applyCitationProject(draft,snapshot!);applied=true;}});
    if(!applied)throw new Error('The document changed while citations were formatting. Save again.');
  };
  const openLink = (inWrite: boolean) => {
    const origin = inWrite ? bookEditor.current : editor.current;
    if (!origin || !project) return;
    const targets = bookBookmarkTargets(project);
    const local =
      !inWrite && content
        ? bookmarkTargets(content.document).map((item) => ({
            ...item,
            label: `${item.name} · Sandbox`,
          }))
        : [];
    setLinkDialog({
      origin,
      identity: origin.getIdentity(),
      source: origin.getText(),
      text: origin.getSelection() || word,
      targets: [...local, ...targets],
    });
  };
  useEffect(() => {
    const openContents = (event: Event) => {
      if (!project) return;
      const { identity, node } = (
        event as CustomEvent<{ identity: string; node?: DocNode }>
      ).detail;
      const origin = bookEditor.current;
      if (origin?.getIdentity() === identity)
        setContentsDialog({
          origin,
          identity,
          node,
          source: origin.getText(),
          index: projectContentsIndex(project),
        });
    };
    const openField = (event: Event) => {
      if (!project) return;
      const identity = (event as CustomEvent<{ identity: string }>).detail
        .identity;
      const origin = [bookEditor.current, editor.current].find(
        (value) => value?.getIdentity() === identity,
      );
      if (origin)
        setFieldDialog({ origin, identity, source: origin.getText() });
    };
    const openMailMerge=(event:Event)=>{
      const identity=(event as CustomEvent<{identity:string}>).detail.identity,origin=bookEditor.current;
      if(!project||origin?.getIdentity()!==identity)return;
      void (async()=>{
        await flush();
        const saved=await api<Project>(`/api/projects/${project.id}`);
        if(origin.getIdentity()===identity)setMailMergeDialog({project:saved,origin,identity,source:origin.getText()});
      })().catch(cause=>setError((cause as Error).message));
    };
    window.addEventListener('alder-mail-merge',openMailMerge);
    const openComparison=(event:Event)=>{
      const {identity,mode='compare'}=(event as CustomEvent<{identity:string;mode?:'compare'|'combine'}>).detail;
      if(!project||bookEditor.current?.getIdentity()!==identity)return;
      void(async()=>{await flush();const saved=await api<Project>(`/api/projects/${project.id}`);if(bookEditor.current?.getIdentity()===identity)setCompareDialog({project:saved,mode});})().catch(cause=>setError((cause as Error).message));
    };
    window.addEventListener('alder-compare-documents',openComparison);
    const open = (event: Event) => {
      if (!project) return;
      const identity = (event as CustomEvent<{ identity: string }>).detail
        .identity;
      const origin = [bookEditor.current, editor.current].find(
        (value) => value?.getIdentity() === identity,
      );
      if (!origin) return;
      setReferenceDialog({
        origin,
        identity,
        source: origin.getText(),
        index: projectReferenceIndex(
          project,
          origin === editor.current ? content?.document : undefined,
        ),
      });
    };
    const update = () => {
      const request = ++fieldRefresh.current;
      void (async () => {
        let snapshot: Project | undefined;
        change((draft) => {
          snapshot = structuredClone(draft);
        });
        if (!snapshot) return;
        const signature = (p: Project) =>
          JSON.stringify([p.id, p.name, p.book, p.clips, p.styles, p.settings]);
        const before = signature(snapshot);
        await refreshProjectCitations(snapshot);
        updateProjectReferences(snapshot);
        let pages: PageReferenceValues | undefined;
        if (hasPageReferences(snapshot)) {
          setHint("Updating page references…");
          pages = await api<PageReferenceValues>(
            `/api/projects/${snapshot.id}/layout-fields`,
            "POST",
            { project: snapshot },
          );
        }
        if (request !== fieldRefresh.current) return;
        let applied = false;
        change((draft) => {
          if (signature(draft) !== before) return;
          applyCitationProject(draft,snapshot!);
          updateProjectReferences(draft);
          if (pages) {
            updatePageReferences(draft, pages);
            updateProjectReferences(draft);
          }
          applied = true;
        });
        setHint(
          applied
            ? "Fields updated. Unavailable references and empty document properties are marked in the document."
            : "The document changed while fields were updating. Update fields again.",
        );
      })().catch((error) => setError(String(error.message || error)));
    };
    const navigate = (event: Event) => {
      const detail = (
        event as CustomEvent<{ projectId: string; target: string }>
      ).detail;
      if (!project || project.id !== detail.projectId) return;
      const index = projectReferenceIndex(
        project,
        content?.document,
      );
      const entry=index.indexEntries.find(entry=>entry.id===detail.target);
      const item=index.targets.get(detail.target)||(entry?{id:entry.id,chapter:entry.chapter,valid:true}:undefined);
      if (!item?.valid) {
        setHint("This reference target is no longer available.");
        return;
      }
      const jump = (origin: EditorHandle) => origin.navigateReference(item.id);
      if (item.chapter) withOutlineEditor(item.chapter, jump);
      else if (editor.current) jump(editor.current);
    };
    const openRunning = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          projectId: string;
          sectionId?: string;
          part?: StoryPart;
          variant?: import('./runningMatter').StoryVariant;
        }>
      ).detail;
      if (detail.projectId === project?.id)
        openRunningMatter(detail.sectionId, detail.part, detail.variant);
    };
    const openSources=(event:Event)=>{const identity=(event as CustomEvent<{identity:string}>).detail.identity;const origin=bookEditor.current;if(project&&origin?.getIdentity()===identity)setSourcesDialog({origin,identity,initial:origin.citationSelection(),projectId:project.id});};
    window.addEventListener('alder-sources-dialog',openSources);
    const openAccessibility=(event:Event)=>{
      const {identity,document}=(event as CustomEvent<{identity:string;document:DocNode}>).detail;
      const origin=[bookEditor.current,editor.current].find(value=>value?.getIdentity()===identity);
      if(!project||!origin)return;
      const writing=origin===bookEditor.current;
      const sources=writing?projectAccessibilitySources(project).map(source=>source.chapterId===chapter?.id?{...source,document}:source):[{document,title:'Sandbox draft'}];
      setAccessibilityDialog({origin,identity,projectId:project.id,scope:writing?'Included document content':'Current Sandbox draft',issues:accessibilityIssues(sources,writing?project.settings.runningMatter:undefined)});
    };
    window.addEventListener('alder-accessibility-check',openAccessibility);
    window.addEventListener("alder-running-matter", openRunning);
    window.addEventListener("alder-reference-dialog", open);
    window.addEventListener("alder-field-dialog", openField);
    window.addEventListener("alder-contents-dialog", openContents);
    window.addEventListener("alder-update-references", update);
    window.addEventListener("alder-reference-navigate", navigate);
    return () => {
      window.removeEventListener('alder-mail-merge',openMailMerge);
      window.removeEventListener('alder-compare-documents',openComparison);
      window.removeEventListener('alder-sources-dialog',openSources);
      window.removeEventListener('alder-accessibility-check',openAccessibility);
      window.removeEventListener("alder-reference-dialog", open);
      window.removeEventListener("alder-running-matter", openRunning);
      window.removeEventListener("alder-field-dialog", openField);
      window.removeEventListener("alder-contents-dialog", openContents);
      window.removeEventListener("alder-update-references", update);
      window.removeEventListener("alder-reference-navigate", navigate);
    };
  }, [project, content, chapter?.id, change, flush]);
  const proofreading = useProofreading(
    activeContent?.text,
    `${project?.id || ""}:${writingFocus ? "chapter:" + chapter?.id : "clip:" + clip?.id + ":" + clip?.activeVariantId}`,
    project,
    flush,
    activeContent?.document,
    writingFocus ? project?.language : clip?.language || project?.language,
  );
  const analysis = proofreading.result;
  const [proofreadingOpen, setProofreadingOpen] = useState(false);
  useEffect(() => {
    const improve = (event:KeyboardEvent) => {
      const editor = targetEditor();
      if(event.key !== 'F7' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !editor?.hasFocus?.())return;
      event.preventDefault();
      const selection = editor.getSelectionOffsets();
      const target = selection.start === selection.end ? sentenceRange(editor.getText(), selection.start) : selection;
      proofreading.improve(target.start,target.end);
      setProofreadingOpen(true);
    };
    window.addEventListener('keydown',improve);
    return ()=>window.removeEventListener('keydown',improve);
  }, [proofreading]);
  useEffect(() => {
    const select = (event: Event) => {
      setDetail("Clip");
      setDetailOpen(true);
      setLexTab("Checks");
    };
    window.addEventListener("alder-proofreading-select", select);
    return () =>
      window.removeEventListener("alder-proofreading-select", select);
  }, []);
  const run = useCallback(
    async (fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [setError],
  );
  useEffect(() => {
    api<{ ideas: Idea[] }>("/api/ideas")
      .then((r) => setIdeas(r.ideas))
      .catch(() => {});
    api<{ voices: Voice[] }>("/api/speech/voices")
      .then((r) => setVoices(r.voices))
      .catch(() => {});
    api("/api/speech/capabilities")
      .then(setCapabilities)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!project || project.clips.length) return;
    change((p) => {
      if (p.clips.length) return;
      if (!p.tracks.length)
        p.tracks.push({
          id: uid(),
          name: "Drafts",
          color: "#999999",
          role: "Writing",
          voiceId: "default",
          muted: false,
          solo: false,
          devices: [],
        });
      p.clips.push(newClip(p.tracks[0].id, 0, "", "Untitled Draft"));
    });
  }, [project?.id]);
  useEffect(() => {
    if (project && !project.clips.some((c) => c.id === selected))
      setSelected(project.clips[0]?.id || null);
  }, [project?.id, project?.clips.length, selected]);
  useEffect(() => {
    if (!project || (detail !== "Narration" && !activeJob)) return;
    let cancelled = false;
    const get = async () => {
      try {
        const result = await api<{ jobs: Job[] }>(
          `/api/projects/${project.id}/speech?summary=true`,
        );
        if (!cancelled) {
          setJobs(current => result.jobs.map(row => {
            const hydrated=current.find(job=>job.id===row.id&&!job.summary);
            return hydrated && hydrated.eventSequence===row.eventSequence ? hydrated : row;
          }));
          if (activeJob) {
            const updated = result.jobs.find((j) => j.id === activeJob.id);
            if (updated && !updated.summary)
              setActiveJob((previous) =>
                previous?.id === updated.id &&
                (updated.eventSequence || 0) >= (previous.eventSequence || 0)
                  ? updated
                  : previous,
              );
          }
        }
      } catch {}
    };
    void get();
    const id = detail === "Narration" ? setInterval(get, 15000) : undefined;
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [project?.id, activeJob?.id, detail]);
  useEffect(() => {
    if (activeJob)
      setJobs((current) => [
        activeJob,
        ...current.filter((j) => j.id !== activeJob.id),
      ]);
  }, [activeJob]);
  useEffect(() => {
    if (!activeJob) return;
    if (
      activeJob.audioUrl &&
      ["ready", "completed"].includes(activeJob.status) &&
      lastPlayed.current !== activeJob.id
    ) {
      lastPlayed.current = activeJob.id;
      if (audio.current) {
        audio.current.src = mediaUrl(activeJob.audioUrl);
        audio.current.playbackRate = speed;
        void narrationTransport
          .play()
          .catch(() => setHint("Audio is ready. Press Play to listen."));
      }
    }
  }, [activeJob]);
  useEffect(() => {
    if (audio.current) {
      audio.current.playbackRate = speed;
      audio.current.loop = loop;
    }
  }, [speed, loop]);
  useEffect(() => {
    let cancelled = false;
    if (!word.trim() || !browserOpen) {
      setLexicon(null);
      return;
    }
    const timer = setTimeout(
      () =>
        api<Lexicon>(
          `/api/lexicon?word=${encodeURIComponent(word)}&projectId=${project?.id || ""}`,
        )
          .then((r) => {
            if (!cancelled) setLexicon(r);
          })
          .catch(() => {}),
      200,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [word, project?.id, project?.dictionary, browserOpen]);
  useEffect(
    () =>
      window.alder?.onCloseRequest(async () => {
        window.dispatchEvent(new Event("alder-save-document-position"));
        await flush();
      }),
    [flush],
  );
  useEffect(() => {
    let pending = Promise.resolve();
    return window.alder?.onOpenFiles?.((paths) => {
      for (const path of paths)
        pending = pending
          .then(async () => {
            await flush();
            const opened = await api<Project>("/api/projects/open", "POST", {
              path,
            });
            await rememberDocumentFile(opened.id, path);
            await load(opened);
            setPanel(null);
          })
          .catch((error) => setError(String(error.message || error)));
    });
  }, [flush, load]);
  useEffect(() => {
    for (const [key, value] of Object.entries({
      view,
      detail,
      browserOpen,
      detailOpen,
      uiScale,
      browserWidth,
      bookSandboxHeight: detailHeight,
    }))
      localStorage.setItem(`alder.${key}`, String(value));
    localStorage.removeItem("alder.detailHeight");
    document.documentElement.style.setProperty("--ui-scale", uiScale);
  }, [
    view,
    detail,
    browserOpen,
    detailOpen,
    uiScale,
    browserWidth,
    detailHeight,
  ]);
  const selectClip = (id: string) => {
    setSelected(id);
    setDetailOpen(true);
    setCandidate("");
    setDevicePreview(null);
  };
  const updateContent = (document: DocNode, text: string, settings?: {defaultTabStopPt:number}) =>
    change((p) => {
      const c = p.clips.find((x) => x.id === selected);
      if (!c) return;
      const target = c.variants.find((v) => v.id === c.activeVariantId) || c;
      target.document = document;
      target.text = text;
      if(settings)Object.assign(p.settings,settings);
    });
  const createClip = (
    trackId: string,
    slot: number,
    text = "",
    title = "Untitled draft",
  ) => {
    const id = uid();
    change((p) => {
      if (!trackId) {
        const t: Track = {
          id: uid(),
          name: "Language",
          color: "#9baeff",
          role: "Writing",
          voiceId: "default",
          muted: false,
          solo: false,
          devices: [],
        };
        p.tracks.push(t);
        trackId = t.id;
      }
      while (p.clips.some((c) => c.trackId === trackId && c.slot === slot))
        slot++;
      p.clips.push({ ...newClip(trackId, slot, text, title), id });
    });
    setSelected(id);
    setDetail("Clip");
    setDetailOpen(true);
    setWritingFocus(false);
    setTimeout(() => editor.current?.focus(), 50);
  };
  const deleteDraft = () => {
    if (!clip) return;
    setForm({
      title: "Delete draft",
      description:
        "This removes the sandbox draft. Text already copied into the book is retained. You can undo the change.",
      fields: [],
      submit: "Delete",
      action: () =>
        change((p) => {
          p.clips = p.clips.filter((c) => c.id !== clip.id);
          p.placements = p.placements.filter((x) => x.clipId !== clip.id);
        }),
    });
  };
  const newProject = () => {
    void run(async () => {
      await flush();
      setNewOpen(true);
    });
  };
  const collate = (id: string, sectionId?: string) => {
    const source = project?.clips.find((c) => c.id === id);
    if (!source) return;
    bookEditor.current?.insertDocument(chosenClip(source).document);
    setHint(
      "Inserted a copy into the chapter. The sandbox keeps its own wording.",
    );
  };
  const insertIdea = (idea: Idea) => {
    if (targetEditor()) {
      targetEditor()!.insert(idea.word);
      setHint(`Inserted “${idea.word}” from ${idea.category}.`);
    } else if (project)
      createClip(project.tracks[0]?.id || "", 0, idea.word, idea.word);
  };
  const addDevice = (type: string) => {
    const target = track || project?.tracks[0];
    if (target)
      change((p) =>
        p.tracks
          .find((t) => t.id === target.id)!
          .devices.push({ id: uid(), type, enabled: true, settings: {} }),
      );
    setDetail("Devices");
    setDetailOpen(true);
  };
  const startSpeech = async (
    id?: string,
    scope = "clip",
    overrideText?: string,
  ) => {
    if (!project) return;
    const epoch = narrationTransport.prepare();
    await flush();
    if (epoch !== narrationTransport.epoch) return;
    const c = project.clips.find((c) => c.id === (id || selected));
    const t = project.tracks.find((t) => t.id === c?.trackId);
    const request: any = {
      scope,
      seed,
      ...DEFAULT_SPEECH_OPTIONS,
      ...(project.settings.speechOptions || {}),
      verify: true,
      format: audioFormat,
    };
    if (scope !== "collation")
      request.voiceId = c?.voiceId || t?.voiceId || "default";
    if (scope === "clip" && c) request.clipId = c.id;
    if (overrideText) request.text = overrideText;
    if (scope === "selection") {
      request.text = overrideText || selection || (c && chosenClip(c).text);
      if (!request.text) throw new Error("Select some text to read.");
    }
    if (scope === "clip" && !c)
      throw new Error("Create or select a draft first.");
    const job = await api<Job>(
      `/api/projects/${project.id}/speech`,
      "POST",
      request,
    );
    if (epoch !== narrationTransport.epoch) {
      void api(`/api/speech/jobs/${job.id}/cancel`, "POST");
      return;
    }
    setActiveJob(job);
    setJobs((j) => [job, ...j.filter((x) => x.id !== job.id)]);
    setHint("Preparing local narration…");
  };
  const transport = () => {
    if (
      audio.current?.src &&
      activeJob &&
      ["ready", "completed"].includes(activeJob.status)
    ) {
      if (playing) narrationTransport.pause();
      else void narrationTransport.resume().catch((e) => setError(e.message));
    } else void run(() => startSpeech(selected || undefined, "collation"));
  };
  const saveProject = async (mode: "save" | "saveAs" | "copy" = "save") => {
    if (!project) return;
    await refreshCitationsBeforeSave();
    await flush();
    if (window.alder?.saveDocument) {
      const format = ["txt", "docx"].includes(project.settings.documentKind)
        ? project.settings.preferredFormat || project.settings.documentKind
        : "alder";
      const saved = await window.alder.saveDocument(
        project.id,
        format,
        project.name,
        mode,
      );
      if (saved) {
        retain(project.id);
        if (mode !== "copy" && project.settings.documentKind === "txt")
          window.dispatchEvent(
            new CustomEvent("alder-document-written", {
              detail: {
                projectId: project.id,
                text: project.book?.chapters[0]?.text || "",
              },
            }),
          );
        if (mode !== "copy") await rememberDocumentFile(project.id, saved);
        setHint(`Saved ${saved}`);
      }
      return;
    }
    if (["txt", "docx"].includes(project.settings.documentKind)) {
      const format =
        project.settings.preferredFormat || project.settings.documentKind;
      const result = await api(`/api/projects/${project.id}/export`, "POST", {
        format,
      });
      const saved = await download(
        result.downloadUrl,
        `${project.name}.${format}`,
      );
      if (!saved) return;
      retain(project.id);
      if (mode !== "copy" && project.settings.documentKind === "txt")
        window.dispatchEvent(
          new CustomEvent("alder-document-written", {
            detail: {
              projectId: project.id,
              text: project.book?.chapters[0]?.text || "",
            },
          }),
        );
      setHint(`Saved ${project.name}.${format}`);
      return;
    }
    const path = window.alder ? await window.alder.savePath() : undefined;
    if (window.alder && !path) return;
    const result = await api(`/api/projects/${project.id}/save`, "POST", {
      path,
    });
    retain(project.id);
    setHint(`Project saved to ${result.path}`);
  };
  const openSettings = (category?: SettingsCategory) => {
    const origin = targetEditor();
    settingsEditor.current =
      origin && document.activeElement?.closest('[contenteditable="true"]')
        ? { origin, identity: origin.getIdentity() }
        : null;
    if (category) setSettingsCategory(category);
    setMenu(null);
    setPanel(null);
    setSettingsOpen(true);
  };
  const closeSettings = () => {
    setSettingsOpen(false);
    const target = settingsEditor.current;
    settingsEditor.current = null;
    if (target)
      requestAnimationFrame(() => {
        if (target.origin.getIdentity() === target.identity)
          target.origin.focus();
      });
    void run(flush);
  };
  const openPanel = (name: string) => {
    setFindPanel(null);
    setOutlineOpen(false);
    setMenu(null);
    if (["settings", "rules", "accessibility"].includes(name)) {
      openSettings(
        name === "rules"
          ? "Language Rules"
          : name === "accessibility"
            ? "Appearance"
            : undefined,
      );
      return;
    }
    if (!project && name === "projects") {
      window.dispatchEvent(new Event("alder-open-start"));
      return;
    }
    const libraryCategories: Record<string, string> = {
      voices: "Voices",
      styles: "Styles",
      templates: "Templates",
      projects: "Projects",
      assets: "Project Assets",
    };
    if (libraryCategories[name]) {
      if (name === "projects")
        void run(async () =>
          setProjectList(
            (await api<{ projects: any[] }>("/api/projects")).projects,
          ),
        );
      setBrowserCategory(libraryCategories[name]);
      setBrowserOpen(true);
      setPanel(null);
      return;
    }
    if (name === "import") {
      importFile.current?.click();
      return;
    }
    if (name === "ideas") {
      setForm({
        title: "Add a Word",
        description: "Add a word or expression to your library.",
        fields: [
          { name: "word", label: "Word or expression", required: true },
          {
            name: "category",
            label: "Category",
            value: "Prime",
            required: true,
          },
          { name: "pos", label: "Part of speech", value: "pronoun" },
          {
            name: "definition",
            label: "Definition or meaning",
            type: "textarea",
          },
          { name: "example", label: "Example in context" },
        ],
        submit: "Add sample",
        action: (v) =>
          change((p) =>
            p.ideas.push({
              id: uid(),
              word: v.word,
              category: v.category,
              pos: v.pos,
              definition: v.definition,
              examples: v.example ? [v.example] : [],
              tags: [],
            }),
          ),
      });
      return;
    }
    setPanel(name);
  };
  const duplicate = () => {
    if (!clip || !content) return;
    createClip(clip.trackId, clip.slot + 1, content.text, `${clip.title} copy`);
    change((p) => {
      const added = p.clips[p.clips.length - 1];
      added.document = structuredClone(content.document);
    });
  };
  const variant = () => {
    if (!clip || !content) return;
    const id = uid();
    change((p) => {
      const c = p.clips.find((c) => c.id === clip.id)!;
      c.variants.push({
        id,
        name: `Take ${c.variants.length + 2}`,
        document: structuredClone(content.document),
        text: content.text,
        createdAt: new Date().toISOString(),
      });
      c.activeVariantId = id;
    });
  };
  const splitClip = () => {
    if (!clip || !content) return;
    const blocks = content.document.content || [];
    if (blocks.length < 2) {
      setHint(
        "Split at a paragraph boundary: add a paragraph break at the split point first.",
      );
      return;
    }
    setForm({
      title: "Split draft",
      description:
        "Create two independent drafts at a paragraph boundary. The source draft, its takes, and existing collation placements are retained.",
      fields: [
        {
          name: "after",
          label: `Split after paragraph (1–${formatInteger(blocks.length - 1)})`,
          value: Math.max(1, Math.floor(blocks.length / 2)),
          type: "number",
        },
      ],
      submit: "Create split drafts",
      action: (v) => {
        const index = Number(v.after);
        if (index < 1 || index >= blocks.length)
          throw new Error("Choose a paragraph boundary within this draft.");
        const firstId = uid();
        change((p) => {
          let slot =
            Math.max(
              ...p.clips
                .filter((c) => c.trackId === clip.trackId)
                .map((c) => c.slot),
              -1,
            ) + 1;
          const a = {
            ...newClip(clip.trackId, slot, "", `${clip.title} · first`),
            id: firstId,
            document: {
              type: "doc",
              content: structuredClone(blocks.slice(0, index)),
            },
          };
          const b = {
            ...newClip(clip.trackId, slot + 1, "", `${clip.title} · second`),
            document: {
              type: "doc",
              content: structuredClone(blocks.slice(index)),
            },
          };
          p.clips.push(a, b);
        });
        setSelected(firstId);
        setHint(
          "Two independent drafts created. Existing source and collation are unchanged.",
        );
      },
    });
  };
  const mergeClip = () => {
    if (!clip || !project) return;
    const next = project.clips
      .filter((c) => c.trackId === clip.trackId && c.slot > clip.slot)
      .sort((a, b) => a.slot - b.slot)[0];
    if (!next) {
      setHint(
        "Place another draft below this one on the same track to consolidate.",
      );
      return;
    }
    const id = uid();
    change((p) => {
      const a = p.clips.find((c) => c.id === clip.id)!,
        b = p.clips.find((c) => c.id === next.id)!;
      const slot =
        Math.max(
          ...p.clips
            .filter((c) => c.trackId === clip.trackId)
            .map((c) => c.slot),
          -1,
        ) + 1;
      p.clips.push({
        ...newClip(
          clip.trackId,
          slot,
          `${chosenClip(a).text}\n${chosenClip(b).text}`,
          `${clip.title} + ${next.title}`,
        ),
        id,
        document: {
          type: "doc",
          content: [
            ...structuredClone(chosenClip(a).document.content || []),
            ...structuredClone(chosenClip(b).document.content || []),
          ],
        },
      });
    });
    setSelected(id);
    setHint(
      "Created a combined draft. The source drafts, takes and collation placements are retained.",
    );
  };
  const findReplace = () => {
    if (!project || !activeContent) return;
    setPanel(null);
    setOutlineOpen(false);
    setFindPanel({
      initial: targetEditor()?.getSelection() || "",
      selection: targetEditor()?.getSelectionOffsets() || { start: 0, end: 0 },
      identity: `${project.id}:${activeContent.id}`,
      projectId: project.id,
      book: writingFocus,
    });
  };
  const withOutlineEditor = (
    id: string,
    action: (editor: EditorHandle) => void,
  ) => {
    const expectedIdentity = `${project?.id}:${id}:formatted`;
    setChapterId(id);
    setWritingFocus(true);
    setView("Write");
    setWritePreview(false);
    window.dispatchEvent(new Event("alder-show-formatted-document"));
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (bookEditor.current?.getIdentity() === expectedIdentity)
          action(bookEditor.current);
      }),
    );
  };
  const printDocument = () =>
    void run(async () => {
      await flush();
      setView("Write");
      setPreviewRevision((n) => n + 1);
      setWritePreview("print");
      setHint(
        "Review the PDF, then choose Print this PDF to select your printer, pages and copies.",
      );
    });
  useEffect(() => {
    const navigate = (event: Event) => {
      const { projectId, target } = (
        event as CustomEvent<{ projectId: string; target: string }>
      ).detail;
      if (!project || project.id !== projectId) return;
      const targets = bookBookmarkTargets(project);
      const item =
        targets.find((item) => item.id === target) ||
        targets.find((item) => item.name === target);
      if (item)
        withOutlineEditor(item.chapter, (editor) =>
          editor.navigateBookmark(item.id),
        );
      else setHint("This bookmark is no longer in the document.");
    };
    window.addEventListener("alder-bookmark-navigate", navigate);
    return () =>
      window.removeEventListener("alder-bookmark-navigate", navigate);
  }, [project]);
  const historyInteraction = useRef(0);
  useEffect(() => {
    const changed = () => {
      historyInteraction.current++;
    };
    window.addEventListener("pointerdown", changed, true);
    window.addEventListener("keydown", changed, true);
    return () => {
      window.removeEventListener("pointerdown", changed, true);
      window.removeEventListener("keydown", changed, true);
    };
  }, []);
  useEffect(() => {
    const restore = (event: Event) => {
      const interaction = historyInteraction.current;
      const { projectId, identity } = (
        event as CustomEvent<{ projectId: string; identity: string }>
      ).detail;
      if (!project || project.id !== projectId) return;
      const source = identity.slice(projectId.length + 1).split(":")[0];
      const book = !!project.book?.chapters.some((c) => c.id === source);
      if (book) {
        setChapterId(source);
        setWritingFocus(true);
        setView("Write");
        setWritePreview(false);
      } else if (project.clips.some((c) => c.id === source)) {
        setSelected(source);
        setWritingFocus(false);
        setDetailOpen(true);
      } else return;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (
            interaction !== historyInteraction.current ||
            !(book ? bookEditor : editor).current
              ?.getIdentity()
              .startsWith(projectId + ":" + source + ":")
          )
            return;
          if (book)
            window.dispatchEvent(
              new Event(
                identity.endsWith(":raw")
                  ? "alder-show-raw-document"
                  : "alder-show-formatted-document",
              ),
            );
          requestAnimationFrame(() => {
            const target = (book ? bookEditor : editor).current;
            if (
              interaction === historyInteraction.current &&
              target?.getIdentity() === identity
            )
              target.focus();
          });
        }),
      );
    };
    window.addEventListener("alder-history-source", restore);
    return () => window.removeEventListener("alder-history-source", restore);
  }, [project]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        openSettings();
        return;
      }
      if ((e.target as HTMLElement).closest("dialog[open]")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        newProject();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") {
        e.preventDefault();
        if (project) openFile.current?.click();
        else window.dispatchEvent(new Event("alder-open-start"));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "w" && project) {
        e.preventDefault();
        void close(project.id);
        return;
      }
      if (e.ctrlKey && e.key === "Tab" && documents.length > 1) {
        e.preventDefault();
        const at = documents.findIndex((item) => item.id === project?.id);
        void activate(
          documents[
            (at + (e.shiftKey ? -1 : 1) + documents.length) % documents.length
          ].id,
        );
        return;
      }
      const editable = (e.target as HTMLElement).closest(
        "input,textarea,select,[contenteditable=true]",
      );
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void run(() => saveProject(e.shiftKey ? "saveAs" : "save"));
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        findReplace();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p" && project) {
        e.preventDefault();
        printDocument();
      }
      if (!editable) {
        if (e.code === "Space") {
          e.preventDefault();
          window.dispatchEvent(
            new CustomEvent("alder-reading-command", { detail: "toggle" }),
          );
        }
        if ((e.ctrlKey || e.metaKey) && e.key === "z") {
          e.preventDefault();
          void run(() => history(e.shiftKey ? "redo" : "undo"));
        }
      }
      if (e.key === "Escape") {
        setMenu(null);
        setForm(null);
        setPanel(null);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });
  useEffect(() => {
    const switchWorkspace = (event: KeyboardEvent) => {
      if (
        !paged ||
        event.key !== "Tab" ||
        event.repeat ||
        event.shiftKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.isComposing
      )
        return;
      const target = event.target as HTMLElement;
      if (
        form ||
        panel ||
        newOpen ||
        document.querySelector(
          'dialog[open], [role="dialog"]:not(.arrangement-page-focus), [role="menu"]',
        ) ||
        target.closest("input, textarea, select, [contenteditable=true]")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      setWritePreview(false);
      setView((current) => (current === "Pages" ? "Write" : "Pages"));
    };
    window.addEventListener("keydown", switchWorkspace, true);
    return () => window.removeEventListener("keydown", switchWorkspace, true);
  }, [paged, form, panel, newOpen]);
  const initialCommandHandled = useRef(false);
  useEffect(() => {
      const handle = (command: string) => {
        if (command === "save") void run(saveProject);
        if (command === "new") newProject();
        if (command === "open") {
          if (project) openFile.current?.click();
          else openPanel("projects");
        }
        if (command === "export") openPanel("export");
        if (command === "settings") openSettings();
      };
      if (!initialCommandHandled.current && initialIntent?.command) {
        initialCommandHandled.current = true;
        handle(initialIntent.command);
      }
      return window.alder?.onCommand(handle);
    }, [project]);
  const doExport = async (format: string) => {
    if (!project || exportController.current) return;
    const controller = new AbortController();
    exportController.current = controller;
    setExportProgress({ stage: 'Preparing export', cancellable: true });
    setBusy(`Building ${format.toUpperCase()}…`);
    setExportResult(null);
    try {
      await refreshCitationsBeforeSave();
      await flush();
      const saved = await api<Project>(`/api/projects/${project.id}`);
      const result = await prepareExport(project.id, {
        format,
        expectedRevision: saved.revision,
        options: {
          includeGlossary: Boolean(saved.settings.includeGlossary),
          includeReviewComments:
            saved.settings.includeReviewComments !== false,
          reviewView: ["html", "epub", "docx"].includes(format)
            ? saved.settings.exportReviewView || "markup"
            : saved.settings.exportReviewView === "original"
              ? "original"
              : "final",
        },
      }, controller.signal, value => setExportProgress(current => current?.stage === value.stage && current.cancellable === value.cancellable ? current : value));
      setExportResult(result);
      setHint(`${format.toUpperCase()} export ready: ${project.name}`);
    } catch (error) {
      if ((error as Error).name !== 'AbortError') throw error;
      setHint('Export cancelled');
    } finally {
      exportController.current = null;
      setExportProgress(null);
      setBusy("");
    }
  };
  const chooseImage = (book = writingFocus) => {
    const target = (book ? bookEditor : editor).current;
    if (!target) return;
    imageDestination.current = { book, identity: target.getIdentity() };
    imageFile.current?.click();
  };
  const collectStoryImage = async (file:File) => {
    if(!project)throw new Error('Open a document before collecting an image.');
    const projectId=project.id,asset=await upload(`/api/projects/${projectId}/assets?register=false`,file);
    change(draft=>{if(draft.id!==projectId)throw new Error('The active document changed while the image was loading.');draft.assets.push(asset);});
    await flush();return asset;
  };
  const onImage = async (file: File) => {
    if (!project) return;
    const destination = imageDestination.current;
    imageDestination.current = null;
    const destinationEditor = () =>
      destination
        ? (destination.book ? bookEditor : editor).current
        : targetEditor();
    const target = destinationEditor();
    if (!target) return;
    const identity = destination?.identity || target.getIdentity(),
      projectId = project.id;
    if (target.getIdentity() !== identity)
      throw new Error(
        "The intended editor changed. Insert the image again in the intended document.",
      );
    // Collect bytes without advancing the stored project revision. Register
    // metadata through the current editing session so typing during the upload
    // cannot be discarded by loading a stale project snapshot.
    const asset = await upload(
      `/api/projects/${projectId}/assets?register=false`,
      file,
    );
    if (destinationEditor()?.getIdentity() !== identity)
      throw new Error(
        "The active editor changed while the image was loading. Insert it again in the intended document.",
      );
    change((draft) => {
      if (draft.id !== projectId)
        throw new Error(
          "The active document changed while the image was loading.",
        );
      draft.assets.push(asset);
    });
    await flush();
    if (destinationEditor()?.getIdentity() !== identity)
      throw new Error(
        "The image was collected. Return to the original document to insert it.",
      );
    target.image(
      `/api/projects/${project.id}/assets/${asset.id}`,
      asset.id,
      file.name.replace(/\.[^.]+$/, ""),
    );
  };
  const resize = (e: React.MouseEvent, kind: "browser" | "detail") => {
    e.preventDefault();
    const startX = e.clientX,
      startY = e.clientY,
      scale = Number(uiScale),
      el = root.current!,
      rect = el.getBoundingClientRect();
    const initial =
      kind === "browser"
        ? parseFloat(getComputedStyle(el).getPropertyValue("--browser-width"))
        : parseFloat(getComputedStyle(el).getPropertyValue("--detail-height"));
    const move = (e: MouseEvent) => {
      const val =
        kind === "browser"
          ? Math.min(
              Math.min(800, (rect.width * 0.6) / scale),
              Math.max(240, initial + (e.clientX - startX) / scale),
            )
          : Math.min(
              Math.min(700, (rect.height * 0.65) / scale),
              Math.max(180, initial + (startY - e.clientY) / scale),
            );
      el.style.setProperty(
        kind === "browser" ? "--browser-width" : "--detail-height",
        `${val}px`,
      );
    };
    const done = () => {
      const value = parseFloat(
        el.style.getPropertyValue(
          kind === "browser" ? "--browser-width" : "--detail-height",
        ),
      );
      if (Number.isFinite(value)) {
        localStorage.setItem(
          kind === "browser" ? "alder.browserWidth" : "alder.bookSandboxHeight",
          String(value),
        );
        if (kind === "browser") setBrowserWidth(value);
        else setDetailHeight(value);
      }
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", done);
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", done);
  };
  const openingStatus = openingProgress && (
    <div className="open-progress document-opening-progress" role="status">
      <span>
        {openingProgress.stage} {openingProgress.name}
        {openingProgress.total > 1 ? ` (${formatInteger(openingProgress.index)} of ${formatInteger(openingProgress.total)})` : ''}
        …
      </span>
      <progress aria-label="Opening document" />
      <button disabled={!openingProgress.cancellable} onClick={cancelOpening}>
        Cancel
      </button>
    </div>
  );
  const settingsWindow = settingsOpen && (
    <SettingsWindow
      category={settingsCategory}
      onCategory={setSettingsCategory}
      project={project}
      onChange={change}
      uiScale={uiScale}
      onScale={setUiScale}
      onClose={closeSettings}
      saveState={saveState}
      saveError={error}
      onManage={(name) => {
        closeSettings();
        openPanel(name);
      }}
      onRunningMatter={() => {
        closeSettings();
        openRunningMatter();
      }}
    />
  );
  if (!project)
    return (
      <>
        <StartScreen
          onOpen={load}
          onCreate={(p, fromTemplate) => load(p, !fromTemplate)}
          onOpenFiles={openFiles}
        />
        {settingsWindow}
        {openingStatus}
        {!window.alder && (
          <div className="start-settings-menu">
            <button
              aria-haspopup="menu"
              onClick={() => setMenu(menu === "Edit" ? null : "Edit")}
            >
              Edit
            </button>
            {menu === "Edit" && (
              <div className="menu-popup" role="menu">
                <MenuItems
                  items={[{ label: "Settings…", action: () => openSettings() }]}
                  onClose={() => setMenu(null)}
                />
              </div>
            )}
          </div>
        )}
        {newOpen && (
          <NewDocument
            onCreate={async (p, fromTemplate) => {
              await load(p, !fromTemplate);
              setNewOpen(false);
            }}
            onClose={() => setNewOpen(false)}
          />
        )}{" "}
        {dropping && (
          <div className="file-drop-overlay">Drop files to open in Alder</div>
        )}
        {busy && (
          <div className="open-progress" role="status">
            {busy}
          </div>
        )}
        {error && (
          <div className="open-progress" role="alert">
            {error}
            <button onClick={() => setError("")}>Dismiss</button>
          </div>
        )}
      </>
    );
  const voiceManager = (
    <div className="voice-dictionary-panel">
      <VoiceManager
        onPlaybackChange={setVoiceTestPlaying}
        projectId={project.id}
        voices={voices}
        onAdd={() => voiceFile.current?.click()}
        onChange={(next, removedId) => {
          setVoices(next);
          if (removedId)
            change((p) => {
              const fallback = next[0]?.id || "default";
              for (const row of [
                ...p.tracks,
                ...p.clips,
                ...(p.book?.chapters || []),
              ])
                if (
                  row.voiceId === removedId ||
                  (!row.voiceId && removedId === "default")
                )
                  row.voiceId = fallback;
            });
        }}
      />
      <PronunciationManager
        project={project}
        voices={voices}
        change={change}
        flush={flush}
        onPlaybackChange={setVoiceTestPlaying}
      />
    </div>
  );
  const libraryManager = (
    <>
      {browserCategory === "Projects" && (
        <>
          <div className="manager-actions">
            <button
              className="accent"
              onClick={() => {
                setPanel(null);
                newProject();
              }}
            >
              New project
            </button>
            <button
              onClick={() => {
                if (window.alder)
                  void run(async () => {
                    const path = await window.alder!.openPath();
                    if (path) {
                      await flush();
                      load(
                        await api("/api/projects/open", "POST", {
                          path,
                        }),
                      );
                      setPanel(null);
                    }
                  });
                else
                  setForm({
                    title: "Open Alder archive",
                    fields: [
                      {
                        name: "path",
                        label: "Full path to .alder project",
                        required: true,
                      },
                    ],
                    submit: "Open",
                    action: async (v) => {
                      await flush();
                      load(await api("/api/projects/open", "POST", v));
                      setPanel(null);
                    },
                  });
              }}
            >
              Open .alder file…
            </button>
          </div>
          {projectList.map((p) => (
            <button
              data-context-actions="self"
              data-context-label="Open"
              className="project-list-item"
              key={p.id}
              onClick={() =>
                void run(async () => {
                  await flush();
                  load(await api(`/api/projects/${p.id}`));
                  setPanel(null);
                })
              }
            >
              <FolderOpen size={18} />
              <strong>{p.name}</strong>
              <span>{new Date(p.updatedAt).toLocaleDateString()}</span>
              {p.id === project.id && <Check size={15} />}
            </button>
          ))}
        </>
      )}
      {browserCategory === "Styles" && (
        <StylesManager
          project={project}
          onCapture={() => targetEditor()?.getFormatting() || null}
          onChange={change}
          onError={setError}
          onApply={(id, kind) => {
            targetEditor()?.style(id, kind);
            setPanel(null);
          }}
        />
      )}
      {browserCategory === "Project Assets" && (
        <>
          {project.assets.length ? (
            project.assets.map((a) => (
              <div className="dictionary-row" key={a.id}>
                <FileText size={15} />
                <strong>{a.name}</strong>
                <span>{a.mime}</span>
              </div>
            ))
          ) : (
            <p>No Project Assets</p>
          )}
          <button onClick={() => chooseImage()}>Insert image…</button>
        </>
      )}
      {browserCategory === "Templates" && (
        <DocumentTemplates
          project={project}
          flush={flush}
          onNew={() => {
            setPanel(null);
            newProject();
          }}
        />
      )}
    </>
  );
  const pasteClipboard = () =>
    void run(async () => {
      const text = window.alder?.readClipboard
        ? await window.alder.readClipboard()
        : await navigator.clipboard.readText();
      if (!text.trim()) throw new Error("The clipboard contains no text.");
      setView("Write");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      bookEditor.current?.insert(text);
    });
  const textEditorFor = async (id: string) => {
    await activate(id);
    setWritingFocus(true);
    setView("Write");
    setWritePreview(false);
    for (let attempt = 0; attempt < 30; attempt++) {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      if (bookEditor.current?.getIdentity().startsWith(id + ":"))
        return bookEditor.current;
    }
    throw new Error("The selected document is no longer active. Search again.");
  };
  const replaceOpenText = async (
    matches: TextMatch[],
    replacement: string,
    expected: string,
    id: string,
  ) => {
    const editor = await textEditorFor(id);
    editor.replaceMatches(matches, replacement, expected);
    await flush();
  };
  const replaceAllOpenText = async (
    groups: BookSearchGroup[],
    replacement: string,
  ) => {
    const snapshots = openDocumentSnapshots();
    for (const group of groups)
      if (
        snapshots
          .find((p) => p.id === group.id)
          ?.book?.chapters.map((c) => c.text)
          .join("\n") !== group.text
      )
        throw new Error(
          "An open document changed. Search again before replacing.",
        );
    let applied = 0;
    try {
      for (const group of groups) {
        await replaceOpenText(group.matches, replacement, group.text, group.id);
        applied++;
      }
    } catch (error) {
      throw new Error(
        `Replaced matches in ${applied} document(s); remaining files were not completed. Each changed document can be undone separately. ${(error as Error).message}`,
      );
    }
    setHint(
      `Replaced matches in ${applied} TXT document(s). Undo restores each document separately.`,
    );
  };
  const saveAllTextDocuments = () =>
    void run(async () => {
      await flush();
      let savedCount = 0;
      for (const document of openDocumentSnapshots().filter(
        (p) => p.settings.documentKind === "txt",
      )) {
        const format = document.settings.preferredFormat || "txt";
        let saved: string | boolean | null;
        if (window.alder?.saveDocument)
          saved = await window.alder.saveDocument(
            document.id,
            format,
            document.name,
            "save",
          );
        else {
          const result = await api(
            `/api/projects/${document.id}/export`,
            "POST",
            { format },
          );
          saved = await download(
            result.downloadUrl,
            `${document.name}.${format}`,
          );
        }
        if (!saved) {
          setHint(
            `Saved ${savedCount} TXT document(s); Save All was cancelled.`,
          );
          return;
        }
        retain(document.id);
        if (typeof saved === "string")
          await rememberDocumentFile(document.id, saved);
        window.dispatchEvent(
          new CustomEvent("alder-document-written", {
            detail: {
              projectId: document.id,
              text: document.book?.chapters[0]?.text || "",
            },
          }),
        );
        savedCount++;
      }
      setHint(`Saved ${savedCount} TXT document(s).`);
    });
  const isBook = !["txt", "docx"].includes(project.settings.documentKind);
  const inChapter = writingFocus && view === "Write" && !writePreview;
  const commandTitles: Record<string, string> = {
    "Notes…": "Footnotes and endnotes…",
    "Sources…": "Citations and bibliography…",
  };
  const documentCommands = (...labels: string[]): MenuEntry[] => labels.map(label => ({
    commandId: authoringCommand(label).id,
    keywords: authoringCommand(label).keywords,
    label: commandTitles[label] ?? label,
      checked: targetEditor()?.menuCommandChecked(authoringCommand(label).id),
      checkType: "checkbox",
    disabled: !(writingFocus ? inChapter : detailOpen && detail === "Clip") || !targetEditor()?.canRunMenuCommand(authoringCommand(label).id),
    action: () => {
      const visible = writingFocus ? inChapter : detailOpen && detail === "Clip";
      if (!visible || !targetEditor()?.runMenuCommand(authoringCommand(label).id))
        setHint("Place the cursor in formatted text where you want to use this command.");
    },
  }));
  const menuItems: Record<string, MenuEntry[]> = {
    File: [
      { label: "New project…", action: newProject },
      { label: "Open Document…", action: () => openFile.current?.click() },
      { label: "Open project…", action: () => openPanel("projects") },
      {
        label: ["txt", "docx"].includes(project.settings.documentKind)
          ? "Save document…"
          : "Save project…",
        action: () => void run(() => saveProject()),
      },
      {
        label: "Save As…",
        action: () => void run(() => saveProject("saveAs")),
      },
      {
        label: "Save a Copy…",
        action: () => void run(() => saveProject("copy")),
      },
      { label: "Close document", action: () => void close(project.id) },
      { label: "Reopen closed tab", action: () => void run(reopenClosed) },
      { label: "Save all TXT documents", action: saveAllTextDocuments },
      {
        label: "Saved versions…",
        action: () =>
          void run(async () => {
            await flush();
            setVersionsOpen(true);
          }),
      },
      { label: "Import document…", action: () => openPanel("import") },
      { label: "Export…", action: () => openPanel("export") },
      ...(inChapter ? documentCommands("Mail merge…") : []),
      { label: "Print…", action: printDocument },
    ],
    Edit: [
      { label: "Find command…", action: () => setCommandSearch(true) },
      { label: "Paste From Clipboard", action: pasteClipboard },
      {
        label: "Undo document change",
        action: () => void run(() => history("undo")),
      },
      {
        label: "Redo document change",
        action: () => void run(() => history("redo")),
      },
      { label: "Find and replace…", action: findReplace },
      {
        label: "Search open TXT documents…",
        action: () => setOpenTextFind(true),
      },
      {
        label: "Update fields",
        action: () =>
          window.dispatchEvent(new Event("alder-update-references")),
      },
      {
        label: "Format",
        submenu: [
          { label: "Styles…", action: () => openPanel("styles") },
          ...documentCommands("Paragraph…", "Text colour…", "Copy formatting", "Paste formatting"),
          ...documentCommands("Bold", "Italic", "Underline", "Strikethrough", "Subscript", "Superscript",
            "Highlight", "Clear character formatting", "Reset paragraph formatting"),
        ],
      },
      { label: "Project dictionary…", action: () => openPanel("dictionary") },
      { label: "Settings…", action: () => openSettings() },
    ],
    Insert: [
      ...documentCommands("Insert table…", "Insert image…", "Insert link…", "Insert text box…",
        "Insert shape…", "Insert symbol…", "Insert equation…", "Insert form field…", "Insert field…"),
      { label: "References", submenu: [
        ...documentCommands("Bookmarks…", "Insert cross-reference…", "Index entries…"),
        ...(inChapter ? documentCommands("Notes…", "Sources…", "Insert table of contents…") : []),
      ] },
    ],
    Layout: [
      ...(paged ? (inChapter ? documentCommands("Page setup…") : [{ label: "Page setup…", action: () => openSettings("Page Layout") }]) : []),
      ...(paged && inChapter ? [{label:"Page",submenu:["Margins…","Orientation…","Size…","Columns…"].map(label=>({...documentCommands("Page setup…")[0],label}))}] : []),
      ...documentCommands("Tabs…"),
      ...documentCommands("Paragraph…"),
      ...(paged ? documentCommands("Insert page break") : []),
      ...(paged && inChapter ? documentCommands("Insert column break", "Insert section break…",
        "Section properties…", "Headers and footers…") : []),
    ],
    Review: [
      ...documentCommands("Comments…", "Review changes…", "Check accessibility…"),
      ...(inChapter ? documentCommands("Compare documents…", "Combine reviewed copies…") : []),
    ],
    Create: [
      {
        label: "Sandbox draft",
        action: () =>
          createClip(
            track?.id || project.tracks[0]?.id || "",
            clip ? clip.slot + 1 : 0,
          ),
      },
      ...(isBook
        ? [
            {
              label: "Chapter",
              action: () => {
                setView("Write");
                window.dispatchEvent(new Event('alder-add-chapter'));
              },
            },
          ]
        : []),

      { label: "Word…", action: () => openPanel("ideas") },
      { label: "Definition card…", action: () => openPanel("definitions") },
    ],
    Read: [
      {
        label: "Pause / resume reading",
        action: () =>
          window.dispatchEvent(
            new CustomEvent("alder-reading-command", { detail: "toggle" }),
          ),
      },
      {
        label: "Read selection",
        action: () => void run(() => startSpeech(undefined, "selection")),
      },
      { label: "Voices and pronunciation…", action: () => openPanel("voices") },
      {
        label: "Narration queue",
        action: () => {
          setDetail("Narration");
          setDetailOpen(true);
        },
      },
    ],
    View: [
      { label: "Rulers", submenu: [
        {label: "Horizontal", checkType:"checkbox", checked: writingFocus ? ruler : sandboxRuler, action: writingFocus ? toggleRuler : toggleSandboxRuler},
        {label: "Vertical", checkType:"checkbox", checked: verticalRuler, action: toggleVerticalRuler, disabled: !paged || !inChapter},
      ] },
      {
        label: outlineOpen ? "Hide outline" : "Show outline",
        action: () => {
          setFindPanel(null);
          setPanel(null);
          setOutlineOpen((open) => !open);
        },
      },
      {
        label: browserOpen ? "Hide browser" : "Show browser",
        action: () => setBrowserOpen((v) => !v),
      },
      {
        label: detailOpen ? "Hide sandbox" : "Show sandbox",
        action: () => setDetailOpen((v) => !v),
      },
      {
        label: (writingFocus ? structure : sandboxStructure) ? "Hide structure" : "Show structure",
        action: writingFocus ? toggleStructure : toggleSandboxStructure,
      },
    ],
    Options: [
      { label: "Styles…", action: () => openPanel("styles") },
      { label: "Project Assets…", action: () => openPanel("assets") },
    ],
  };
  if (project.settings.documentKind === "txt") {
    const textCommand = (command: string) => () => {
      setView("Write");
      setWritingFocus(true);
      setWritePreview(false);
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          window.dispatchEvent(
            new CustomEvent("alder-txt-command", {
              detail: { projectId: project.id, command },
            }),
          ),
        ),
      );
    };
    menuItems.Text = [
      { label: "Commands and shortcuts…", action: textCommand("commands") },
      {
        label: "File tools",
        action: () => setShowTextFiles((value) => !value),
      },
      {
        label: "Folder workspace",
        action: () => setShowTextFolder((value) => !value),
      },
      { label: "Go to line and column…", action: textCommand("goto") },
      { label: "Complete word", action: textCommand("complete") },
      {
        label: "Complete filesystem path",
        action: textCommand("complete-path"),
      },
      { label: "Word wrap", action: textCommand("wrap") },
      { label: "Line numbers", action: textCommand("numbers") },
      { label: "Visible whitespace", action: textCommand("whitespace") },
      { label: "Toggle line bookmark", action: textCommand("bookmark") },
      { label: "Next line bookmark", action: textCommand("bookmark-next") },
      {
        label: "Previous line bookmark",
        action: textCommand("bookmark-previous"),
      },
      { label: "Duplicate line", action: textCommand("duplicate") },
      { label: "Select next occurrence", action: textCommand("select-next") },
      {
        label: "Select all occurrences",
        action: textCommand("select-all-occurrences"),
      },
      { label: "Read-only mode", action: textCommand("readonly") },
    ];
  }
  return (
    <div
      className="alder-app theme-neutral"
      onMouseOver={(e) => {
        if (helpOpen) {
          const text = helpFor(e.target);
          if (text) setHelpText(text);
        }
      }}
      onFocusCapture={(e) => {
        if (helpOpen) {
          const text = helpFor(e.target);
          if (text) setHelpText(text);
        }
      }}
      ref={root}
      style={
        {
          "--browser-width": `${browserWidth}px`,
          "--detail-height": `${detailHeight}px`,
        } as React.CSSProperties
      }
    >
      {settingsWindow}
      {openingStatus}
      {versionsOpen && (
        <DocumentVersions
          projectId={project.id}
          onRecover={load}
          onClose={() => setVersionsOpen(false)}
        />
      )}
      {commandSearch && <CommandSearch menus={menuItems} onClose={() => setCommandSearch(false)} />}
      {window.alder ? (
        <NativeMenu items={menuItems} onError={setError} />
      ) : (
        <div
          className="menubar"
          onMouseLeave={() => setMenu(null)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setMenu(null);
          }}
        >
          {Object.entries(menuItems).map(([name, items]) => (
            <div
              className="menu-wrap"
              key={name}
              onMouseEnter={() => {
                if (menu) setMenu(name);
              }}
            >
              <button
                aria-haspopup="menu"
                aria-expanded={menu === name}
                className={menu === name ? "open" : ""}
                onClick={() => setMenu(menu === name ? null : name)}
              >
                {name}
              </button>
              {menu === name && (
                <div className="menu-popup" role="menu">
                  <MenuItems items={items} onClose={() => setMenu(null)} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <DocumentTabs
        documents={documents.map((d) => ({
          ...d,
          modified: textFileStatuses[d.id]?.dirty,
          path: textFileStatuses[d.id]?.path,
        }))}
        activeId={project.id}
        onSelect={activate}
        onClose={close}
      />
      <TextFileTools
        key={project.id}
        project={project}
        visible={showTextFiles}
        flush={flush}
        onOpen={(p) => load(p)}
        onSaveAs={() => void run(() => saveProject("saveAs"))}
      />
      {project.settings.documentKind === "txt" && showTextFolder && (
        <TextFolderWorkspace
          onOpen={async (p, range) => {
            await load(p);
            if (range) {
              const editor = await textEditorFor(p.id);
              if (
                editor.getText().slice(range.start, range.end) ===
                range.originalText
              )
                editor.selectRange(range.start, range.end);
              else
                setHint(
                  "Opened the existing workspace. Its text differs from the disk search result.",
                );
            }
          }}
          findSource={findSource}
        />
      )}
      {project.settings.documentKind === "txt" &&
        project.book?.chapters.some((c) => !isPlainDocument(c.document)) && (
          <div className="txt-file-tools">
            <span>
              This TXT workspace contains rich content. The original retains its
              formatting, objects and notes.
            </span>
            <button
              onClick={() =>
                void run(async () => {
                  await flush();
                  const copy = await api<Project>(
                    `/api/projects/${project.id}/plain-copy`,
                    "POST",
                  );
                  await load(copy);
                  setHint(
                    "Created a plain copy of the main text. The original rich workspace is retained.",
                  );
                })
              }
            >
              Create plain copy of main text
            </button>
          </div>
        )}
      {openTextFind && (
        <OpenTextFindDialog
          documents={openDocumentSnapshots()}
          activeId={project.id}
          onSelect={(match, id) => {
            void run(async () => {
              (await textEditorFor(id)).selectRange(match.start, match.end);
            });
          }}
          onReplace={replaceOpenText}
          onReplaceAll={replaceAllOpenText}
          onError={setError}
          onClose={() => setOpenTextFind(false)}
        />
      )}
      <div className="workspaces">
        <div className="workspace-topline">
          <div className="project-label">
            <span className="project-dot" />
            <strong>{project.name}</strong>
            <button
              data-help-label="Rename project"
              aria-label="Rename project"
              onClick={() =>
                setForm({
                  title: "Rename project",
                  fields: [
                    {
                      name: "name",
                      label: "Project name",
                      value: project.name,
                      required: true,
                    },
                  ],
                  submit: "Rename",
                  action: (v) =>
                    change((p) => {
                      p.name = v.name;
                    }),
                })
              }
            >
              <ChevronDown size={12} />
            </button>
          </div>
          <div className="project-actions">
            <button
              data-help-label="Undo document change"
              aria-label="Undo document change"
              onClick={() => void run(() => history("undo"))}
            >
              <Undo2 size={13} />
            </button>
            <button
              data-help-label="Redo document change"
              aria-label="Redo document change"
              onClick={() => void run(() => history("redo"))}
            >
              <Redo2 size={13} />
            </button>
            <button
              data-help-label={
                ["txt", "docx"].includes(project.settings.documentKind)
                  ? "Save document"
                  : "Save project"
              }
              aria-label={
                ["txt", "docx"].includes(project.settings.documentKind)
                  ? "Save document"
                  : "Save project"
              }
              onClick={() => void run(saveProject)}
            >
              <Save size={13} />
            </button>
          </div>
          <div className="view-tabs" role="tablist">
            {[
              { name: "Write", icon: WriteGlyph },
              { name: "Pages", icon: ArrangementGlyph },
            ].filter(({ name }) => paged || name === "Write").map(({ name, icon: Icon }) => (
              <button
                role="tab"
                aria-label={name}
                aria-selected={view === name}
                key={name}
                className={view === name ? "active" : ""}
                onClick={() => {
                  setWritePreview(false);
                  setView(name);
                }}
              >
                <Icon size={16} />
              </button>
            ))}
          </div>
        </div>
        <div className="upper-workspace">
          {!browserOpen && (
            <button
              className="browser-edge-toggle"
              aria-label="Toggle Left Panel"
              aria-expanded={browserOpen}
              data-help="Show or hide the library panel. Drag its right edge to resize it; your chosen width is remembered."
              onClick={() => setBrowserOpen((v) => !v)}
            >
              {browserOpen ? (
                <ChevronLeft size={12} />
              ) : (
                <ChevronRight size={12} />
              )}
            </button>
          )}
          {browserOpen && (
            <>
              <Browser
                project={project}
                category={browserCategory}
                onCategory={setBrowserCategory}
                voiceManager={voiceManager}
                libraryManager={libraryManager}
                onHide={() => setBrowserOpen(false)}
                ideas={ideas}
                onInsert={insertIdea}
                onSelectClip={selectClip}
                onAddDevice={addDevice}
                onPanel={openPanel}
                onHint={setHint}
              />
              <div
                className="vertical-resizer"
                role="separator"
                aria-label="Resize Left Panel"
                aria-orientation="vertical"
                aria-valuemin={240}
                aria-valuemax={800}
                aria-valuenow={Math.round(browserWidth)}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
                    e.preventDefault();
                    setBrowserWidth((v) =>
                      Math.max(
                        240,
                        Math.min(800, v + (e.key === "ArrowRight" ? 20 : -20)),
                      ),
                    );
                  }
                }}
                onMouseDown={(e) => resize(e, "browser")}
              />
            </>
          )}
          <BookWorkspace
            onFind={findReplace}
            showStructure={structure}
            onToggleStructure={toggleStructure}
            externalPlayback={playing || voiceTestPlaying || sandboxPlaying}
            onPlaybackChange={setDocumentPlaying}
            key={project.id}
            project={project}
            change={change}
            flush={flush}
            view={view}
            chapterId={chapterId}
            onChapter={(id) => {
              setChapterId(id);
              setWritingFocus(true);
              proofreading.recheck();
            }}
            editorRef={bookEditor}
            onSelection={(w, selection) => {
              if (!writingFocusRef.current) return;
              setWord(w);
              setSelection(selection);
              setCandidate("");
            }}
            onFocus={() => setWritingFocus(true)}
            onComplete={() =>
              api<{ suggestions: string[] }>(
                `/api/complete?prefix=${encodeURIComponent(word)}&projectId=${project.id}`,
              )
                .then((r) => setCompletion(r.suggestions))
                .catch((e) => setError(e.message))
            }
            onImage={() => chooseImage(true)}
            onCollectImage={collectStoryImage}
            onLink={() => openLink(true)}
            onRead={(c) =>
              void run(() => startSpeech(undefined, "selection", c.text))
            }
            annotations={writingFocus ? analysis?.annotations : undefined}
            annotationText={analysis?.sourceText}
            previewMode={view === "Write" && writePreview ? writePreview : undefined}
            onPreview={(open) => {
              if (!open) {
                setWritePreview(false);
                return;
              }
              void run(async () => {
                await flush();
                setPreviewRevision((n) => n + 1);
                setWritePreview(paged ? "print" : "reading");
              });
            }}
            previewKey={previewRevision}
            previewUrl={mediaUrl(
              `/api/projects/${project.id}/preview?r=${previewRevision}`,
            )}
          />
          {outlineOpen && (
            <DocumentOutline
              chapters={project.book?.chapters || []}
              onBookmark={(chapter, bookmark) =>
                withOutlineEditor(chapter, (editor) =>
                  editor.navigateBookmark(bookmark),
                )
              }
              onComment={(chapter, comment) =>
                withOutlineEditor(chapter, (editor) =>
                  editor.openComment(comment),
                )
              }
              onSelect={(chapter, heading) =>
                withOutlineEditor(chapter, (editor) =>
                  editor.navigateHeading(heading),
                )
              }
              onMove={(chapter, source, target, after) =>
                withOutlineEditor(chapter, (editor) =>
                  editor.moveHeading(source, target, after),
                )
              }
              onClose={() => {
                setOutlineOpen(false);
                bookEditor.current?.focus();
              }}
            />
          )}
          {findPanel &&
            activeContent &&
            findPanel.projectId === project.id &&
            (findPanel.book ||
              findPanel.identity === `${project.id}:${activeContent.id}`) && (
              <FindPanel
                key={findPanel.identity}
                text={findPanel.book ? chapter?.text || "" : activeContent.text}
                initial={findPanel.initial}
                selection={findPanel.selection}
                sourceId={findPanel.book ? chapter?.id || "" : activeContent.id}
                sources={
                  findPanel.book
                    ? project.book?.chapters.map((chapter) => ({
                        id: chapter.id,
                        title: chapter.title || "Untitled chapter",
                        text: chapter.text,
                      }))
                    : undefined
                }
                onSelect={(match, sourceId) =>
                  findPanel.book
                    ? withOutlineEditor(sourceId, (editor) =>
                        editor.selectRange(match.start, match.end),
                      )
                    : targetEditor()?.selectRange(match.start, match.end)
                }
                onReplace={(matches, replacement, expected, sourceId) => {
                  if (findPanel.book && chapter?.id !== sourceId)
                    withOutlineEditor(sourceId, (editor) => {
                      try {
                        editor.replaceMatches(matches, replacement, expected);
                      } catch (error) {
                        setError((error as Error).message);
                      }
                    });
                  else
                    (findPanel.book
                      ? bookEditor.current
                      : targetEditor()
                    )?.replaceMatches(matches, replacement, expected);
                }}
                onReplaceBook={
                  findPanel.book
                    ? async (groups, replacement) => {
                        const expectedProject = project.id;
                        await flush();
                        change((draft) => {
                          if (draft.id !== expectedProject)
                            throw new Error(
                              "The active document changed. Search again before replacing.",
                            );
                          replaceBookMatches(draft, groups, replacement);
                        });
                        await flush();
                        setHint(
                          `Replaced ${formatInteger(groups.reduce((total, group) => total + group.matches.length, 0))} matches across ${formatInteger(groups.length)} chapters. Undo document change restores them together.`,
                        );
                      }
                    : undefined
                }
                onClose={() => {
                  setFindPanel(null);
                  (findPanel.book
                    ? bookEditor.current
                    : targetEditor()
                  )?.focus();
                }}
                onError={setError}
              />
            )}
        </div>
      </div>
      <div
        className="horizontal-resizer"
        onMouseDown={(e) => resize(e, "detail")}
      />
      <div
        className={
          "bottom-workspace" +
          (detailOpen ? " has-sandbox" : "") +
          (!detailOpen && !helpOpen ? " is-empty" : "")
        }
      >
        {detailOpen && (
          <section className="detail-pane pane">
            <div className="detail-heading">
              <div className="clip-name" style={{ borderLeftColor: "#888888" }}>
                {clip ? (
                  <input
                    aria-label="Sandbox draft title"
                    value={clip.title}
                    onChange={(e) =>
                      change((p) => {
                        p.clips.find((c) => c.id === clip.id)!.title =
                          e.target.value;
                      })
                    }
                  />
                ) : (
                  <span>No sandbox draft selected</span>
                )}
              </div>
              <div className="detail-tabs" role="tablist">
                {["Clip", "Devices", "Narration"].map((t) => (
                  <button
                    role="tab"
                    aria-selected={detail === t}
                    className={detail === t ? "active" : ""}
                    key={t}
                    onClick={() => setDetail(t)}
                  >
                    {t === "Clip" ? (
                      <FileText size={12} />
                    ) : t === "Devices" ? (
                      <SlidersHorizontal size={12} />
                    ) : (
                      <AudioLines size={12} />
                    )}{" "}
                    {t === "Clip"
                      ? "Sandbox"
                      : t === "Devices"
                        ? "Language Tools"
                        : t}
                  </button>
                ))}
              </div>
              <span className="detail-spacer" />
              <div className="sandbox-draft-actions">
                <button
                  aria-label="New sandbox draft"
                  onClick={() =>
                    createClip(clip?.trackId || project.tracks[0]?.id || "", 0)
                  }
                >
                  <Plus size={13} /> New
                </button>
                <button
                  aria-label="Save sandbox draft"
                  disabled={!clip}
                  onClick={() =>
                    void run(async () => {
                      await flush();
                      setHint("Draft saved");
                    })
                  }
                >
                  <Save size={13} /> Save
                </button>
                <button
                  aria-label="Delete sandbox draft"
                  disabled={!clip}
                  onClick={deleteDraft}
                >
                  <Trash2 size={13} /> Delete
                </button>
              </div>
              {clip && (
                <>
                  <select
                    aria-label="Draft version"
                    value={clip.activeVariantId || ""}
                    onChange={(e) =>
                      change((p) => {
                        p.clips.find((c) => c.id === clip.id)!.activeVariantId =
                          e.target.value || null;
                      })
                    }
                  >
                    <option value="">Original</option>
                    {clip.variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                  <button
                    data-help-label="Create draft version"
                    aria-label="Create draft version"
                    onClick={variant}
                  >
                    <GitBranch size={13} />
                  </button>
                  <button
                    data-help-label="Duplicate draft"
                    aria-label="Duplicate draft"
                    onClick={duplicate}
                  >
                    <Copy size={13} />
                  </button>
                  <button
                    data-help-label="Split draft"
                    aria-label="Split draft"
                    onClick={splitClip}
                  >
                    <Scissors size={13} />
                  </button>
                  <button
                    data-help-label="Combine with next draft"
                    aria-label="Combine drafts"
                    onClick={mergeClip}
                  >
                    <Combine size={13} />
                  </button>
                  <button
                    className="add-collation"
                    onClick={() => collate(clip.id)}
                  >
                    Insert into chapter <ArrowRight size={12} />
                  </button>
                </>
              )}
            </div>
            {detail === "Clip" ? (
              clip && content ? (
                <div className="clip-detail">
                  <aside className="clip-properties">
                    <div className="property-caption">DRAFT</div>
                    <div className="property-grid">
                      <label>
                        Words<output>{formatInteger(draftCounts.words)}</output>
                      </label>
                      <label>
                        Sentences
                        <output>{formatInteger(draftCounts.sentences)}</output>
                      </label>
                    </div>
                    <label>
                      Collection
                      <select
                        value={clip.trackId}
                        onChange={(e) =>
                          change((p) => {
                            const c = p.clips.find((c) => c.id === clip.id)!;
                            c.trackId = e.target.value;
                            while (
                              p.clips.some(
                                (o) =>
                                  o.id !== c.id &&
                                  o.trackId === c.trackId &&
                                  o.slot === c.slot,
                              )
                            )
                              c.slot++;
                          })
                        }
                      >
                        {project.tracks.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Variation seed
                      <input
                        type="number"
                        value={seed}
                        onChange={(e) => setSeed(Number(e.target.value))}
                      />
                    </label>
                  </aside>
                  <Editor
                    defaultTabStopPt={project.settings.defaultTabStopPt}
                    language={clip.language || project.language}
                    key={project.id}
                    review={{
                      tracking: project.settings.trackChanges === true,
                      author:
                        project.settings.reviewAuthor ||
                        project.settings.author ||
                        "",
                    }}
                    onReviewPreferences={(value) =>
                      change((project) => {
                        project.settings.trackChanges = value.tracking;
                        project.settings.reviewAuthor = value.author;
                      })
                    }
                    ref={editor}
                    caseScope="document"
                    readingRange={sandboxRange}
                    onToggleSpeech={() =>
                      window.dispatchEvent(
                        new CustomEvent("alder-reading-command", {
                          detail: "sandbox-toggle",
                        }),
                      )
                    }
                    toolbarContent={
                      <DocumentReader
                        sandbox
                        project={project}
                        chapter={{
                          id: `${clip.id}:${clip.activeVariantId || "original"}`,
                          title: clip.title,
                          text: content.text,
                          voiceId: clip.voiceId || track?.voiceId || null,
                        }}
                        editorRef={editor}
                        flush={flush}
                        change={change}
                        onChapter={() => {}}
                        onPlaybackChange={setSandboxPlaying}
                        onHighlight={setSandboxRange}
                        onVoiceChange={(id) =>
                          change((project) => {
                            const draft = project.clips.find(
                              (item) => item.id === clip.id,
                            );
                            if (draft) draft.voiceId = id;
                          })
                        }
                      />
                    }
                    suppressChecks={
                      playing ||
                      voiceTestPlaying ||
                      documentPlaying ||
                      sandboxPlaying
                    }
                    onFocus={() => setWritingFocus(false)}
                    document={content.document}
                    identity={`${project.id}:${clip.id}:${clip.activeVariantId || "original"}`}
                    projectId={project.id}
                    assets={project.assets}
                    onChange={updateContent}
                    onSelection={(w, s, range) => {
                      setSandboxSelection((previous) => {
                        if (!range || range.from === range.to) return null;
                        if (
                          previous?.identity === sandboxIdentity &&
                          previous.text === s
                        )
                          return previous;
                        return { identity: sandboxIdentity, text: s };
                      });
                      // An inactive editor may refresh its decorations or
                      // reconcile a saved caret. It does not own global status.
                      if (writingFocusRef.current) return;
                      setWord(w);
                      setSelection(s);
                      setCandidate("");
                    }}
                    annotations={
                      !writingFocus ? analysis?.annotations : undefined
                    }
                    annotationText={analysis?.sourceText}
                    showStructure={sandboxStructure}
                    onToggleStructure={toggleSandboxStructure}
                    onImage={() => chooseImage(false)}
                    onCollectImage={collectStoryImage}
                    onComplete={() => {
                      api<{ suggestions: string[] }>(
                        `/api/complete?prefix=${encodeURIComponent(word)}&projectId=${project.id}`,
                      )
                        .then((r) => setCompletion(r.suggestions))
                        .catch((e) => setError(e.message));
                    }}
                    onLink={() => openLink(false)}
                    styles={project.styles}
                    fontFamily={project.settings.fontFamily}
                  />
                  <ResizeHandle
                    label="Resize Sandbox Word Panel"
                    orientation="vertical"
                    value={workbenchWidth}
                    min={160}
                    max={600}
                    reverse
                    onChange={(width) => {
                      setWorkbenchWidth(width);
                      localStorage.setItem(
                        "alder.workbenchWidth",
                        String(width),
                      );
                    }}
                  />
                  <aside
                    className="word-workbench"
                    data-help="Select a word in Write or Sandbox to explore its meaning, forms, and alternatives. Choose a suggestion to audition or replace the selected word; use the plus button to add a dictionary entry."
                    style={{ width: workbenchWidth }}
                  >
                    <div className="word-heading">
                      <BookOpen size={13} />
                      <input
                        aria-label="Explore word"
                        value={word}
                        onChange={(e) => setWord(e.target.value)}
                      />
                      <button
                        data-help-label="Add word to dictionary"
                        aria-label="Add word to dictionary"
                        onClick={() => {
                          if (word)
                            change((p) => {
                              if (!p.dictionary.some((d) => d.word === word))
                                p.dictionary.push({
                                  word,
                                  definition: lexicon?.definitions[0] || "",
                                  preferred: null,
                                });
                            });
                        }}
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                    <div className="word-tabs">
                      {["Alternatives", "Forms", "Definition", "Checks"].map(
                        (t) => (
                          <button
                            key={t}
                            className={lexTab === t ? "active" : ""}
                            onClick={() => setLexTab(t)}
                          >
                            {t === "Clip"
                              ? "Sandbox"
                              : t === "Devices"
                                ? "Language Tools"
                                : t}
                          </button>
                        ),
                      )}
                    </div>
                    <div className="word-results">
                      {lexTab === "Checks" ? (
                        <ProofreadingPanel
                          controller={proofreading}
                          project={project}
                          change={change}
                          editor={targetEditor}
                          flush={flush}
                          onChapter={(id) => {
                            setChapterId(id);
                            setWritingFocus(true);
                            setView("Write");
                          }}
                        />
                      ) : lexTab === "Definition" ? (
                        <>
                          {lexicon?.definitions.map((d, i) => (
                            <p className="definition" key={i}>
                              {i + 1}. {d}
                            </p>
                          ))}
                          <button
                            className="wide"
                            onClick={() => openPanel("definitions")}
                          >
                            Create definition card…
                          </button>
                          {!lexicon?.definitions.length && (
                            <p className="empty-small">No Local Definition</p>
                          )}
                        </>
                      ) : (
                        <>
                          <div className="word-result-label">
                            {lexTab === "Forms" ? "Word forms" : "Synonyms"}
                          </div>
                          <div className="word-chips">
                            {(lexTab === "Forms"
                              ? lexicon?.forms
                              : lexicon?.synonyms
                            )?.map((s, i) => (
                              <button
                                key={s + i}
                                className={candidate === s ? "chosen" : ""}
                                onClick={() => setCandidate(s)}
                              >
                                {s}
                              </button>
                            ))}
                          </div>
                          {lexTab === "Alternatives" &&
                            !!lexicon?.antonyms.length && (
                              <>
                                <div className="word-result-label">
                                  Antonyms
                                </div>
                                <div className="word-chips">
                                  {lexicon.antonyms.map((s) => (
                                    <button
                                      key={s}
                                      className={
                                        candidate === s ? "chosen" : ""
                                      }
                                      onClick={() => setCandidate(s)}
                                    >
                                      {s}
                                    </button>
                                  ))}
                                </div>
                              </>
                            )}
                          {lexTab === "Alternatives" &&
                            !!lexicon?.suggestions.length && (
                              <>
                                <div className="word-result-label">
                                  Spelling
                                </div>
                                <div className="word-chips">
                                  {lexicon.suggestions.map((s) => (
                                    <button
                                      key={s}
                                      onClick={() => setCandidate(s)}
                                    >
                                      {s}
                                    </button>
                                  ))}
                                </div>
                              </>
                            )}
                        </>
                      )}
                    </div>
                    {candidate && (
                      <div className="candidate-preview">
                        <div>
                          <span>{word}</span>
                          <ArrowRight size={12} />
                          <strong>{candidate}</strong>
                        </div>
                        <button
                          data-help-label="Audition in context"
                          aria-label="Audition in context"
                          onClick={() =>
                            void run(() =>
                              startSpeech(
                                undefined,
                                "selection",
                                (activeContent?.text || "").replace(
                                  word,
                                  candidate,
                                ),
                              ),
                            )
                          }
                        >
                          <Volume2 size={12} />
                        </button>
                        <button
                          className="accent"
                          onClick={() => {
                            targetEditor()?.replace(candidate);
                            setCandidate("");
                          }}
                        >
                          Replace
                        </button>
                      </div>
                    )}
                  </aside>
                </div>
              ) : (
                <div
                  className="detail-empty"
                  data-help="Create a Sandbox draft to experiment with wording independently of your document."
                >
                  <FileText size={28} />
                  <button
                    onClick={() => createClip(project.tracks[0]?.id || "", 0)}
                  >
                    New sandbox draft
                  </button>
                </div>
              )
            ) : detail === "Devices" ? (
              <div
                className="devices-rack"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const type = e.dataTransfer.getData(
                    "application/x-alder-device",
                  );
                  if (type) addDevice(type);
                }}
              >
                {(track || project.tracks[0])?.devices.map((device, index) => (
                  <article
                    className={
                      "device-card " + (!device.enabled ? "bypassed" : "")
                    }
                    key={device.id}
                    data-context-actions="header button, footer button"
                    data-help={
                      deviceCatalog.find((d) => d.id === device.type)
                        ?.description
                    }
                  >
                    <header>
                      <button
                        aria-label={`Toggle ${device.type}`}
                        className={device.enabled ? "device-on" : ""}
                        onClick={() =>
                          change((p) => {
                            const d = p.tracks
                              .find(
                                (t) => t.id === (track || project.tracks[0]).id,
                              )!
                              .devices.find((d) => d.id === device.id)!;
                            d.enabled = !d.enabled;
                          })
                        }
                      >
                        ●
                      </button>
                      <strong>
                        {deviceCatalog.find((d) => d.id === device.type)
                          ?.name || device.type}
                      </strong>
                      <button
                        data-help-label="Remove device"
                        aria-label="Remove device"
                        onClick={() =>
                          change((p) => {
                            const t = p.tracks.find(
                              (t) => t.id === (track || project.tracks[0]).id,
                            )!;
                            t.devices = t.devices.filter(
                              (d) => d.id !== device.id,
                            );
                          })
                        }
                      >
                        <X size={11} />
                      </button>
                    </header>

                    <label>
                      Scope
                      <output>{track?.name || project.tracks[0]?.name}</output>
                    </label>
                    <div className="device-state">
                      <span className={device.enabled ? "on" : ""} />
                      {device.enabled ? "Enabled" : "Bypassed"}
                    </div>
                    <footer>
                      <button
                        disabled={index === 0}
                        data-help-label="Move device left"
                        aria-label="Move device left"
                        onClick={() =>
                          change((p) => {
                            const d = p.tracks.find(
                              (t) => t.id === (track || project.tracks[0]).id,
                            )!.devices;
                            [d[index - 1], d[index]] = [d[index], d[index - 1]];
                          })
                        }
                      >
                        ←
                      </button>
                      <button
                        disabled={!clip || !device.enabled}
                        onClick={() => {
                          if (device.type === "tts")
                            void run(() => startSpeech(clip?.id));
                          else if (
                            [
                              "spelling",
                              "repetition",
                              "verbosity",
                              "sentence_length",
                              "terminology",
                            ].includes(device.type)
                          ) {
                            setDetail("Clip");
                            setLexTab("Checks");
                          } else
                            void run(async () => {
                              if (!content) return;
                              const r = await api("/api/transform", "POST", {
                                text: content.text,
                                type: device.type,
                                settings: device.settings,
                              });
                              setDevicePreview({
                                type: device.type,
                                text: r.text,
                                original: content.text,
                              });
                            });
                        }}
                      >
                        Preview
                      </button>
                    </footer>
                  </article>
                ))}
                <div
                  className="device-drop"
                  data-help="Drop language tools here, or choose a tool from the list to add it to this collection."
                >
                  <SlidersHorizontal size={24} />
                  <select
                    aria-label="Add language device"
                    value=""
                    onChange={(e) => addDevice(e.target.value)}
                  >
                    <option value="">Add a device…</option>
                    {deviceCatalog.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                {devicePreview && (
                  <div className="device-preview">
                    <strong>Transformation preview</strong>
                    <textarea readOnly value={devicePreview.text} />
                    <div>
                      <button onClick={() => setDevicePreview(null)}>
                        Discard
                      </button>
                      <button
                        className="accent"
                        onClick={() => {
                          if (clip) {
                            const id = uid();
                            change((p) => {
                              const c = p.clips.find((c) => c.id === clip.id)!;
                              c.variants.push({
                                id,
                                name:
                                  deviceCatalog.find(
                                    (d) => d.id === devicePreview.type,
                                  )?.name || "Device take",
                                text: devicePreview.text,
                                document: textDoc(devicePreview.text),
                                createdAt: new Date().toISOString(),
                              });
                              c.activeVariantId = id;
                            });
                            setDevicePreview(null);
                            setDetail("Clip");
                          }
                        }}
                      >
                        Keep as a take
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div
                className="narration-panel"
                data-help="Audio follows a saved text revision. Completed passages are retained for resuming."
              >
                <div className="narration-controls">
                  <strong>Narration</strong>
                  <span className="speed-control">
                    Speed{" "}
                    <PlaybackSpeed
                      value={speed}
                      onChange={setSpeed}
                      label="Narration speed"
                    />
                  </span>
                  <label>
                    Volume{" "}
                    <input
                      aria-label="Narration volume"
                      ref={narrationVolumeSlider}
                      data-help-label={`${Math.round(narrationVolume * 100)}%`}
                      type="range"
                      min="0"
                      max="4"
                      step="0.01"
                      value={narrationVolume}
                      onChange={(e) =>
                        setNarrationVolume(Number(e.target.value))
                      }
                    />
                  </label>
                  <label>
                    Audio format
                    <select
                      aria-label="Narration format"
                      value={audioFormat}
                      onChange={(e) => setAudioFormat(e.target.value)}
                    >
                      {["wav", "mp3", "flac"].map((f) => (
                        <option key={f} value={f}>
                          {f.toUpperCase()}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button onClick={() => openSettings("Speech")}>
                    <Settings2 size={13} />
                    Speech settings…
                  </button>

                  <button
                    className="accent"
                    onClick={() =>
                      void run(() => startSpeech(undefined, "collation"))
                    }
                  >
                    <Play size={13} />
                    Render book
                  </button>
                  <button onClick={() => openPanel("voices")}>
                    Manage voices
                  </button>
                  <p className="quiet">
                    {capabilities?.device ||
                      capabilities?.engine ||
                      "Chatterbox Turbo"}{" "}
                    ·{" "}
                    {capabilities?.available === false
                      ? "Resource unavailable"
                      : "Local synthesis"}
                  </p>
                </div>
                <div className="job-list">
                  {!jobs.length && (
                    <div className="empty-small">No Narration Yet</div>
                  )}
                  {jobs.map((job) => (
                    <div
                      className={
                        "job " + (activeJob?.id === job.id ? "selected" : "")
                      }
                      data-context-actions=".job-actions button"
                      key={job.id}
                    >
                      <div>
                        <strong>{job.text.slice(0, 100) || "Narration"}</strong>
                        <span className="job-status">{job.status}</span>
                        {job.reviewStatus && (
                          <span className="job-status">
                            {job.reviewStatus.replaceAll("_", " ")}
                          </span>
                        )}
                        <span>
                          Revision {job.sourceRevision}
                          {job.sourceRevision !== project.revision
                            ? " · earlier project revision"
                            : ""}
                        </span>
                      </div>
                      <progress
                        max={1}
                        value={
                          job.progress > 1 ? job.progress / 100 : job.progress
                        }
                      />
                      <p>{job.error || job.message}</p>
                      <div className="job-actions">
                        <span>
                          {
                            formatInteger(job.readyChunkCount ?? job.chunks.filter(
                              (c) =>
                                c.status === "ready" ||
                                c.status === "completed",
                            ).length)
                          }
                          /{formatInteger(job.chunkCount ?? job.chunks.length)} chunks
                        </span>
                        {job.audioUrl && (
                          <>
                            <button
                              onClick={() => {
                                narrationTransport.prepare();
                                lastPlayed.current = "";
                                setActiveJob(job);
                              }}
                            >
                              Listen
                            </button>
                            <button
                              onClick={() =>
                                void download(
                                  job.audioUrl!,
                                  `${project.name}-narration.${job.format || "wav"}`,
                                )
                              }
                            >
                              Save {(job.format || "wav").toUpperCase()}
                            </button>
                          </>
                        )}
                        {[
                          "failed",
                          "cancelled",
                          "interrupted",
                          "canceled",
                        ].includes(job.status) && (
                          <button
                            onClick={() =>
                              void run(async () => {
                                setActiveJob(
                                  await api(
                                    `/api/speech/jobs/${job.id}/resume`,
                                    "POST",
                                  ),
                                );
                              })
                            }
                          >
                            Resume
                          </button>
                        )}
                        {[
                          "queued",
                          "preparing",
                          "generating",
                          "checking",
                          "running",
                        ].includes(job.status) && (
                          <button
                            onClick={() =>
                              void run(async () => {
                                if (activeJob?.id === job.id)
                                  narrationTransport.stop();
                                await api(
                                  `/api/speech/jobs/${job.id}/cancel`,
                                  "POST",
                                );
                              })
                            }
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                      {job.summary ? <button onClick={() => void run(async () => {
                        const loaded=await api<Job>(`/api/speech/jobs/${job.id}`);
                        setJobs(current=>current.map(row=>row.id===loaded.id?loaded:row));
                      })}>Open recording</button> : <NarrationReview
                        job={job}
                        onReview={async (request) => {
                          const updated = await api<Job>(
                            `/api/speech/jobs/${job.id}/review`,
                            "POST",
                            request,
                          );
                          setJobs((current) =>
                            current.map((item) =>
                              item.id === updated.id ? updated : item,
                            ),
                          );
                          setActiveJob((current) =>
                            current?.id === updated.id ? updated : current,
                          );
                        }}
                        currentTime={
                          activeJob?.id === job.id ? time : undefined
                        }
                        onPlayChunk={(url) => {
                          narrationTransport.prepare();
                          lastPlayed.current = job.id;
                          setActiveJob(job);
                          if (audio.current) {
                            audio.current.src = mediaUrl(url);
                            void narrationTransport
                              .play()
                              .catch((e) => setError(e.message));
                          }
                        }}
                        onSeek={(seconds) => {
                          if (!job.audioUrl || !audio.current) return;
                          lastPlayed.current = job.id;
                          setActiveJob(job);
                          const epoch = narrationTransport.prepare();
                          const a = audio.current;
                          const url = mediaUrl(job.audioUrl);
                          if (a.getAttribute("src") !== url) {
                            a.addEventListener(
                              "loadedmetadata",
                              () => {
                                if (epoch !== narrationTransport.epoch) return;
                                a.currentTime = seconds;
                                void narrationTransport
                                  .play(epoch)
                                  .catch((e) => setError(e.message));
                              },
                              { once: true },
                            );
                            a.src = url;
                          } else {
                            a.currentTime = seconds;
                            void narrationTransport
                              .play(epoch)
                              .catch((e) => setError(e.message));
                          }
                        }}
                      />}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
        {helpOpen && (
          <aside className="context-help" aria-label="Context help">
            <strong>Help</strong>
            <p>{helpText}</p>
          </aside>
        )}
      </div>
      <footer className="statusbar">
        <button
          aria-label="Toggle help area"
          data-help-label="Show or hide help for the control under your pointer"
          aria-expanded={helpOpen}
          className={helpOpen ? "active" : ""}
          onClick={() => setHelpOpen((v) => !v)}
        >
          <CircleHelp size={15} />
        </button>
        <span className="status-hint">{hint}</span>
        <span className="save-status">
          <span
            className={saveState === "Saved" ? "saved-dot" : "unsaved-dot"}
          />
          {saveState}
        </span>
        <button
          className="proofreading-status"
          aria-label="Open spelling and grammar"
          title={[
            proofreading.status,
            ...(proofreading.result?.warnings || []),
          ].join(" ")}
          onClick={() => {
            proofreading.wholeText();
            setProofreadingOpen(true);
          }}
        >
          Spelling &amp; grammar{" \u00a0"}
          {proofreading.error
            ? "error"
            : proofreading.revisionBusy
              ? "reviewing sentences…"
              : proofreading.capabilities?.engines.rules.available === false
                ? "basic only"
                : proofreading.result?.status === "partial" ||
                    proofreading.result?.status === "failed"
                  ? "incomplete"
                  : proofreading.result?.status === "cancelled"
                    ? "cancelled"
                    : proofreading.result?.status === "completed"
                      ? `${formatInteger(proofreading.result.annotations.length)} suggestions`
                      : "checking…"}
        </button>
        <span
          className="status-project-count"
          title={selection ? "Words in selection" : "Words in document"}
        >
          {formatInteger(words(selection || bookText(project)))} words
        </span>
        <button
          className={detailOpen ? "active" : ""}
          data-help="Show or hide the sandbox: a separate area for draft wording, language tools, and narration. Your document remains unchanged until you insert a draft."
          aria-label="Toggle sandbox"
          aria-expanded={detailOpen}
          onClick={() => setDetailOpen((v) => !v)}
        >
          {detailOpen ? "▾" : "▴"}
        </button>
        <span>{clip?.title || "Alder"}</span>
      </footer>
      <ProofreadingPopups
        open={proofreadingOpen}
        onClose={() => setProofreadingOpen(false)}
        controller={proofreading}
        project={project}
        change={change}
        editor={targetEditor}
        flush={flush}
        onChapter={(id, start, end) => {
          setProofreadingOpen(false);
          setChapterId(id);
          setWritingFocus(true);
          setView("Write");
          setDetail("Clip");
          setDetailOpen(true);
          setLexTab("Checks");
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (start !== undefined)
                bookEditor.current?.selectRange(start, end ?? start);
            }),
          );
        }}
      />
      {newOpen && (
        <NewDocument
          onCreate={async (p, fromTemplate) => {
            await load(p, !fromTemplate);
            setNewOpen(false);
            setView("Write");
            setDetailOpen(false);
            setBrowserOpen(false);
          }}
          onClose={() => setNewOpen(false)}
        />
      )}
      {dropping && (
          <div className="file-drop-overlay">Drop files to open in Alder</div>
        )}
      {completion.length > 0 && (
        <div className="completion-popup">
          <header>
            Complete word <button onClick={() => setCompletion([])}>×</button>
          </header>
          {completion.map((item) => (
            <button
              key={item}
              onClick={() => {
                targetEditor()?.replace(item);
                setCompletion([]);
              }}
            >
              {item}
            </button>
          ))}
        </div>
      )}
      <audio
        crossOrigin="anonymous"
        ref={audio}
        onPlay={(event) => {
          if (event.currentTarget.paused || !narrationTransport.intent) return;
          narrationTransport.claim();
          resumeAudio();
          setPlaying(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={() => setTime(audio.current?.currentTime || 0)}
        onLoadedMetadata={() => setAudioDuration(audio.current?.duration || 0)}
        onError={() =>
          setHint(
            "Audio could not be opened. Inspect the narration job for details.",
          )
        }
      />
      <input
        hidden
        ref={openFile}
        type="file"
        multiple
        aria-label="Open documents"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          if (files.length) void openFiles(files);
        }}
      />
      <input
        hidden
        ref={importFile}
        type="file"
        multiple
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length)
            void run(async () => {
              setBusy("Importing documents…");
              try {
                await flush();
                for (const file of files) {
                  const imported = await upload<Project>(
                    `/api/projects/${project.id}/import`,
                    file,
                  );
                  await load(imported);
                  setChapterId(imported.book?.chapters.at(-1)?.id || null);
                }
                setView("Write");
              } finally {
                setBusy("");
              }
            });
          e.target.value = "";
        }}
      />
      <input
        hidden
        ref={imageFile}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void run(() => onImage(file));
          e.target.value = "";
        }}
      />
      <input
        hidden
        ref={voiceFile}
        type="file"
        accept="audio/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file)
            void run(async () => {
              await upload("/api/speech/voices", file, {
                name: file.name.replace(/\.[^.]+$/, ""),
              });
              setVoices(
                (await api<{ voices: Voice[] }>("/api/speech/voices")).voices,
              );
              window.dispatchEvent(new Event("alder-voices-changed"));
            });
          e.target.value = "";
        }}
      />
      {linkDialog && (
        <LinkDialog
          text={linkDialog.text}
          targets={linkDialog.targets}
          onClose={() => {
            const origin = linkDialog.origin;
            setLinkDialog(null);
            requestAnimationFrame(() => {
              if (origin.getIdentity() === linkDialog.identity) origin.focus();
            });
          }}
          onInsert={(text, href) => {
            if (
              linkDialog.origin.getIdentity() !== linkDialog.identity ||
              linkDialog.origin.getText() !== linkDialog.source
            )
              throw new Error("The document changed. Select the text again.");
            linkDialog.origin.link(text, href);
          }}
        />
      )}
      {sourcesDialog&&project&&sourcesDialog.projectId===project.id && (
        <SourcesDialog initial={sourcesDialog.initial?.attrs?.items} style={project.settings.citationStyle||'apa'} styles={project.styles} documentSources={(project.book?.chapters||[]).flatMap(chapter=>documentCitationSources(chapter.document))} onClose={()=>{sourcesRequest.current++;sourcesAbort.current?.abort();const {origin,identity}=sourcesDialog;setSourcesDialog(null);requestAnimationFrame(()=>{if(origin.getIdentity()===identity)origin.focus();});}} onInsert={(items,style)=>sourcesAction('insert',style,items)} onBibliography={(title,entryStyle,style)=>sourcesAction('bibliography',style,[],title,entryStyle)} onUpdate={(sources,style)=>sourcesAction('update',style,[],undefined,undefined,sources)}/>
      )}
      {accessibilityDialog&&project?.id===accessibilityDialog.projectId && (
        <AccessibilityDialog issues={accessibilityDialog.issues} scope={accessibilityDialog.scope} onClose={()=>{const {origin,identity}=accessibilityDialog;setAccessibilityDialog(null);requestAnimationFrame(()=>{if(origin.getIdentity()===identity)origin.focus();});}} onGo={issue=>{
        const {origin,identity}=accessibilityDialog;
        setAccessibilityDialog(null);
        if(issue.story){openRunningMatter(issue.sectionId,issue.story,issue.variant);return;}
        const jump=(target:EditorHandle)=>target.accessibilityTarget(issue.blockId||issue.noteId||'',issue.noteId);
        if(issue.chapterId)withOutlineEditor(issue.chapterId,jump);
        else if(origin.getIdentity()===identity)jump(origin);
      }}/>
      )}
      {contentsDialog && project && (
        <ContentsDialog
          language={project.language}
          initial={
            contentsDialog.node?.attrs as
              | import("./documentContents").ContentsOptions
              | undefined
          }
          styles={project.styles}
          onClose={() => {
            const { origin, identity } = contentsDialog;
            contentsRequest.current++;
            setContentsDialog(null);
            requestAnimationFrame(() => {
              if (origin.getIdentity() === identity) origin.focus();
            });
          }}
          onApply={async (options) => {
            const { origin, identity, source, node, index } = contentsDialog;
            if (
              origin.getIdentity() !== identity ||
              origin.getText() !== source
            ) {
              throw new Error(
                "The source changed. Open Table of contents again.",
              );
            }
            const request = ++contentsRequest.current;
            let generated = refreshedContents(
              {
                type: "table_of_contents",
                attrs: {
                  ...node?.attrs,
                  blockId:
                    node?.attrs?.blockId || `block_${crypto.randomUUID()}`,
                  ...options,
                },
                content: node?.content,
              },
              index,
            );
            const prepared = origin.prepareContents(generated);
            if (!prepared) throw new Error("The document is unavailable.");
            if (options.pageNumbers !== false) {
              let snapshot: Project | undefined;
              change((draft) => {
                snapshot = structuredClone(draft);
              });
              const current = snapshot?.book?.chapters.find(
                (c) => identity === `${snapshot!.id}:${c.id}:formatted`,
              );
              if (!snapshot || !current)
                throw new Error(
                  "The chapter changed. Open Table of contents again.",
                );
              const signature = (p: Project) =>
                JSON.stringify([p.id, p.book, p.styles, p.settings]);
              const before = signature(snapshot);
              current.document = prepared.document;
              const values = await api<PageReferenceValues>(
                `/api/projects/${snapshot.id}/layout-fields`,
                "POST",
                { project: snapshot },
              );
              let unchanged = false;
              change((draft) => {
                unchanged = signature(draft) === before;
              });
              if (!unchanged)
                throw new Error(
                  "The document layout changed. Insert the contents again.",
                );
              updatePageReferences(snapshot, values);
              updateProjectReferences(snapshot);
              const find = (doc: DocNode): DocNode | undefined =>
                doc.attrs?.blockId === generated.attrs?.blockId
                  ? doc
                  : doc.content?.map(find).find(Boolean);
              generated = find(current.document)!;
            }
            if (request !== contentsRequest.current) return;
            if (!prepared.apply(generated))
              throw new Error(
                "The document or insertion point changed. Open Table of contents again.",
              );
          }}
        />
      )}
      {runningDialog && project && project.id === runningDialog.projectId && (
        <RunningMatterDialog
          project={project}
          onCollect={async (file) => {
            const projectId = project.id;
            const asset = await upload(
              `/api/projects/${projectId}/assets?register=false`,
              file,
            );
            change((draft) => {
              if (draft.id !== projectId)
                throw new Error(
                  "The active document changed while the image was loading.",
                );
              draft.assets.push(asset);
            });
            await flush();
            return asset;
          }}
          initial={runningDialog.initial}
          previous={runningDialog.previous}
          section={!!runningDialog.sectionId}
          initialPart={runningDialog.part}
          initialVariant={runningDialog.variant}
          onClose={() => {
            setRunningDialog(null);
            requestAnimationFrame(() => bookEditor.current?.focus());
          }}
          onApply={(value) => {
            if (runningMatterSignature(project) !== runningDialog.source)
              throw new Error(
                "The page settings or sections changed. Close this window and reopen it before applying.",
              );
            const apply = (draft: Project) => {
              if (draft.id !== runningDialog.projectId) return;
              if (!runningDialog.sectionId)
                draft.settings.runningMatter = value;
              else
                for (const chapter of draft.book?.chapters || [])
                  for (const node of chapter.document.content || [])
                    if (
                      node.type === "section_break" &&
                      node.attrs?.blockId === runningDialog.sectionId
                    )
                      node.attrs.runningMatter = value;
            };
            const candidate = structuredClone(project);
            apply(candidate);
            assertProjectRunningMatterFits(candidate, editorSchema);
            change(apply);
            setRunningDialog(null);
            requestAnimationFrame(() => bookEditor.current?.focus());
          }}
        />
      )}
      {compareDialog&&project?.id===compareDialog.project.id && (
        <CompareDocumentsDialog project={compareDialog.project} mode={compareDialog.mode} onClose={()=>{setCompareDialog(null);requestAnimationFrame(()=>bookEditor.current?.focus());}} onOpen={async next=>{await load(next);setCompareDialog(null);}}/>
      )}
      {mailMergeDialog && project?.id===mailMergeDialog.project.id && (
        <MailMergeDialog project={mailMergeDialog.project} schema={editorSchema}
        onClose={()=>{const {origin,identity}=mailMergeDialog;setMailMergeDialog(null);requestAnimationFrame(()=>{if(origin.getIdentity()===identity)origin.focus();});}}
        onInsert={name=>{
          const {origin,identity,source}=mailMergeDialog;
          if(origin.getIdentity()!==identity||origin.getText()!==source)throw new Error('The source changed. Open Mail merge again.');
          origin.field('merge',`«${name}»`,name);setMailMergeDialog(null);
        }}
        onCreate={async(rows,mapping,records)=>{
          const {project:snapshot,origin,identity}=mailMergeDialog;
          if(origin.getIdentity()!==identity)throw new Error('The source changed. Open Mail merge again.');
          const result=await api<{projects:{id:string;name:string}[]}>(`/api/projects/${snapshot.id}/mail-merge`,'POST',{rows,mapping,records,expectedRevision:snapshot.revision});
          return result.projects;
        }}
        onOpen={async id=>{const next=await api<Project>(`/api/projects/${id}`);await load(next);setMailMergeDialog(null);}}
      />
      )}
      {fieldDialog && project && (
        <FieldDialog
          project={project}
          allowPageFields={fieldDialog.origin === bookEditor.current}
          onClose={() => {
            const { origin, identity } = fieldDialog;
            fieldInsertRequest.current++;
            setFieldDialog(null);
            requestAnimationFrame(() => {
              if (origin.getIdentity() === identity) origin.focus();
            });
          }}
          onInsert={async (kind, text) => {
            if (
              fieldDialog.origin.getIdentity() !== fieldDialog.identity ||
              fieldDialog.origin.getText() !== fieldDialog.source
            ) {
              throw new Error("The source changed. Open Insert field again.");
            }
            if (isLayoutField(kind)) {
              const { origin, identity } = fieldDialog,
                request = ++fieldInsertRequest.current;
              const prepared = origin.prepareField(kind, text);
              if (!prepared) throw new Error("The document is unavailable.");
              let snapshot: Project | undefined;
              change((draft) => {
                snapshot = structuredClone(draft);
              });
              const current = snapshot?.book?.chapters.find(
                (c) => identity === `${snapshot!.id}:${c.id}:formatted`,
              );
              if (!snapshot || !current)
                throw new Error(
                  "Page fields need a document with a page layout.",
                );
              const signature = (p: Project) =>
                  JSON.stringify([p.id, p.name, p.book, p.styles, p.settings]),
                before = signature(snapshot);
              current.document = prepared.document;
              const values = await api<PageReferenceValues>(
                `/api/projects/${snapshot.id}/layout-fields`,
                "POST",
                { project: snapshot },
              );
              if (request !== fieldInsertRequest.current) return;
              let unchanged = false;
              change((draft) => {
                unchanged = signature(draft) === before;
              });
              const value = values.fields?.[prepared.fieldId];
              if (value == null)
                throw new Error(
                  isHeadingField(kind)
                    ? "No matching heading was found. Add a heading at this level and include its chapter before inserting this field."
                    : "This field is outside the included publication. Include its chapter before inserting it.",
                );
              if (!unchanged || !prepared.apply(value))
                throw new Error(
                  "The document changed. Insert the field again.",
                );
              return;
            }
            fieldDialog.origin.field(kind, text);
          }}
        />
      )}
      {referenceDialog && (
        <ReferenceDialog
          index={referenceDialog.index}
          onClose={() => {
            const origin = referenceDialog.origin;
            setReferenceDialog(null);
            requestAnimationFrame(() => {
              if (origin.getIdentity() === referenceDialog.identity)
                origin.focus();
            });
          }}
          onInsert={(id, text, format) => {
            if (
              referenceDialog.origin.getIdentity() !==
                referenceDialog.identity ||
              referenceDialog.origin.getText() !== referenceDialog.source
            ) {
              setError(
                "The source changed. Open Insert cross-reference again.",
              );
              return;
            }
            referenceDialog.origin.reference(id, text, format);
          }}
        />
      )}
      {form && (
        <FormDialog
          key={form.title}
          spec={form}
          onClose={() => setForm(null)}
          onError={setError}
        />
      )}
      {panel && panel !== "definitions" && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => e.target === e.currentTarget && setPanel(null)}
        >
          <section
            className={
              "modal manager-modal " +
              (panel === "export" ? "export-modal" : "")
            }
            role="dialog"
            aria-modal="true"
            aria-label={panel}
          >
            <header>
              <strong>
                {(
                  {
                    voices: "Voices & pronunciation",
                    projects: "Projects",
                    dictionary: "Project dictionary",
                    styles: "Styles",
                    assets: "Project Assets",
                    export: "Export book",
                    help: "Getting started",
                    about: "About Alder",
                    templates: "Project templates",
                  } as Record<string, string>
                )[panel] || panel}
              </strong>
              <button aria-label="Close dialog" onClick={() => setPanel(null)}>
                <X size={16} />
              </button>
            </header>
            <div className="manager-content">
              {panel === "dictionary" && (
                <>
                  <p>
                    Your spelling exceptions, definitions, and preferred wording
                    stay with this project.
                  </p>
                  {project.dictionary.map((entry, i) => (
                    <div
                      data-context-actions="button"
                      className="dictionary-row"
                      key={entry.word + i}
                    >
                      <strong>{entry.word}</strong>
                      <span>
                        {entry.definition}
                        {entry.preferred ? ` → ${entry.preferred}` : ""}
                      </span>
                      <button
                        onClick={() => {
                          setWord(entry.word);
                          setPanel("definitions");
                        }}
                      >
                        Card
                      </button>
                      <button
                        onClick={() =>
                          change((p) => {
                            p.dictionary.splice(i, 1);
                          })
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                  <button
                    className="accent"
                    onClick={() =>
                      setForm({
                        title: "Add dictionary entry",
                        fields: [
                          { name: "word", label: "Word", required: true },
                          {
                            name: "definition",
                            label: "Definition",
                            type: "textarea",
                          },
                          {
                            name: "preferred",
                            label: "Preferred replacement (optional)",
                          },
                        ],
                        submit: "Add word",
                        action: (v) =>
                          change((p) =>
                            p.dictionary.push({
                              word: v.word,
                              definition: v.definition,
                              preferred: v.preferred || null,
                            }),
                          ),
                      })
                    }
                  >
                    Add word…
                  </button>
                </>
              )}

              {panel === "export" && (
                <>
                  <div className="export-summary">
                    <BookOpen size={30} />
                    <div>
                      <h2>{project.name}</h2>
                      <p>
                        {formatInteger(project.sections.length)} sections ·{" "}
                        {formatInteger(project.book?.chapters.filter((c) => c.include).length || 0)}{" "}
                        included chapters ·{" "}
                        {formatInteger(words(collatedText(project)))} words
                      </p>
                    </div>
                  </div>
                  <p>
                    Export the book in chapter order at its current saved
                    revision.
                  </p>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={Boolean(project.settings.includeGlossary)}
                      onChange={(e) =>
                        change((p) => {
                          p.settings.includeGlossary = e.target.checked;
                        })
                      }
                    />
                    Append the project's authored definitions as a glossary
                  </label>
                  <div className="export-formats">
                    <div className="export-review-summary">
                      <p>
                        {formatInteger((project.book?.chapters || [])
                          .filter((chapter) => chapter.include)
                          .reduce(
                            (count, chapter) =>
                              count + commentSummary(chapter.document).open,
                            0,
                          ))}{" "}
                        unresolved comment threads in the included chapters.
                      </p>
                      <p>
                        {formatInteger((project.book?.chapters || [])
                          .filter((chapter) => chapter.include)
                          .reduce(
                            (count, chapter) =>
                              count + revisionCount(chapter.document),
                            0,
                          ))}{" "}
                        pending changes in the included chapters.
                      </p>
                      <label>
                        Changes in exported copy{" "}
                        <select
                          aria-label="Changes in exported copy"
                          value={project.settings.exportReviewView || "markup"}
                          onChange={(event) =>
                            change((project) => {
                              project.settings.exportReviewView =
                                event.target.value;
                            })
                          }
                        >
                          <option value="markup">Retain revisions</option>
                          <option value="final">Final wording</option>
                          <option value="original">Original wording</option>
                        </select>
                      </label>
                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={
                            project.settings.includeReviewComments !== false
                          }
                          onChange={(event) =>
                            change((p) => {
                              p.settings.includeReviewComments =
                                event.target.checked;
                            })
                          }
                        />
                        Include review comments in Word, HTML and EPUB
                      </label>
                      <small>
                        Clear this to export a copy without comments. Your Alder
                        document keeps its review history. Plain text, Markdown
                        and PDF omit comments and use final wording unless
                        Original wording is selected.
                      </small>
                    </div>
                    {[
                      {
                        format: "txt",
                        label: "Plain text",
                        sub: "Exact wording",
                      },
                      {
                        format: "md",
                        label: "Markdown",
                        sub: "Portable writing",
                      },
                      { format: "html", label: "HTML", sub: "Styled document" },
                      { format: "docx", label: "Word", sub: ".docx document" },
                      { format: "odt", label: "OpenDocument", sub: ".odt document" },
                      { format: "rtf", label: "Rich text", sub: ".rtf document" },
                      { format: "pdf", label: "PDF", sub: "Fixed pages" },
                      {
                        format: "epub",
                        label: "EPUB",
                        sub: "Reflowable ebook",
                      },
                      { format: "azw3", label: "AZW3", sub: "Kindle ebook" },
                    ].map((f) => (
                      <button
                        key={f.format}
                        disabled={!!busy}
                        onClick={() => void run(() => doExport(f.format))}
                      >
                        <FileText size={20} />
                        <strong>{f.label}</strong>
                        <span>{f.sub}</span>
                      </button>
                    ))}
                  </div>
                  {busy && (
                    <p className="build-progress" role="status">
                      <LoaderCircle className="spin" size={15} />
                      {exportProgress?.stage || busy}
                      {exportProgress && (
                        <button disabled={!exportProgress.cancellable} onClick={cancelExport}>
                          Cancel
                        </button>
                      )}
                    </p>
                  )}
                  {exportResult?.projectId === project.id && (
                    <div className="export-result">
                      <Check size={18} />
                      <strong>{exportResult.filename}</strong>
                      {exportResult.sourceRevision !== project.revision && (
                        <small>
                          The document has changed since this export.
                        </small>
                      )}
                      <button
                        className="accent"
                        onClick={() =>
                          void download(
                            exportResult.downloadUrl,
                            exportResult.filename,
                          )
                        }
                      >
                        Save export…
                      </button>
                      {exportResult.warnings?.map((w: string, i: number) => (
                        <p key={i}>{w}</p>
                      ))}
                      {exportResult.validation && (
                        <pre>
                          {JSON.stringify(exportResult.validation, null, 2)}
                        </pre>
                      )}
                    </div>
                  )}
                  <button
                    onClick={() =>
                      void run(async () => {
                        await flush();
                        setPanel(null);
                        setView("Write");
                        setWritePreview(paged ? "print" : "reading");
                        setPreviewRevision((n) => n + 1);
                      })
                    }
                  >
                    Preview publication
                  </button>
                </>
              )}

              {panel === "about" && (
                <div className="about-panel">
                  <AlderLogo />
                  <h1>Alder</h1>
                  <p>
                    Organic Language Engine ·{" "}
                    {releaseVersion.replace(/\.0$/, "")}
                  </p>
                  <p>
                    Language as material. A workstation for writing,
                    experimenting, collating, and listening.
                  </p>
                  <p>
                    TypeScript interface · Python engine · Local Chatterbox
                    speech
                  </p>
                </div>
              )}
            </div>
            <footer>
              <span />
              <button
                className="accent"
                onClick={() => {
                  setPanel(null);
                  void flush();
                }}
              >
                Done
              </button>
            </footer>
          </section>
        </div>
      )}
      {panel === "definitions" && (
        <DefinitionStudio
          project={project}
          initialWord={word}
          onChange={change}
          onClose={() => setPanel(null)}
          onError={setError}
        />
      )}
      {error && (
        <div className="error-toast" role="alert">
          <AlertCircle size={18} />
          <div>
            <strong>Alder needs attention</strong>
            <p>{error}</p>
          </div>
          <button aria-label="Dismiss error" onClick={() => setError("")}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
