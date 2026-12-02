import { screenPageGeometry } from "./pageGeometry";
import { sectionLayout } from "./sectionLayout";
import { chapterSectionContext, changeChapterPageSettings, changeDocumentPageSettings, changeChapterRunningMatter } from "./bookSectionContext";
import { formatInteger, parseInteger } from "./numberDisplay";
import { chapterRunningMatter } from "./runningMatter";
import { chapterHeadingContext } from "./runningHeadings";
import { chapterCaptionStarts } from "./documentCaptions";
import { chapterNoteStarts } from "./documentNotes";
import { chapterHeadingStarts } from "./headingNumbering";
import {
  documentPositionKey,
  readDocumentPosition,
  saveDocumentPosition,
  type DocumentPosition,
} from "./documentPosition";
import { useStoredPreference } from "./useStoredPreference";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  FilePlus2,
  Ellipsis,
  Plus,
  Trash2,
  Volume2,
} from "lucide-react";
import Editor, { type EditorHandle } from "./Editor";
import WriteZoom from "./WriteZoom";
import PlainTextEditor from "./PlainTextEditor";
import { isPlainDocument } from "./plainTextTools";
import { usesPageWorkspace, editorFileType } from "./documentCapabilities";
import type { PreviewMode } from "./PublicationPreview";
import PageArrangement from "./PageArrangement";
import { deferredComponent } from "./deferredComponent";
const PublicationPreview = deferredComponent(() => import("./PublicationPreview"));
import { newChapter } from "./book";
import ChapterDialog from "./ChapterDialog";
import {
  chapterMatter,
  chapterRoleLabel,
  matterLabels,
  insertStructuredChapter,
} from "./bookStructure";
import { words } from "./api";
import {
  indexWords,
} from "./readingEstimate";
import { readingStatus, readingStatusKey } from "./readingStatus";
import { usePlaybackSettings } from "./usePlaybackSettings";
import { countSentences } from "./textCounts";
import { chapterStats } from "./chapterStats";
import type { Annotation, Chapter, Project } from "./types";
import type { FlowPage } from "./pageFlow";
import { pagesInRange } from "./pageRanges";
import "./book-workspace.css";
import DocumentReader from "./DocumentReader";
import { sourceForChapter, parseRawSource, rawTextDocument } from "./rawSource";
import { documentText } from "./textProjection";
import type { ReadingPosition } from "./readingCursor";
import {resolveBookReview} from './bookReview';

type Props = {
  onFind?: () => void;
  flush: () => Promise<void>;
  externalPlayback?: boolean;
  onPlaybackChange?: (playing: boolean) => void;
  project: Project;
  change: (fn: (p: Project) => void) => void;
  view: string;
  showStructure: boolean;
  onToggleStructure: () => void;
  chapterId: string | null;
  onChapter: (id: string) => void;
  editorRef: RefObject<EditorHandle | null>;
  onSelection: (word: string, selection: string) => void;
  onFocus: () => void;
  onImage: () => void;
  onCollectImage: (file:File)=>Promise<Project["assets"][number]>;
  onLink: () => void;
  onComplete?: () => void;
  onRead: (chapter: Chapter) => void;
  annotations?: Annotation[];
  annotationText?: string;
  readingRange?: { start: number; end: number } | null;
  previewMode?: PreviewMode;
  onPreview: (open: boolean) => void;
  previewUrl: string;
  previewKey: number;
};
export default function BookWorkspace(p: Props) {
  const isBook = !["txt", "docx"].includes(p.project.settings.documentKind);
  const paged = usesPageWorkspace(p.project);
  const previewActive = p.previewMode !== undefined;
  const chapters = p.project.book?.chapters || [];
  const [speechPlaying, setSpeechPlaying] = useState(false);
  const plainTextWriting =
    p.project.settings.documentKind === "txt" &&
    p.view === "Write" &&
    !previewActive;
  const [plainStatus, setPlainStatus] = useState("Line 1 · Col 1");
  const wordIndexes = useMemo(
    () =>
      chapters.map((chapter) =>
        plainTextWriting && !speechPlaying && !p.externalPlayback
          ? []
          : chapterStats(chapter, true).index!,
      ),
    [chapters, plainTextWriting, speechPlaying, p.externalPlayback],
  );
  const wordCounts = plainTextWriting
    ? chapters.map((chapter) => chapterStats(chapter).words)
    : wordIndexes.map((index) => index.length);
  const totalWords = wordCounts.reduce((total, count) => total + count, 0);
  const totalSentences = useMemo(
    () => chapters.reduce((sum, item) => sum + chapterStats(item).sentences, 0),
    [chapters, plainTextWriting],
  );
  const chapter = chapters.find((c) => c.id === p.chapterId) || chapters[0];
  const pendingReviewNavigation=useRef<{id:string;from:number;to:number}|null>(null);
  useEffect(()=>{
    const target=pendingReviewNavigation.current;
    if(!target||chapter?.id!==target.id)return;
    const frame=requestAnimationFrame(()=>{if(p.editorRef.current?.getIdentity()===`${p.project.id}:${target.id}:formatted`){p.editorRef.current.selectReviewRange(target.from,target.to);pendingReviewNavigation.current=null;}});
    return()=>cancelAnimationFrame(frame);
  },[chapter?.id,p.project.id,p.editorRef]);
  const headingStarts = useMemo(
    () => chapterHeadingStarts(p.project, chapter?.id || ""),
    [chapters, p.project.styles, chapter?.id],
  );
  const [rawActive, setRawActive] = useState(false);
  const [chapterDialog, setChapterDialog] = useState<{
    initial: Chapter;
    creating: boolean;
  } | null>(null);
  useEffect(() => {
    const add = () =>
      setChapterDialog({
        initial: newChapter(`Chapter ${chapters.length + 1}`),
        creating: true,
      });
    window.addEventListener("alder-add-chapter", add);
    return () => window.removeEventListener("alder-add-chapter", add);
  }, [chapters.length]);
  useEffect(() => setChapterDialog(null), [p.project.id]);
  const [rawOpenError, setRawOpenError] = useState("");
  useEffect(() => {
    const showFormatted = () => setRawActive(false);
    const showRaw = () => setRawActive(true);
    window.addEventListener("alder-show-formatted-document", showFormatted);
    window.addEventListener("alder-show-raw-document", showRaw);
    return () => {
      window.removeEventListener("alder-show-raw-document", showRaw);
      window.removeEventListener(
        "alder-show-formatted-document",
        showFormatted,
      );
    };
  }, []);
  useEffect(() => {
    setRawActive(false);
    setRawOpenError("");
  }, [chapter?.id]);
  const showRaw = rawActive && p.view === "Write" && !previewActive;
  const plainWrite =
    p.project.settings.documentKind === "txt" &&
    p.view === "Write" &&
    !previewActive &&
    !!chapter &&
    isPlainDocument(chapter.document);
  const WritingEditor = plainWrite ? PlainTextEditor : Editor;
  const [selected, setSelected] = useState<{
    chapterId: string;
    text: string;
    from: number;
    to: number;
    start: number;
    end: number;
    words: number;
    sentences: number;
  } | null>(null);
  useEffect(() => setSelected(null), [chapter?.id, showRaw]);
  const selection =
    p.view === "Write" && selected?.chapterId === chapter?.id ? selected : null;
  const rawDocument = useMemo(
    () => rawTextDocument(chapter?.rawSource?.text || ""),
    [chapter?.rawSource?.text],
  );
  const [pages, setPages] = useState<FlowPage[]>([]);
  const [snapshots, setSnapshots] = useState<string[]>([]);
  const arrangementRef = useRef<HTMLDivElement>(null);
  const [pageNumber, setPageNumber] = useState("1");
  useEffect(() => setPageNumber("1"), [chapter?.id]);
  const [zoom, setZoom] = useState(0.8);
  const [fitPreference] = useStoredPreference("alder.writeFit", "percentage");
  const [arrangementZoom, setArrangementZoom] = useState(0.8);
  const [rememberPosition] = useStoredPreference(
    "alder.rememberDocumentPosition",
    "true",
  );
  const positionKey = documentPositionKey(p.project.id);
  const pendingPosition = useRef<DocumentPosition | null>(null);
  const positionReady = useRef(false);
  const positionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savePosition = useRef(() => {});
  savePosition.current = () => {
    if (!positionReady.current || showRaw || p.view !== "Write") return;
    const position = p.editorRef.current?.getDocumentPosition();
    if (position)
      saveDocumentPosition(
        positionKey,
        {
          ...position,
          offset:
            speechPlaying && liveReadingPosition.current?.chapterId === chapter?.id
              ? liveReadingPosition.current.offset
              : position.offset,
          chapter: Math.max(
            0,
            chapters.findIndex((c) => c.id === chapter?.id),
          ),
          zoom,
        },
        rememberPosition === "true",
      );
  };
  const queuePosition = () => {
    if (positionTimer.current) clearTimeout(positionTimer.current);
    positionTimer.current = setTimeout(() => savePosition.current(), 250);
  };
  useEffect(() => {
    const saved = readDocumentPosition(positionKey);
    pendingPosition.current = saved;
    positionReady.current = !saved;
    if (saved) {
      setZoom(saved.zoom);
      p.onChapter(
        chapters[Math.min(saved.chapter, chapters.length - 1)]?.id ||
          chapters[0]?.id,
      );
    }
    const save = () => savePosition.current();
    window.addEventListener("beforeunload", save);
    window.addEventListener("alder-save-document-position", save);
    return () => {
      if (positionTimer.current) clearTimeout(positionTimer.current);
      window.removeEventListener("beforeunload", save);
      window.removeEventListener("alder-save-document-position", save);
    };
  }, [p.project.id]);
  useEffect(() => {
    const saved = pendingPosition.current;
    if (
      !saved ||
      (paged && !plainWrite && !pages.length) ||
      (zoom !== saved.zoom && !(paged && !plainWrite && !showRaw && ["width","page"].includes(fitPreference))) ||
      chapter?.id !== chapters[Math.min(saved.chapter, chapters.length - 1)]?.id
    )
      return;
    const frame = requestAnimationFrame(() => {
      p.editorRef.current?.restoreDocumentPosition({...saved,top:saved.top*zoom/saved.zoom,left:saved.left*zoom/saved.zoom});
      pendingPosition.current = null;
      positionReady.current = true;
    });
    return () => cancelAnimationFrame(frame);
  }, [pages, chapter?.id, zoom, paged, plainWrite, showRaw, fitPreference]);
  useEffect(queuePosition, [zoom]);
  useEffect(() => {
    p.onPlaybackChange?.(speechPlaying);
  }, [speechPlaying, p.onPlaybackChange]);
  useEffect(() => () => p.onPlaybackChange?.(false), [p.onPlaybackChange]);
  const liveReadingPosition = useRef<ReadingPosition | null>(null);
  const readingPosition = liveReadingPosition.current;
  const [, repaintReadingStatus] = useState(0);
  const statusForPosition = useRef<(position: ReadingPosition | null) => string>(() => "");
  const paintedReadingStatus = useRef("");
  const setReadingPosition = useCallback((next: ReadingPosition | null) => {
    liveReadingPosition.current = next;
    const key = statusForPosition.current(next);
    if (key !== paintedReadingStatus.current) {
      paintedReadingStatus.current = key;
      repaintReadingStatus(value => value + 1);
    }
  }, []);
  const { speed } = usePlaybackSettings("reading");
  const selectedPages = paged && selection
    ? Math.max(1, pagesInRange(pages, selection.from, selection.to).length)
    : 0;
  const statusContext = {
    chapterIds: chapters.map(c => c.id), wordIndexes, selection,
    playing: speechPlaying, raw: showRaw, speed,
  };
  const status = readingStatus(readingPosition, statusContext);
  const showingRemaining = status.remaining;
  statusForPosition.current = (next) =>
    readingStatusKey(
      next,
      statusContext,
      paged && next?.chapterId === chapter?.id && speechPlaying && !showRaw
        ? (p.editorRef.current?.pageAtTextOffset(next.offset, next.note) ?? null)
        : null,
    );
  paintedReadingStatus.current = statusForPosition.current(readingPosition);
  const [readerKeyboardOpen, setReaderKeyboardOpen] = useState(false);
  const [readingRange, setReadingRange] = useState<{
    start: number;
    end: number;
  } | null>(null);
  const annotations = useMemo(
    () => (showRaw ? [] : p.annotations),
    [showRaw, p.annotations],
  );
  useEffect(() => {
    if (
      !paged || !speechPlaying ||
      showRaw ||
      !readingPosition ||
      readingPosition.chapterId !== chapter?.id
    )
      return;
    const page = p.editorRef.current?.pageAtTextOffset(
      readingPosition.offset,
      readingPosition.note,
    );
    if (page !== null && page !== undefined) setPageNumber(formatInteger(page + 1));
  }, [paged, speechPlaying, readingPosition, pages, chapter?.id, showRaw]);
  const layout = useMemo(() => {
    if (!paged) return undefined;
    const running = chapterRunningMatter(p.project, chapter?.id || "");
    const context = chapterSectionContext(p.project, chapter?.id || "");
    const base = {
      ...screenPageGeometry(p.project.settings),
      lineHeight: p.project.settings.lineHeight,
      language: p.project.language,
      header: p.project.settings.header,
      footer: p.project.settings.footer,
      runningMatter:
        p.project.settings.runningMatter || running.sectionId
          ? running.matter
          : undefined,
      runningSectionId: running.sectionId,
      headingContext: chapterHeadingContext(p.project, chapter?.id || ""),
      noteStarts: chapterNoteStarts(p.project, chapter?.id || ""),
      noteOptions: p.project.settings.noteOptions,
      runningStyles: p.project.styles,
      firstPageNumber: p.project.settings.firstPageNumber || 1,
      pageNumberFormat: context.pageNumberFormat,
      fontFamily: p.project.settings.fontFamily,
      zoom,
    };
    return context.page ? sectionLayout(base, context.page) : base;
  }, [
    paged,
    p.project.settings.orientation,
    p.project.language,
    p.project.settings.pageSize,
    p.project.settings.marginMm,
    p.project.settings.marginTopMm,
    p.project.settings.marginRightMm,
    p.project.settings.marginBottomMm,
    p.project.settings.marginLeftMm,
    p.project.settings.gutterMm,
    p.project.settings.mirrorMargins,
    p.project.settings.columns,
    p.project.settings.pageBorder,
    p.project.settings.watermark,
    p.project.settings.lineNumbering,
    p.project.settings.pageWidthMm,
    p.project.settings.pageHeightMm,
    p.project.settings.lineHeight,
    p.project.settings.header,
    p.project.settings.footer,
    p.project.settings.runningMatter,
    p.project.settings.noteOptions,
    chapters,
    chapter?.id,
    p.project.styles,
    p.project.settings.firstPageNumber,
    p.project.settings.pageNumberFormat,
    p.project.settings.fontFamily,
    zoom,
  ]);
  if (!chapter) return null;
  const update = (fn: (c: Chapter) => void) =>
    p.change((project) => {
      const target = project.book!.chapters.find((c) => c.id === chapter.id);
      if (target) fn(target);
    });
  const toggleRaw = () => {
    if (showRaw) {
      setRawActive(false);
      return;
    }
    try {
      const source = sourceForChapter({
        ...chapter,
        rawFormat:
          chapter.rawFormat ||
          (p.project.settings.preferredFormat === "md" ||
          (chapters.length === 1 &&
            /\.(md|markdown)$/i.test(p.project.lastImport?.name || ""))
            ? "markdown"
            : "html"),
      });
      update((c) => {
        c.rawSource = source;
        c.rawFormat = source.format;
      });
      setRawOpenError("");
      setRawActive(true);
    } catch (error) {
      setRawOpenError((error as Error).message);
    }
  };
  const editRaw = (text: string) => {
    const source = { format: chapter.rawSource!.format, text };
    try {
      const document = parseRawSource(source);
      update((c) => {
        c.rawSource = source;
        c.document = document;
        c.text = documentText(document);
      });
    } catch (error) {
      update((c) => {
        c.rawSource = { ...source, error: (error as Error).message };
      });
    }
  };
  const add = () => {
    const next = newChapter(`Chapter ${chapters.length + 1}`);
    setChapterDialog({ initial: next, creating: true });
  };
  const moveChapter = (id: string, offset: number) =>
    p.change((project) => {
      const list = project.book!.chapters,
        at = list.findIndex((c) => c.id === id),
        to = at + offset;
      if (to >= 0 && to < list.length)
        list.splice(to, 0, list.splice(at, 1)[0]);
    });
  return (
    <section
      onScrollCapture={queuePosition}
      className={`workspace pane book-workspace${speechPlaying || p.externalPlayback ? " speech-playing" : ""}`}
      aria-label="Book workspace"
    >
      {isBook && (
        <nav className="book-outline" aria-label="Book chapters">
          <header>
            <BookOpen size={15} />
            <strong>
              {p.project.settings.documentKind &&
              p.project.settings.documentKind !== "book"
                ? "Document"
                : "Book"}
            </strong>
            <button onClick={add} aria-label="Add chapter">
              <Plus size={14} />
            </button>
          </header>
          <div className="chapter-list">
            {chapters.map((item, index) => (
              <div
                key={item.id}
                data-context-actions="button"
                className={`chapter-entry ${item.id === chapter.id ? "selected" : ""}`}
              >
                <button
                  className="chapter-select"
                  aria-label={`Open chapter ${item.title}`}
                  aria-current={item.id === chapter.id ? "page" : undefined}
                  onClick={() => {
                    p.onChapter(item.id);
                    setPages([]);
                  }}
                >
                  <small>{formatInteger(index + 1).padStart(2, "0")}</small>
                  <span>
                    {item.title || p.project.name}
                    <small>
                      {item.role !== "chapter" &&
                        `${chapterRoleLabel(item.role)} · `}
                      {formatInteger(wordCounts[index])} words
                      {!item.include ? " · excluded" : ""}
                    </small>
                  </span>
                </button>
                <div className="chapter-actions">
                  <button
                    aria-label={`Properties for ${item.title}`}
                    onClick={() =>
                      setChapterDialog({ initial: item, creating: false })
                    }
                  >
                    <Ellipsis size={13} />
                  </button>
                  <button
                    aria-label={`Move ${item.title} earlier`}
                    disabled={index === 0}
                    onClick={() => moveChapter(item.id, -1)}
                  >
                    <ArrowUp size={11} />
                  </button>
                  <button
                    aria-label={`Move ${item.title} later`}
                    disabled={index === chapters.length - 1}
                    onClick={() => moveChapter(item.id, 1)}
                  >
                    <ArrowDown size={11} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button onClick={add}>
            <FilePlus2 size={13} /> Add chapter
          </button>
        </nav>
      )}
      <div
        className={`book-main${p.view === "Pages" ? " arranging-pages" : ""}`}
      >
        {!showRaw && (
          <div
            className="reader-reveal"
            data-keyboard-open={readerKeyboardOpen}
            onFocus={(event) => {
              if (
                event.target === event.currentTarget &&
                event.target.matches(":focus-visible")
              )
                setReaderKeyboardOpen(true);
            }}
            onKeyDown={() => setReaderKeyboardOpen(true)}
            onPointerEnter={() => setReaderKeyboardOpen(false)}
            onPointerLeave={() => setReaderKeyboardOpen(false)}
            tabIndex={p.view === "Pages" ? 0 : undefined}
            aria-label={p.view === "Pages" ? "Reading controls" : undefined}
          >
            <DocumentReader
              project={p.project}
              chapter={chapter}
              editorRef={p.editorRef}
              flush={p.flush}
              change={p.change}
              onChapter={p.onChapter}
              onHighlight={setReadingRange}
              onPlaybackChange={setSpeechPlaying}
              onPosition={setReadingPosition}
            />
          </div>
        )}
        {isBook && (
          <header className="chapter-toolbar">
            <input
              aria-label="Chapter title"
              value={chapter.title}
              onChange={(e) =>
                update((c) => {
                  c.title = e.target.value || "Untitled chapter";
                })
              }
            />
            <button
              aria-label="Chapter properties"
              title={`${matterLabels[chapterMatter(chapter)]} · ${chapterRoleLabel(chapter.role)}`}
              onClick={() =>
                setChapterDialog({ initial: chapter, creating: false })
              }
            >
              <Ellipsis size={14} />
            </button>
            <label>
              <input
                type="checkbox"
                checked={chapter.include}
                onChange={(e) =>
                  update((c) => {
                    c.include = e.target.checked;
                  })
                }
              />
              Include in book
            </label>
            <button
              aria-label="Delete chapter"
              disabled={chapters.length === 1}
              onClick={() => {
                const next = chapters.find((c) => c.id !== chapter.id)!;
                p.change((project) => {
                  project.book!.chapters = project.book!.chapters.filter(
                    (c) => c.id !== chapter.id,
                  );
                });
                p.onChapter(next.id);
              }}
            >
              <Trash2 size={13} />
            </button>
          </header>
        )}
        {rawOpenError && <p role="alert">{rawOpenError}</p>}
        {showRaw && chapter.rawSource?.error && (
          <p className="raw-source-error" role="alert">
            {chapter.rawSource.error}
          </p>
        )}
        {p.previewMode && (
          <PublicationPreview
            key={p.previewMode}
            initialMode={p.previewMode}
            onClose={() => p.onPreview(false)}
            project={p.project}
            refreshKey={p.previewKey}
            htmlUrl={p.previewUrl}
          />
        )}
        <>
          {p.view === "Pages" && layout && (
            <PageArrangement
              key={chapter.id}
              snapshots={snapshots}
              pages={pages}
              layout={layout}
              zoom={arrangementZoom}
              onZoom={setArrangementZoom}
              areaRef={arrangementRef}
              onMove={(from, to) => p.editorRef.current?.movePage(from, to)}
              onMoveUnit={(unit, to) => p.editorRef.current?.moveUnit(unit, to)}
            />
          )}
          <div
            className={
              p.view === "Pages" || previewActive
                ? "book-editor measuring-editor"
                : "book-editor"
            }
          >
            <WritingEditor
              fileType={editorFileType(p.project)}
              onTextStatus={setPlainStatus}
              onFind={p.onFind}
              textFile={p.project.settings.textFile}
              onTextFile={(value) =>
                p.change((project) => {
                  project.settings.textFile = value;
                })
              }
              language={p.project.language}
              reviewBook={!showRaw&&chapters.length>1?{chapterId:chapter.id,sources:chapters.map(c=>({id:c.id,title:c.title,document:c.document})),onResolve:(sources,ids,decision)=>p.change(draft=>resolveBookReview(draft,sources,ids,decision)),onGo:(id,from,to)=>{if(id===chapter.id)p.editorRef.current?.selectReviewRange(from,to);else{pendingReviewNavigation.current={id,from,to};p.onChapter(id);}}}:undefined}
              ref={p.editorRef}
              review={{
                tracking: p.project.settings.trackChanges === true,
                author:
                  p.project.settings.reviewAuthor ||
                  p.project.settings.author ||
                  "",
              }}
              onReviewPreferences={(value) =>
                p.change((project) => {
                  project.settings.trackChanges = value.tracking;
                  project.settings.reviewAuthor = value.author;
                })
              }
              label={showRaw ? "Raw text editor" : "Chapter text editor"}
              document={showRaw ? rawDocument : chapter.document}
              identity={
                p.project.id +
                ":" +
                chapter.id +
                (showRaw ? ":raw" : ":formatted")
              }
              projectId={p.project.id}
              assets={p.project.assets}
              rawMode={showRaw}
              onToggleRaw={p.view === "Write" ? toggleRaw : undefined}
              rawDisabled={
                speechPlaying ||
                !!p.externalPlayback ||
                (showRaw && !!chapter.rawSource?.error)
              }
              onChange={(document, text, documentSettings) =>
                showRaw
                  ? editRaw(text)
                  : p.change(project => {
                      const c=project.book!.chapters.find(c=>c.id===chapter.id)!;
                      c.document = document;
                      c.text = text;
                      delete c.rawSource;
                      if(documentSettings)Object.assign(project.settings,documentSettings);
                    })
              }
              onSelection={(word, text, range) => {
                queuePosition();
                p.onSelection(word, text);
                if (!range || range.from === range.to) {
                  if (selected) setSelected(null);
                } else if (
                  !selected ||
                  selected.chapterId !== chapter.id ||
                  selected.from !== range.from ||
                  selected.to !== range.to ||
                  selected.text !== text
                ) {
                  const offsets = p.editorRef.current?.getSelectionOffsets();
                  if (offsets)
                    setSelected({
                      chapterId: chapter.id,
                      text,
                      ...range,
                      ...offsets,
                      words: words(text),
                      sentences: countSentences(text),
                    });
                }
              }}
              onFocus={p.onFocus}
              annotations={annotations}
              annotationText={p.annotationText}
              suppressChecks={speechPlaying || p.externalPlayback}
              readingRange={showRaw ? null : readingRange}
              persistentCaret
              pageLayout={layout}
              continuousLayout={paged ? undefined : { zoom, lineHeight: p.project.settings.lineHeight }}
              defaultTabStopPt={p.project.settings.defaultTabStopPt}
              onBasePageSettings={patch => p.change(project => changeChapterPageSettings(project, chapter.id, patch))}
                onDocumentPageSettings={patch => p.change(project => changeDocumentPageSettings(project, patch))}
                onBaseRunningMatter={patch => p.change(project => changeChapterRunningMatter(project, chapter.id, patch))}
              layoutVisible={p.view === "Write" && !previewActive}
              capturePages={p.view === "Pages"}
              onPageSnapshots={(next) =>
                setSnapshots((old) =>
                  old.length === next.length &&
                  old.every((html, i) => html === next[i])
                    ? old
                    : next,
                )
              }
              onVisiblePage={(page) => {
                if (
                  p.view === "Write" &&
                  !speechPlaying &&
                  document.activeElement?.getAttribute("aria-label") !==
                    "Go To Page"
                )
                  setPageNumber(formatInteger(page + 1));
              }}
              onPages={(next) =>
                setPages((old) =>
                  JSON.stringify(old) === JSON.stringify(next) ? old : next,
                )
              }
              showStructure={p.showStructure}
              onToggleStructure={p.onToggleStructure}
              onImage={p.onImage}
              onCollectImage={p.onCollectImage}
              onLink={p.onLink}
              onComplete={p.onComplete}
              fontFamily={showRaw ? "monospace" : p.project.settings.fontFamily}
              fontSize={(p.project.settings.fontSize * 96) / 72}
              styles={p.project.styles}
              captionStarts={chapterCaptionStarts(p.project, chapter.id)}
              headingStarts={headingStarts}
            />
          </div>
          {!previewActive && ["Write", "Pages"].includes(p.view) && (
            <form
              className="page-navigation"
              aria-label={paged ? "Chapter Pages" : "Writing status"}
              onSubmit={(e) => {
                e.preventDefault();
                if (!paged || plainWrite) return;
                const value = parseInteger(pageNumber);
                if (
                  Number.isInteger(value) &&
                  value >= 1 &&
                  value <= Math.max(1, pages.length)
                ) {
                  setPageNumber(formatInteger(value));
                  if (p.view === "Pages")
                    arrangementRef.current
                      ?.querySelector(`.page-card[data-page="${value - 1}"]`)
                      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
                  else p.editorRef.current?.navigatePage(value - 1);
                }
              }}
            >
              {plainWrite ? (
                <span role="status">{plainStatus}</span>
              ) : !paged ? null : selection ? (
                <span
                  className="selection-page-count"
                  title="Pages covered by the selection"
                >
                  {formatInteger(selectedPages!)}{" "}
                  {selectedPages === 1 ? "Page" : "Pages"}
                </span>
              ) : (
                <>
                  <label>
                    Page{" "}
                    <input
                      aria-label="Go To Page"
                      type="text"
                      inputMode="numeric"
                      role="spinbutton"
                      aria-valuemin={1}
                      aria-valuemax={Math.max(1, pages.length)}
                      aria-valuenow={Number.isFinite(parseInteger(pageNumber)) ? parseInteger(pageNumber) : undefined}
                      value={pageNumber}
                      style={{ width: `${Math.max(1, pageNumber.length)}ch` }}
                      onChange={(e) => setPageNumber(e.target.value)}
                      onBlur={() => {
                        const value = parseInteger(pageNumber);
                        if (Number.isFinite(value)) setPageNumber(formatInteger(value));
                      }}
                      onKeyDown={(e) => {
                        if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
                        const value = parseInteger(pageNumber);
                        if (!Number.isFinite(value)) return;
                        e.preventDefault();
                        setPageNumber(formatInteger(Math.max(1, Math.min(pages.length || 1, value + (e.key === 'ArrowUp' ? 1 : -1)))));
                      }}
                      data-help="Type a page number and press Enter to go to that page."
                    />
                  </label>
                  <span>of {formatInteger(Math.max(1, pages.length))}</span>
                </>
              )}
              <span className="writing-counts">
                <span
                  className="writing-word-count"
                  title={selection ? "Words in selection" : "Words in document"}
                >
                  {formatInteger(selection?.words ?? totalWords)} Words
                </span>
                <span
                  className="writing-sentence-count"
                  title={
                    selection
                      ? "Sentences in selection"
                      : "Sentences in document"
                  }
                >
                  {` \u00a0${formatInteger(selection?.sentences ?? totalSentences)} Sentences`}
                </span>
                <span
                  className="reading-estimate"
                  title={`Estimated ${showingRemaining ? "time remaining" : "reading time"}${selection ? " for selection" : " for document"} (hours:minutes)`}
                >
                  {status.estimate}
                </span>
                {isBook && !selection && ` · ${formatInteger(chapters.length)} Chapters`}
              </span>
              {p.view === "Write" &&
                !showRaw &&
                readingPosition?.chapterId === chapter.id && (
                  <span
                    className="reading-progress"
                    aria-label="Reading progress"
                    title="TTS position through this chapter's text"
                  >
                    {status.progress}
                  </span>
                )}
              {p.view === "Write" ? <WriteZoom zoom={zoom} onChange={setZoom}
                page={pages[Math.max(0,parseInteger(pageNumber)-1)]?.frame?.layout || layout}
                identity={`${chapter.id}:${showRaw}`} fitEnabled={paged && !plainWrite && !showRaw} /> : <label className="writing-zoom">
                Zoom{" "}
                <select
                  aria-label="Page zoom"
                  value={p.view === "Pages" ? arrangementZoom : zoom}
                  onChange={(e) =>
                    (p.view === "Pages" ? setArrangementZoom : setZoom)(
                      Number(e.target.value),
                    )
                  }
                >
                  {Array.from({ length: 51 }, (_, i) => (50 + i * 5) / 100).map(
                    (z) => (
                      <option key={z} value={z}>
                        {Math.round(z * 100)}%
                      </option>
                    ),
                  )}
                </select>
              </label>}
              {p.view === "Write" && (
                <button
                  type="button"
                  aria-label="Preview"
                  disabled={!!chapter.rawSource?.error}
                  data-help={paged ? "Preview the saved publication layout." : "Preview the saved document as continuous reading text."}
                  onClick={() => p.onPreview(true)}
                >
                  Preview
                </button>
              )}
            </form>
          )}
        </>
      </div>
      {chapterDialog && (
        <ChapterDialog
          key={chapterDialog.initial.id}
          initial={chapterDialog.initial}
          creating={chapterDialog.creating}
          onClose={() => setChapterDialog(null)}
          onApply={(value) => {
            p.change((project) => {
              if (chapterDialog.creating)
                insertStructuredChapter(project.book!.chapters, value);
              else {
                const target = project.book!.chapters.find(
                  (item) => item.id === value.id,
                );
                if (target)
                  Object.assign(target, {
                    title: value.title,
                    role: value.role,
                    matter: value.matter,
                    showTitle: value.showTitle,
                    include: value.include,
                  });
              }
            });
            p.onChapter(value.id);
            setChapterDialog(null);
          }}
        />
      )}
    </section>
  );
}
