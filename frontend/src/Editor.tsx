import { bookPageContext, type ChapterBlocks } from "./bookPageContext";
import { recordOperation } from './operationPerformance';
import { slicedJob } from './slicedJob';
import { indexedDecorations, sameDecorations } from "./indexedDecorations";
import { listItemMoveSpec, moveListItems } from './listItemMoves';
import { insertListItem, deleteListItems } from './trackedListItems';
import { headingNumbers, splitNumberedHeading } from "./headingNumbering";
import {
  horizontalPagePlacement,
  layoutMirroredMargins,
} from "./mirroredMargins";
import {
  outlineLists,
  outlineListLayout,
  validListTemplate,
  parseListTemplate,
  selectedOutlineList,
  applyListOptions,
  type ListTemplate,
} from "./outlineLists";
import {
  pageReferenceValues,
  pageReferenceTransaction,
  type PageReferenceValues,
} from "./pageReferences";
import {
  contentsSpec,
  insertContents,
  selectedContents,
  protectContents,
  validContentsOptions,
} from "./documentContents";
import {
  bookmarkSpec,
  bookmarkEndSpec,
  documentBookmarks,
  addDocumentBookmark,
  changeDocumentBookmark,
  goToDocumentBookmark,
} from "./documentBookmarks";
import BookmarksDialog from "./BookmarksDialog";
import CaptionDialog from "./CaptionDialog";
import {
  documentFieldSpec,
  insertDocumentField,
  type DocumentField,
} from "./documentFields";
import {
  sequenceSpec,
  captionObject,
  splitCaption,
  addCaption,
  type CaptionLabel,
} from "./documentCaptions";
import {
  referenceSpec,
  insertReference,
  referenceRefreshTransaction,
  referenceIndex,
  refreshedReferences,
} from "./documentReferences";
import SectionDialog from "./SectionDialog";
import {
  validSection,
  sectionBreakSpec,
  settingsForLayout,
  sectionLayout,
  documentCanvasWidth,
  pageFrame,
  pageCanvasHeight,
  pageAtY,
  type SectionSettings,
} from "./sectionLayout";
import { speechText, type SpeechText, type ReadingRange } from "./speechText";
import { pageGeometryCSS, pageInsets } from "./pageGeometry";
import { tableHeaderHTML } from "./tablePageHeaders";
import { PageSheets } from "./PageSheets";
import { sameSheetPages } from "./pagePresentation";
import { editorSelectionBridge } from "./editorSelectionBridge";
import { editorFontPoints } from "./documentFormatting";
import {
  selectionFormatting,
  setTextStyle,
  setParagraph,
  formattingCommands,
} from "./editorCommands";
import {
  editorSession,
  portableEditorState,
  registerEditorSession,
} from "./editorSessions";
import {
  breakEditorHistory,
  projectHistoryCommand,
} from "./projectHistoryBridge";
import { withinEditorEdit } from "./projectTimeline";
import { documentJSON } from "./documentJSON";
import { justificationLayout, layoutJustification } from "./justificationLayout";
import {
  isJustificationMode,
  justificationModes,
  type JustificationMode,
} from "./justificationModes";
import { validateReviewMoves } from "./trackedMoves";
import {parseBlockMove} from './trackedBlockMoves';
import {parseBlockChange} from './trackedBlockChanges';
import ParagraphDialog from "./ParagraphDialog";
import FontSizeField from "./FontSizeField";
import WriteToolbar from "./WriteToolbar";
import { formatActionSupported } from "./documentCapabilities";
import TextColourDialog from "./TextColourDialog";
import { blockIdentities } from "./blockIdentities";
import { clipboardSlice, clipboardText, type PasteMode } from "./pasteText";
import InsertTableDialog from "./InsertTableDialog";
import TextBoxDialog from "./TextBoxDialog";
import FormFieldDialog from "./FormFieldDialog";
import EquationDialog from "./EquationDialog";
import ShapeDialog from "./ShapeDialog";
import { shapeSpec, shapeProperties, putShape } from "./documentShapes";
import SymbolDialog from "./SymbolDialog";
import { insertSymbol } from "./documentSymbols";
import {equationSpec,equationGuard,validateEquation,putEquation} from "./equations";
import {formBlockSpec,formFieldSpec,validateFormField,putFormField,formFieldGuards} from "./formFields";
import {textBoxSpec,textBoxProperties,validTextBoxContent,putTextBox} from "./textBoxes";
import ImageDialog from "./ImageDialog";
import TableDialog from "./TableDialog";
import {
  AlderTableView,
  tableCellAttributes,
  tableSpec,
  preciseCellSpec,
  rowSpec,
  selectedTableProperties,
  setTableProperties,
  sizeTableColumns,
  sortTableRows,
  tableToText,
  textToTable,
  tableContext,
} from "./tableFormatting";
import { selectedImage, setImageProperties } from "./imageFormatting";
import { moveTableRows, splitTable, joinTable, insertTableRows, insertDocumentTable } from "./tableStructure";
import ListDialog from "./ListDialog";
import { imageResize } from "./imageResize";
import { captionAnchors } from "./captionAnchors";
import { contentColumnWidths } from "./tableAutoFit";
import {
  selectedList,
  setListFormatting,
  continuedLists,
  normaliseListOrders,
  numberedMarkers,
  bulletMarkers,
} from "./listFormatting";
import { replaceMatches, type TextMatch } from "./findText";
import {
  copyFormatting,
  hasCopiedFormatting,
  pasteFormatting,
} from "./formatClipboard";
import { documentOutline, moveOutlineSection } from "./documentOutline";
import { useStoredPreference } from "./useStoredPreference";
import { typingAssistance } from "./typingAssistance";
import { useTypingPreferences } from "./TypingSettings";
import {
  proofreadingTransaction,
  type ProofreadingEdit,
} from "./proofreadingEdits";
import {
  changeCase,
  caseInputPlugin,
  type CaseMode,
  type LetterCase,
} from "./caseTransform";
import { openContextMenu, editCommand } from "./ContextMenu";
import { spacedWord } from "./wordInsertion";
import { persistentCaret } from "./persistentCaret";
import { directTyping } from './directTyping';
import { readingHighlight } from "./readingHighlight";
import { structureMarks } from "./structureMarks";
import { structureGuides, refreshStructureGuides } from "./structureGuides";
import { useFontCatalogue } from "./useInstalledFonts";
import { shortcutLabel } from "./platform";
import {
  DOCUMENT_FONT,
  fontIsAvailable,
  loadDocumentFont,
} from "./fontCatalogue";
import {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useImperativeHandle,
  useRef,
  useState,
  useMemo,
  useId,
  type ReactNode,
} from "react";
import {
  Schema,
  Node as PMNode,
  DOMParser,
  Fragment,
  Slice,
} from "prosemirror-model";
import {
  AllSelection,
  type Selection,
  NodeSelection,
  EditorState,
  Plugin,
  TextSelection,
} from "prosemirror-state";
import { EditorView, Decoration, DecorationSet } from "prosemirror-view";
import {
  baseKeymap,
  wrapIn,
  chainCommands,
  exitCode,
  splitBlock,
} from "prosemirror-commands";
import {
  history,
  undo as localUndo,
  redo as localRedo,
  closeHistory,
  undoDepth,
} from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import {
  addListNodes,
  splitListItem,
  sinkListItem,
  liftListItem,
} from "prosemirror-schema-list";
import {
  tableNodes,
  columnResizing,
  tableEditing,
  addColumnAfter,
  addColumnBefore,
  deleteRow,
  deleteColumn,
  mergeCells,
  splitCell,
  toggleHeaderRow,
  goToNextCell,
  deleteTable,
} from "prosemirror-tables";
import { dropCursor } from "prosemirror-dropcursor";
import {
  paginatePages,
  paginatePageSteps,
  canSlicePageFlow,
  disposePageLayout,
  pageAtPosition,
  rearrangePages,
  PAGE_GAP,
  type FlowPage,
  type PageLayout,
} from "./pageFlow";
import {
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Quote,
  ImagePlus,
  Table2,
  Link,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Undo2,
  Redo2,
  WrapText,
  Pilcrow,
  SpellCheck,
  MoreHorizontal,
} from "lucide-react";
import type {
  Annotation,
  DocNode,
  Idea,
  Project,
  StyleKind,
  StyleProperties,
} from "./types";
import { imageSpec } from "./imageNodes";
import {imageAnchors} from './imageAnchors';
import {imageWrapping} from './imageWrapping';
import {paginateColumns,columnPlacementPlugin} from './columnLayout';
import {numberedLines} from './lineNumberLayout';
import {indexEntrySpec,indexReferenceSpec,validIndexEntry,validIndexReference,indexEntries,setIndexEntry} from './documentIndex';
import {documentNoteSpec,validDocumentNote,documentNotes,noteBodies,noteNumbers,noteReferenceNumbers,setDocumentNote,sectionNoteOptions} from './documentNotes';
import {paginateDocumentNotes} from './notePageLayout';
import NotesDialog from './NotesDialog';
import { citationSpec, bibliographySpec, validBibliography, selectedCitation } from './documentCitations';
import { validCitationItems, type CitationItem } from './citationTypes';
import IndexEntriesDialog from './IndexEntriesDialog';
import { prepareRunningImages, runningImageVersion } from "./runningImages";
import { storyDocuments as runningImageStories, storyVariant } from "./runningMatter";
import {
  projectText,
  projectedRange,
  wordAtPosition,
  selectionOffsets,
  projectionPosition,
  projectionOffset,
} from "./textProjection";
import { styleDeclarations, styleSheet } from "./styleResolution";
import { pageSnapshots } from "./pageSnapshots";
import { tabLayout, layoutTabs } from "./tabLayout";
import { exactLeading, layoutExactLeading } from "./exactLeading";
import { parseTabStops, validTabStops } from "./tabStops";
import ParagraphRuler, { useRuler } from "./ParagraphRuler";
import { applyRulerTabEdit, paragraphTabs, selectionRulerTabs } from "./rulerTabs";
import { rulerIndentChange } from "./rulerIndents";
import { resolveStyles } from "./styleResolution";
import PageRulers, { useVerticalRuler } from "./PageRulers";
import PageSetupDialog from "./PageSetupDialog";
import { authoringCommand } from "./authoringCommands";
import {
  capturePagePublication,
  type PagePublication,
} from "./pagePublication";
import { moveArrangementUnit, type ArrangementUnit } from "./arrangementUnits";

import {
  paragraphAppearanceKeys,
  paragraphAppearanceFromDOM,
} from "./paragraphAppearance";
import { layoutParagraphPaint, disposeParagraphPaint } from "./paragraphPaint";
import {
  discretionaryHyphens,
  expandHyphenation,
  settleHyphenation,
  hyphenationStatus,
  hyphenationLayoutChange,
  validHyphenation,
  validTextLanguage,
} from "./hyphenation";

const attrs = {
  revisionBlock: { default: null },
  revisionMove: { default: null },
  suppressLineNumbers: {default:null},
  hyphenation: { default: null },
  textLanguage: { default: null },
  textDirection: { default: null },
  revisionProperties: { default: null },
  captionLabel: { default: null },
  captionTargetId: { default: null },
  headingNumbered: { default: null },
  headingStart: { default: null },
  ...Object.fromEntries(
    paragraphAppearanceKeys.map((key) => [key, { default: null }]),
  ),
  tabStops: { default: null },
  align: { default: null },
  justificationMode: { default: null },
  styleId: { default: null },
  fontFamily: { default: null },
  fontSize: { default: null },
  lineHeight: { default: null },
  lineSpacing: { default: null },
  lineSpacingMode: { default: null },
  keepWithNext: { default: null },
  keepTogether: { default: null },
  widowOrphan: { default: null },
  pageBreakBefore: { default: null },
  spaceAfter: { default: null },
  spaceBefore: { default: null },
  color: { default: null },
  leftIndent: { default: null },
  rightIndent: { default: null },
  firstLineIndent: { default: null },
  indent: { default: null },
};
const points = (value: string) =>
  /^-?\d+(?:\.\d+)?(?:pt|px)?$/.test(value)
    ? parseFloat(value) * (value.endsWith("px") ? 0.75 : 1)
    : null;
const blockDOMAttrs = (dom: HTMLElement) => ({
  revisionBlock: parseBlockChange(dom.getAttribute('data-revision-block')),
  revisionMove: parseBlockMove(dom.getAttribute('data-revision-block-move')),
  suppressLineNumbers: dom.style.getPropertyValue('--suppress-line-numbers') ? dom.style.getPropertyValue('--suppress-line-numbers').trim()==='1' : null,
  hyphenation: dom.hasAttribute("data-hyphenation")
    ? dom.dataset.hyphenation === "true"
    : dom.style.hyphens
      ? dom.style.hyphens === "auto"
      : null,
  textLanguage: validTextLanguage(dom.lang) ? dom.lang : null,
  textDirection: ['ltr','rtl'].includes(dom.getAttribute('dir')||dom.style.direction) ? dom.getAttribute('dir')||dom.style.direction : null,
  headingNumbered: dom.hasAttribute("data-heading-numbered")
    ? dom.getAttribute("data-heading-numbered") === "true"
    : null,
  headingStart: dom.hasAttribute("data-heading-start")
    ? Number(dom.getAttribute("data-heading-start"))
    : null,
  revisionProperties: parseParagraphFormat(
    dom.getAttribute("data-revision-paragraph"),
  ),
  captionLabel: ["Figure", "Table"].includes(
    dom.getAttribute("data-caption-label") || "",
  )
    ? dom.getAttribute("data-caption-label")
    : null,
  captionTargetId: /^[A-Za-z0-9_.-]{1,128}$/.test(
    dom.getAttribute("data-caption-target") || "",
  )
    ? dom.getAttribute("data-caption-target")
    : null,
  blockId: /^[A-Za-z0-9_.-]{1,128}$/.test(
    dom.getAttribute("data-reference-target") ||
      dom.getAttribute("data-block-id") ||
      "",
  )
    ? dom.getAttribute("data-reference-target") ||
      dom.getAttribute("data-block-id")
    : null,
  ...paragraphAppearanceFromDOM(dom),
  tabStops: parseTabStops(dom.getAttribute("data-tab-stops")),
  styleId: dom.getAttribute("data-style"),
  align: dom.style.textAlign || null,
  justificationMode: isJustificationMode(dom.dataset.justificationMode)
    ? dom.dataset.justificationMode
    : null,
  fontFamily: dom.style.fontFamily || null,
  fontSize: points(dom.style.fontSize),
  lineHeight: /^\d+(?:\.\d+)?$/.test(dom.style.lineHeight)
    ? Number(dom.style.lineHeight)
    : null,
  spaceAfter: points(dom.style.marginBottom),
  spaceBefore: points(dom.style.marginTop),
  color: dom.style.color || null,
  leftIndent: points(dom.style.marginLeft),
  rightIndent: points(dom.style.marginRight),
  firstLineIndent: points(dom.style.textIndent),
  lineSpacingMode:
    dom.getAttribute("data-line-spacing-mode") ||
    (/^[\d.]+(?:pt|px)$/.test(dom.style.lineHeight) ? "exact" : null),
  lineSpacing:
    points(dom.getAttribute("data-line-spacing") || "") ??
    (/^[\d.]+(?:pt|px)$/.test(dom.style.lineHeight)
      ? points(dom.style.lineHeight)
      : null),
  keepWithNext: dom.style.breakAfter ? dom.style.breakAfter === "avoid" : null,
  keepTogether: dom.style.breakInside
    ? dom.style.breakInside === "avoid"
    : null,
  pageBreakBefore: dom.style.breakBefore
    ? dom.style.breakBefore === "page"
    : null,
  widowOrphan: dom.style.widows ? Number(dom.style.widows) > 1 : null,
});
const blockDOM = (attributes: Record<string, any>) => ({
  "data-hyphenation":
    attributes.hyphenation == null ? null : String(attributes.hyphenation),
  lang: attributes.textLanguage || null,
  dir: attributes.textDirection || null,
  "data-heading-numbered":
    attributes.headingNumbered == null
      ? null
      : String(attributes.headingNumbered),
  "data-heading-start": attributes.headingStart,
  "data-revision-block": attributes.revisionBlock ? JSON.stringify(attributes.revisionBlock) : null,
  "data-revision-block-kind": attributes.revisionBlock?.kind || null,
  "data-revision-block-move": attributes.revisionMove ? JSON.stringify(attributes.revisionMove) : null,
  "data-revision-move-kind": attributes.revisionMove?.kind || null,
  "data-revision-paragraph": attributes.revisionProperties
    ? JSON.stringify(attributes.revisionProperties)
    : null,
  "data-caption-label": attributes.captionLabel,
  "data-caption-target": attributes.captionTargetId,
  "data-reference-target": attributes.blockId,
  "data-tab-stops":
    attributes.tabStops == null ? null : JSON.stringify(attributes.tabStops),
  "data-style": attributes.styleId,
  "data-justification-mode": attributes.justificationMode,
  "data-line-spacing-mode": attributes.lineSpacingMode,
  "data-line-spacing": attributes.lineSpacing,
  style:
    'white-space: pre-wrap; ' + styleDeclarations({
      ...attributes,
      firstLineIndent: attributes.firstLineIndent ?? attributes.indent,
    }),
});
const baseSchema = new Schema({
  nodes: {
    doc: { content: "(block | section_break)+" },
    section_break: sectionBreakSpec,
    paragraph: {
      content: "inline*",
      group: "block",
      attrs,
      parseDOM: [{ tag: "p", getAttrs: blockDOMAttrs }],
      toDOM: (n) => ["p", blockDOM(n.attrs), 0],
    },
    text: { group: "inline" },
    bookmark: bookmarkSpec,
    document_note:documentNoteSpec,
    citation:citationSpec,
    bibliography:bibliographySpec,
    index_entry:indexEntrySpec,
    index_reference:indexReferenceSpec,
    comment_anchor: commentAnchorSpec,
    revision_break: revisionBreakSpec,
    bookmark_end: bookmarkEndSpec,
    cross_reference: referenceSpec,
    document_field: documentFieldSpec,
    table_of_contents: contentsSpec,
    sequence: sequenceSpec,
    heading: {
      attrs: { ...attrs, level: { default: 1 } },
      content: "inline*",
      group: "block",
      defining: true,
      parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
        tag: `h${level}`,
        getAttrs: (dom) => ({ ...blockDOMAttrs(dom), level }),
      })),
      toDOM: (n) => ["h" + n.attrs.level, blockDOM(n.attrs), 0],
    },
    blockquote: {
      content: "block+",
      group: "block",
      defining: true,
      parseDOM: [{ tag: "blockquote" }],
      toDOM: () => ["blockquote", 0],
    },
    code_block: {
      attrs,
      content: "text*",
      marks: "",
      group: "block",
      code: true,
      defining: true,
      parseDOM: [
        { tag: "pre", preserveWhitespace: "full", getAttrs: blockDOMAttrs },
      ],
      toDOM: (n) => ["pre", blockDOM(n.attrs), ["code", 0]],
    },
    hard_break: {
      inline: true,
      group: "inline",
      selectable: false,
      parseDOM: [{ tag: "br" }],
      toDOM: () => ["br"],
    },
    horizontal_rule: {
      group: "block",
      parseDOM: [{ tag: "hr" }],
      toDOM: () => ["hr"],
    },
    page_break: {
      group: "block",
      atom: true,
      toDOM: () => [
        "div",
        { class: "page-break", "aria-label": "Page break" },
        "Page break",
      ],
      parseDOM: [{ tag: "div.page-break:not(.column-break):not(.section-break)" }],
    },
    column_break: {
      group: 'block', atom: true, attrs: {blockId:{default:null}},
      toDOM:()=>['div',{class:'column-break page-break','aria-label':'Column break'},'Column break'],
      parseDOM:[{tag:'div.column-break'}],
    },
    image: imageSpec(false),
    inline_image: imageSpec(true),
    text_box: textBoxSpec,
    form_field: formFieldSpec,
    equation: equationSpec,
    shape: shapeSpec,
    form_block: formBlockSpec,
  },
  marks: {
    strong: {
      parseDOM: [{ tag: "strong" }, { tag: "b" }],
      toDOM: () => ["strong", 0],
    },
    em: { parseDOM: [{ tag: "i" }, { tag: "em" }], toDOM: () => ["em", 0] },
    underline: { parseDOM: [{ tag: "u" }], toDOM: () => ["u", 0] },
    code: { parseDOM: [{ tag: "code" }], toDOM: () => ["code", 0] },
    link: {
      attrs: { href: {} },
      inclusive: false,
      parseDOM: [
        {
          tag: "a[href]",
          getAttrs: (dom) => ({ href: dom.getAttribute("href") }),
        },
      ],
      toDOM: (n) => [
        "a",
        { href: n.attrs.href, rel: "noopener noreferrer" },
        0,
      ],
    },
    text_style: {
      attrs: {
        styleId: { default: null },
        fontFamily: { default: null },
        fontSize: { default: null },
        color: { default: null },
      },
      parseDOM: [
        {
          tag: "span[style],span[data-style]",
          getAttrs: (dom) => ({
            styleId: dom.getAttribute("data-style"),
            fontFamily: dom.style.fontFamily || null,
            fontSize: points(dom.style.fontSize),
            color: dom.style.color || null,
          }),
        },
      ],
      toDOM: (n) => [
        "span",
        {
          "data-style": n.attrs.styleId,
          style: styleDeclarations(n.attrs, "character"),
        },
        0,
      ],
    },
  },
});
let nodes = baseSchema.spec.nodes;
nodes = addListNodes(nodes, "paragraph block*", "block").append(
  tableNodes({
    tableGroup: "block",
    cellContent: "block+",
    cellAttributes: tableCellAttributes,
  }),
);
nodes = nodes.update("table", tableSpec(nodes.get("table")!));
nodes = nodes.update("table_row", rowSpec(nodes.get("table_row")!));
nodes = nodes.update('list_item',listItemMoveSpec(nodes.get('list_item')!));
for (const cell of ['table_cell','table_header']) nodes = nodes.update(cell, preciseCellSpec(nodes.get(cell)!));
nodes.forEach((name, spec) => {
  if (!["doc", "text", "hard_break"].includes(name))
    nodes = nodes.update(name, {
      ...spec,
      attrs: { ...spec.attrs, blockId: { default: null } },
    });
});
for (const name of ["ordered_list", "bullet_list"]) {
  const spec = nodes.get(name)!;
  const ordered = name === "ordered_list";
  const tag = ordered ? "ol" : "ul";
  const valid = (value: string) =>
    (ordered ? [...numberedMarkers] : [...bulletMarkers]).includes(
      value as never,
    )
      ? value
      : null;
  nodes = nodes.update(name, {
    ...spec,
    attrs: {
      ...spec.attrs,
      listStyle: { default: null },
      listTemplate: { default: null },
      order: { default: 1 },
      continuePrevious: { default: false },
      revisionMove: { default: null },
      revisionBlock: { default: null },
      revisionProperties: { default: null },
    },
    parseDOM: [
      {
        tag,
        getAttrs: (dom) => ({
          revisionMove: parseBlockMove(dom.getAttribute("data-revision-block-move")),
          revisionBlock: parseBlockChange(dom.getAttribute('data-revision-block')),
          revisionProperties: parseParagraphFormat(dom.getAttribute('data-revision-paragraph')),
          listTemplate: parseListTemplate(
            dom.getAttribute("data-list-template"),
          ),
          order: Number(
            dom.getAttribute(ordered ? "start" : "data-list-start") || 1,
          ),
          continuePrevious: dom.getAttribute("data-continue-list") === "true",
          listStyle: valid(
            dom.style.listStyleType ||
              (
                {
                  a: "lower-alpha",
                  A: "upper-alpha",
                  i: "lower-roman",
                  I: "upper-roman",
                  "1": "decimal",
                } as Record<string, string>
              )[dom.getAttribute("type") || ""] ||
              "",
          ),
        }),
      },
    ],
    toDOM: (node) => [
      tag,
      {
        "data-revision-block-move": node.attrs.revisionMove ? JSON.stringify(node.attrs.revisionMove) : null,
        "data-revision-block": node.attrs.revisionBlock ? JSON.stringify(node.attrs.revisionBlock) : null,
        "data-revision-block-kind": node.attrs.revisionBlock?.kind || null,
        "data-revision-paragraph": node.attrs.revisionProperties ? JSON.stringify(node.attrs.revisionProperties) : null,
        "data-revision-move-kind": node.attrs.revisionMove?.kind || null,
        "data-list-template": node.attrs.listTemplate
          ? JSON.stringify(node.attrs.listTemplate)
          : null,
        [ordered ? "start" : "data-list-start"]:
          ordered || node.attrs.listTemplate ? node.attrs.order : null,
        "data-continue-list": node.attrs.continuePrevious ? "true" : null,
        style: valid(node.attrs.listStyle)
          ? `list-style-type:${node.attrs.listStyle}`
          : null,
      },
      0,
    ],
  });
}
export const schema = new Schema({
  nodes,
  marks: baseSchema.spec.marks!.append({
    revision_insertion: revisionMarkSpec("insertion"),
    revision_deletion: revisionMarkSpec("deletion"),
    revision_format: revisionFormatSpec,
    strike: {
      parseDOM: [{ tag: "s" }, { tag: "del" }, { tag: "strike" }],
      toDOM: () => ["s", 0],
    },
    subscript: {
      excludes: "subscript superscript",
      parseDOM: [{ tag: "sub" }],
      toDOM: () => ["sub", 0],
    },
    superscript: {
      excludes: "subscript superscript",
      parseDOM: [{ tag: "sup" }],
      toDOM: () => ["sup", 0],
    },
    highlight: {
      attrs: { color: { default: "#f0dc8a" } },
      parseDOM: [
        {
          tag: "mark",
          getAttrs: (dom) => ({
            color: dom.style.backgroundColor || "#f0dc8a",
          }),
        },
      ],
      toDOM: (n) => ["mark", { style: "background:" + n.attrs.color }, 0],
    },
  }),
});

function normaliseDoc(input: DocNode): any {
  const aliases: Record<string, string> = {
    bulletList: "bullet_list",
    orderedList: "ordered_list",
    listItem: "list_item",
    hardBreak: "hard_break",
    codeBlock: "code_block",
    horizontalRule: "horizontal_rule",
    tableRow: "table_row",
    tableCell: "table_cell",
    tableHeader: "table_header",
    pageBreak: "page_break",
  };
  const marks: Record<string, string> = {
    bold: "strong",
    italic: "em",
    textStyle: "text_style",
    s: "strike",
    sub: "subscript",
    sup: "superscript",
  };
  let content = input.content?.map(normaliseDoc);
  if (content && ['paragraph','heading','code_block','codeBlock'].includes(input.type)) {
    const wrapped = (node:any) => ['inline_image','text_box'].includes(node.type) && ['left','right'].includes(node.attrs?.wrap);
    content = [...content.filter(wrapped), ...content.filter(node=>!wrapped(node))];
  }
  return {
    ...input,
    type: aliases[input.type] || input.type,
    marks: input.marks?.map((m) => ({ ...m, type: marks[m.type] || m.type })),
    content,
  };
}
export function parseEditorDocument(input: DocNode): {
  document: PMNode | null;
  error: string | null;
} {
  try {
    const normalised = normaliseDoc(input);
    const validateAttributes = (node: DocNode) => {
      if(node.type === "equation") validateEquation(node);
      if(node.type === "shape") {shapeProperties(node.attrs||{});if(node.content?.length||node.marks?.length)throw new Error("A shape has no text content or character formatting.");}
      if(["form_field","form_block"].includes(node.type)) validateFormField(node);
      if(node.type === "text_box") { textBoxProperties(node.attrs||{});if(!validTextBoxContent(node.content))throw new Error("Text boxes contain formatted text and line breaks."); }
      if (['image','inline_image'].includes(node.type)) {
        const wrapping=imageWrapping(node.attrs||{});
        if(node.type==='image'&&wrapping.side!=='none')throw new Error('Wrapped pictures must be anchored inside a paragraph.');
      }
      if(node.type==='document_note'){
        if(!validDocumentNote(node.attrs))throw new Error('Invalid note. Notes require formatted paragraphs.');
        validateAttributes(node.attrs.body);schema.nodeFromJSON(node.attrs.body).check();
      }
      if(node.type==='index_entry'&&!validIndexEntry(node.attrs))throw new Error('Invalid index entry.');
      if(node.type==='index_reference'&&!validIndexReference(node.attrs))throw new Error('Invalid index reference.');
      if (
        node.type === "table_of_contents" &&
        !validContentsOptions(
          node.attrs as import("./documentContents").ContentsOptions,
        )
      )
        throw new Error("Invalid table of contents settings.");
      if (node.attrs?.revisionProperties) {
        if (!validParagraphFormatLog(node.attrs.revisionProperties))
          throw new Error("Invalid paragraph revision.");
        const log = node.attrs.revisionProperties as ParagraphFormatLog;
        if((['table','table_row','table_cell','table_header'].includes(node.type)||['table','table_row','table_cell','table_header'].includes(log.base.type))&&node.type!==log.base.type)
          throw new Error('Cell formatting revisions must retain their cell type.');
        if(['ordered_list','bullet_list'].includes(node.type)!==['ordered_list','bullet_list'].includes(log.base.type))
          throw new Error('List formatting revisions must retain their item containers.');
        [log.base, ...log.records.flatMap((r) => [r.before, r.after])].forEach(
          (p) => validateAttributes(p),
        );
      }
      if (node.type === "revision_break") {
        if (!validRevisionBreak(node.attrs))
          throw new Error("Invalid paragraph revision.");
        if (node.attrs?.kind === "deletion")
          validateAttributes({
            type: node.attrs.rightType as string,
            attrs: node.attrs.rightAttrs as Record<string, any>,
          });
      }
      if (node.attrs && !validHyphenation(node.attrs))
        throw new Error("Invalid paragraph language or hyphenation.");
      if (
        node.attrs?.justificationMode != null &&
        (!["paragraph", "heading"].includes(node.type) ||
          !isJustificationMode(node.attrs.justificationMode))
      )
        throw new Error("Invalid paragraph justification mode.");
      if(node.attrs?.suppressLineNumbers!=null&&typeof node.attrs.suppressLineNumbers!=='boolean')throw new Error('Invalid paragraph line-number setting.');
      if (node.attrs?.tabStops != null && !validTabStops(node.attrs.tabStops))
        throw new Error("Invalid paragraph tab stops.");
      if (
        node.attrs?.listTemplate != null &&
        !validListTemplate(node.attrs.listTemplate)
      )
        throw new Error("Invalid list template.");
      if (
        node.type === "section_break" &&
        !validSection({ kind: "nextPage", page: {}, ...node.attrs })
      )
        throw new Error("Invalid section settings.");
      if(node.type==='citation'&&!validCitationItems(node.attrs?.items))throw new Error('Invalid citation sources.');
      if(node.type==='bibliography'&&!validBibliography(node.attrs))throw new Error('Invalid bibliography.');
      const supported = schema.nodes[node.type]?.spec.attrs || {};
      if (
        node.attrs?.headingNumbered != null &&
        typeof node.attrs.headingNumbered !== "boolean"
      )
        throw new Error("Invalid heading numbering.");
      if (
        node.attrs?.headingStart != null &&
        (!Number.isInteger(node.attrs.headingStart) ||
          node.attrs.headingStart < 1 ||
          node.attrs.headingStart > 100000)
      )
        throw new Error("Invalid heading restart.");
      if (
        node.type === "table_row" &&
        node.attrs?.allowSplit != null &&
        typeof node.attrs.allowSplit !== "boolean"
      )
        throw new Error("Invalid row break setting.");
      for (const key of Object.keys(node.attrs || {})) {
        if (!(key in supported))
          throw new Error(`Unsupported ${node.type} attribute: ${key}`);
      }
      for (const mark of node.marks || []) {
        if (isRevisionMark(mark.type) && !validRevisionStamp(mark.attrs))
          throw new Error("Invalid revision.");
        if (mark.type === "revision_format" && !validFormatLog(mark.attrs))
          throw new Error("Invalid formatting revision.");
        const supportedMark = schema.marks[mark.type]?.spec.attrs || {};
        for (const key of Object.keys(mark.attrs || {})) {
          if (!(key in supportedMark))
            throw new Error(`Unsupported ${mark.type} attribute: ${key}`);
        }
      }
      node.content?.forEach(validateAttributes);
    };
    validateAttributes(normalised);
    const document = normaliseListOrders(schema.nodeFromJSON(normalised));
    document.check();
    validateReviewMoves(document);
    if (outlineListLayout(document).tooDeep)
      throw new Error("Outline lists support up to nine levels.");
    return { document, error: null };
  } catch {
    return {
      document: null,
      error:
        "This draft contains a structure Alder cannot edit yet. The original source is preserved and can be exported.",
    };
  }
}
// Project document roots are immutable. Keep parsed models only while their
// source is owned by an open document/history; this cache retains no view/DOM.
const preparedDocuments = new WeakMap<DocNode, PMNode>();
export function preparedEditorDocument(input: DocNode) {
  const previous=preparedDocuments.get(input);
  if(previous)return {document:previous,error:null};
  const parsed=parseEditorDocument(input);
  if(parsed.document)preparedDocuments.set(input,parsed.document);
  return parsed;
}
export function namedStyleTransaction(
  state: EditorState,
  id: string,
  kind: StyleKind = "paragraph",
) {
  const tr = state.tr,
    { from, to, empty } = state.selection;
  if (kind === "paragraph") {
    state.doc.nodesBetween(from, to, (node, position) => {
      if (node.isTextblock)
        tr.setNodeMarkup(position, undefined, {
          ...node.attrs,
          styleId: id || null,
        });
    });
  } else {
    const type = schema.marks.text_style;
    const attributes = (
      marks: readonly import("prosemirror-model").Mark[],
    ) => ({ ...type.isInSet(marks)?.attrs, styleId: id || null });
    const hasValues = (values: Record<string, unknown>) =>
      Object.values(values).some(
        (value) => value !== undefined && value !== null && value !== "",
      );
    if (empty) {
      const values = attributes(
        state.storedMarks || state.selection.$from.marks(),
      );
      if (hasValues(values)) tr.addStoredMark(type.create(values));
      else tr.removeStoredMark(type);
    } else
      state.doc.nodesBetween(from, to, (node, position) => {
        if (!node.isInline) return;
        const values = attributes(node.marks),
          start = Math.max(from, position),
          end = Math.min(to, position + node.nodeSize);
        if (start >= end) return;
        if (hasValues(values)) tr.addMark(start, end, type.create(values));
        else tr.removeMark(start, end, type);
      });
  }
  return tr;
}
export type EditorHandle = {
  runMenuCommand: (label: string) => boolean;
  canRunMenuCommand: (label: string) => boolean;
  menuCommandChecked: (label:string) => boolean | "mixed" | undefined;
  isLayoutReady: () => boolean;
  getPagePublication: (chapters?: readonly ChapterBlocks[]) => PagePublication;
  getIdentity: () => string;
  navigateHeading: (id: string) => void;
  navigateBookmark: (id: string) => void;
  openComment: (id: string) => void;
  navigateReference: (id: string) => void;
  accessibilityTarget:(id:string,noteId?:string)=>void;
  moveHeading: (source: string, target: string, after: boolean) => void;
  getFormatting: () => StyleProperties | null;
  format: (name: string) => void;
  paragraph: () => void;
  replaceMatches: (
    matches: TextMatch[],
    replacement: string,
    expectedText: string,
  ) => void;
  getDocumentPosition: () => { top: number; left: number; offset: number };
  restoreDocumentPosition: (position: {
    top: number;
    left: number;
    offset: number;
  }) => void;
  getSpeechText: (
    start: number,
    end: number,
    readReferences: boolean,
  ) => SpeechText;
  setReadingRange: (range: ReadingRange | null) => void;
  pageAtTextOffset: (offset: number, note?: ReadingRange['note']) => number | null;
  moveUnit: (unit: ArrangementUnit, destination: number) => void;
  getText: () => string;
  replaceAll: (find: string, replacement: string) => void;
  getSelectionOffsets: () => { start: number; end: number };
  hasFocus?: () => boolean;
  insertDocument: (document: DocNode) => void;
  navigatePage: (page: number) => void;
  movePage: (from: number, to: number) => void;
  insert: (text: string) => void;
  replace: (text: string) => void;
  replaceRange: (start: number, end: number, text: string) => void;
  applyProofreading: (edits: ProofreadingEdit[], expectedText: string, revision?: boolean) => void;
  selectRange: (start: number, end: number) => void;
  selectReviewRange:(from:number,to:number)=>void;
  image: (src: string, assetId: string, alt: string) => void;
  field: (kind: DocumentField, text: string, mergeKey?: string) => void;
  prepareField: (
    kind: DocumentField,
    text: string,
  ) => {
    document: DocNode;
    fieldId: string;
    apply: (text: string) => boolean;
  } | null;
  contents: (document: DocNode) => void;
  citationSelection: () => DocNode | undefined;
  prepareCitation: (node: DocNode) => {document:DocNode; nodeId:string; apply:(document:DocNode,commit?:(document:DocNode,text:string)=>void)=>boolean} | null;
  prepareContents: (
    document: DocNode,
  ) => { document: DocNode; apply: (node: DocNode,commit?:(document:DocNode,text:string)=>void,fullDocument?:DocNode) => boolean } | null;
  resolvePageReferences: () => PageReferenceValues & { changed: boolean };
  link: (text: string, url: string) => void;
  reference: (
    targetId: string,
    text: string,
    format?: import("./documentReferences").ReferenceFormat,
  ) => void;
  style: (id: string, kind?: StyleKind) => void;
  focus: () => void;
  getSelection: () => string;
};
type Props = {
  fileType?: import("./documentCapabilities").EditorFileType;
  onTextStatus?: (value: string) => void;
  onFind?: () => void;
  textFile?: {
    encoding?: string;
    bom?: boolean;
    eol?: string;
    convertEol?: boolean;
    [key: string]: unknown;
  };
  onTextFile?: (value: NonNullable<Props["textFile"]>) => void;
  language?: string;
  review?: ReviewPreferences;
  onReviewPreferences?: (preferences: ReviewPreferences) => void;
  reviewBook?:{chapterId:string;sources:import('./bookReview').BookReviewSnapshot[];onResolve:(sources:import('./bookReview').BookReviewSnapshot[],ids:ReadonlySet<string>,decision:'accept'|'reject')=>void;onGo:(id:string,from:number,to:number)=>void};
  captionStarts?: Record<CaptionLabel, number>;
  label?: string;
  toolbarContent?: ReactNode;
  onToggleSpeech?: () => void;
  rawMode?: boolean;
  onToggleRaw?: () => void;
  rawDisabled?: boolean;
  pageLayout?: PageLayout;
  continuousLayout?: { zoom: number; lineHeight: number };
  onBasePageSettings?: (patch: import("./pageGeometry").PageSettings) => void;
  onDocumentPageSettings?: (patch: import("./pageGeometry").PageSettings) => void;
  onBaseRunningMatter?: (patch: import("./runningMatter").RunningMatter) => void;
  defaultTabStopPt?: number;
  layoutVisible?: boolean;
  capturePages?: boolean;
  onPageSnapshots?: (pages: string[]) => void;
  persistentCaret?: boolean;
  onPages?: (pages: FlowPage[]) => void;
  onVisiblePage?: (page: number) => void;
  onFocus?: () => void;
  readingRange?: { start: number; end: number } | null;
  document: DocNode;
  identity: string;
  projectId: string;
  assets: Project["assets"];
  headingStarts?: number[];
  onChange: (document: DocNode, text: string, settings?: {defaultTabStopPt: number}) => void;
  onSelection: (
    word: string,
    selection: string,
    range?: { from: number; to: number },
  ) => void;
  annotations?: Annotation[];
  annotationText?: string;
  suppressChecks?: boolean;
  caseScope?: "selection" | "document";
  showStructure: boolean;
  onToggleStructure: () => void;
  onImage: () => void;
  onCollectImage?: (file:File)=>Promise<Project["assets"][number]>;
  onLink: () => void;
  onComplete?: () => void;
  onHistory?: (type: "undo" | "redo") => void;
  fontFamily?: string;
  fontSize?: number;
  styles?: Project["styles"];
};
/** Decoration refreshes must not overwrite a native cursor move that arrived
 * before ProseMirror's asynchronous selectionchange observer. */
export function refreshEditorDecorations(
  v: EditorView,
  redraw = true,
  departing = false,
) {
  const live = v.dom.ownerDocument.getSelection();
  if (
    (departing || v.hasFocus()) &&
    live?.anchorNode &&
    live.focusNode &&
    v.dom.contains(live.anchorNode) &&
    v.dom.contains(live.focusNode) &&
    // Atom/cell selections may have a collapsed native range. Their structured
    // selection belongs to ProseMirror, not a reconstructed text caret.
    v.state.selection instanceof TextSelection
  ) {
    try {
      const selection = TextSelection.between(
        v.state.doc.resolve(v.posAtDOM(live.anchorNode, live.anchorOffset)),
        v.state.doc.resolve(v.posAtDOM(live.focusNode, live.focusOffset)),
      );
      if (!selection.eq(v.state.selection)) {
        v.dispatch(v.state.tr.setSelection(selection));
        return;
      }
    } catch {
      /* A pending DOM edit is reconciled by ProseMirror's observer. */
    }
  }
  if (redraw) v.updateState(v.state);
}

export default forwardRef<EditorHandle, Props>(function Editor(props, ref) {
  // The narration presentation guard is shared by Write and Sandbox.
  const showStructure = props.showStructure && !props.suppressChecks;
  const undo: import("prosemirror-state").Command = (state, dispatch) =>
    projectHistoryCommand(props.projectId, "undo", !!dispatch) ??
    localUndo(state, dispatch);
  const redo: import("prosemirror-state").Command = (state, dispatch) =>
    projectHistoryCommand(props.projectId, "redo", !!dispatch) ??
    localRedo(state, dispatch);
  const editorScope = useId();
  const [reviewDialog, setReviewDialog] = useState<{
    doc: PMNode;
    identity: string;
    selection: { from: number; to: number };
    book?:{currentId:string;sources:{id:string;title:string;document:DocNode;doc:PMNode}[]};
  } | null>(null);
  const reviewGroup = useRef<{
    stamp: import("./trackedChanges").RevisionStamp;
    at: number;
    doc: PMNode;
    head: number;
    kind: string;
  } | null>(null);
  const showReview = () => {
    const v = editableView();
    if (v)
      setReviewDialog({
        doc: v.state.doc,
        identity: latest.current.identity,
        selection: { from: v.state.selection.from, to: v.state.selection.to },
        ...(latest.current.reviewBook?{book:{currentId:latest.current.reviewBook.chapterId,sources:latest.current.reviewBook.sources.map(s=>{const parsed=s.id===latest.current.reviewBook!.chapterId?v.state.doc:parseEditorDocument(s.document).document;if(!parsed)throw Error('A chapter cannot be reviewed. Reopen the book.');return {...s,document:s.id===latest.current.reviewBook!.chapterId?v.state.doc.toJSON():s.document,doc:parsed};})}}:{}),
      });
  };
  const [commentsDialog, setCommentsDialog] = useState<{
    doc: PMNode;
    identity: string;
    initial?: string;
  } | null>(null);
  const showComments = (initial?: string) => {
    const v = editableView();
    if (v)
      setCommentsDialog({
        doc: v.state.doc,
        identity: latest.current.identity,
        initial,
      });
  };
  const writing = !!(props.pageLayout || props.continuousLayout);
  const [ruler] = useRuler(writing, writing ? "write" : "sandbox");
  const [verticalRuler] = useVerticalRuler();
  const [pageSetup,setPageSetup] = useState<{position:number;doc:PMNode;initial:import("./pageGeometry").PageSettings}|null>(null);
  const [indexDialog,setIndexDialog]=useState<{doc:PMNode;identity:string;selection:string}|null>(null);
  const [notesDialog,setNotesDialog]=useState<{doc:PMNode;identity:string;id?:string}|null>(null);
  const showNotes=(id?:string)=>{const v=editableView();if(v&&!latest.current.rawMode){const references=noteReferenceNumbers(v.state.doc),note=id?references.find(note=>note.id===id):references.find(note=>note.pos===v.state.selection.from||note.pos+1===v.state.selection.from);setNotesDialog({doc:v.state.doc,identity:latest.current.identity,id:note?.targetId||id});}};
  const [paragraphDialog, setParagraphDialog] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [tableDialog, setTableDialog] = useState(false);
  const [paragraphTabFocus, setParagraphTabFocus] = useState(false);
  const [captionDialog, setCaptionDialog] = useState<{
    id: string;
    label: CaptionLabel;
    identity: string;
  } | null>(null);
  const [bookmarkDialog, setBookmarkDialog] = useState<{
    doc: PMNode;
    identity: string | undefined;
    items: ReturnType<typeof documentBookmarks>;
  } | null>(null);
  const [symbolDialog, setSymbolDialog] = useState<{
    doc: PMNode;
    identity: string;
    selection: EditorState["selection"];
    marks: EditorState["storedMarks"];
  } | null>(null);
  const showSymbol = () => {
    const v = editableView();
    if (!v) return;
    refreshEditorDecorations(v, false);
    setSymbolDialog({ doc: v.state.doc, identity: latest.current.identity,
      selection: v.state.selection, marks: v.state.storedMarks });
  };
  const [shapeDialog,setShapeDialog] = useState<{doc:PMNode;identity:string;attrs:Record<string,unknown>;id?:string}|null>(null);
  const showShape=(id?:string)=>{const v=editableView();if(!v)return;let attrs:Record<string,unknown>={};if(id)v.state.doc.descendants(n=>{if(n.type.name==="shape"&&n.attrs.blockId===id)attrs=n.attrs;});setShapeDialog({doc:v.state.doc,identity:latest.current.identity,attrs,id});};
  const [equationDialog,setEquationDialog] = useState<{doc:PMNode;identity:string;node:DocNode;id?:string}|null>(null);
  const showEquation=(id?:string)=>{const v=editableView();if(!v)return;let node:DocNode={type:"equation"};if(id)v.state.doc.descendants(n=>{if(n.type.name==="equation"&&n.attrs.blockId===id)node=n.toJSON();});setEquationDialog({doc:v.state.doc,identity:latest.current.identity,node,id});};
  const [formDialog,setFormDialog] = useState<{doc:PMNode;identity:string;node:DocNode;id?:string}|null>(null);
  const showFormField=(id?:string)=>{const v=editableView();if(!v)return;let node:DocNode={type:"form_field"};if(id)v.state.doc.descendants(n=>{if(["form_field","form_block"].includes(n.type.name)&&n.attrs.blockId===id)node=n.toJSON();});setFormDialog({doc:v.state.doc,identity:latest.current.identity,node,id});};
  const [textBoxDialog,setTextBoxDialog] = useState<{doc:PMNode;identity:string;node:DocNode;id?:string}|null>(null);
  const showTextBox=(id?:string)=>{const v=editableView();if(!v)return;let node:DocNode={type:"text_box"};if(id)v.state.doc.descendants(n=>{if(n.type.name==="text_box"&&n.attrs.blockId===id)node=n.toJSON();});setTextBoxDialog({doc:v.state.doc,identity:latest.current.identity,node,id});};
  const [imageDialog, setImageDialog] = useState<Record<string, any> | null>(
    null,
  );
  const [tableProperties, setTablePropertiesDialog] = useState<{
    initial: NonNullable<ReturnType<typeof selectedTableProperties>>;
    doc: PMNode;
    selection: EditorState["selection"];
  } | null>(null);
  const [listDialog, setListDialog] = useState<{
    ordered: boolean;
    continuePrevious: boolean;
    document: PMNode;
    identity: string;
    order: number;
    listStyle: string;
    index: number;
    template: ListTemplate | null;
    outlineLevel: number;
    outlineOrder: number;
    outlineContinuation: boolean;
    nestedOrdinary: boolean;
  } | null>(null);
  const [colourDialog, setColourDialog] = useState(false);
  const directReadingRange = useRef<
    ReadingRange | null | undefined
  >(undefined);
  const [caseMode, setCaseMode] = useState<CaseMode>("free");
  const inputCase = useRef<CaseMode>("free");
  const typingPreferences = useTypingPreferences();
  const typingPreferencesRef = useRef(typingPreferences);
  typingPreferencesRef.current = typingPreferences;
  inputCase.current = caseMode;
  const spellcheckKey =
    props.caseScope === "document"
      ? "alder.sandboxSpellcheck"
      : "alder.writeSpellcheck";
  const [spellcheckValue, setSpellcheck] = useStoredPreference(
    spellcheckKey,
    "true",
  );
  const spellcheck = spellcheckValue !== "false";
  const visibleAnnotations = useMemo(
    () => (spellcheck && !props.suppressChecks ? props.annotations || [] : []),
    [props.annotations, spellcheck, props.suppressChecks],
  );
  const namedStyles = useMemo(() => {
    try {
      return { css: styleSheet(props.styles || [], editorScope), error: "" };
    } catch (error) {
      return { css: "", error: (error as Error).message };
    }
  }, [props.styles, editorScope]);
  const host = useRef<HTMLDivElement>(null),
    view = useRef<EditorView | null>(null),
    latest = useRef(props),
    lastDocument = useRef<DocNode | null>(null);
  const selection = useRef<{ from: number; to: number; text: string } | null>(
      null,
    ),
    decos = useRef<Annotation[]>([]),
    annotationSource = useRef<string | null>(null),
    blocked = useRef(false);
  const restoredEditorSession = useRef(false);
  const positionInteracted = useRef(false);
  const [parseError, setParseError] = useState<string | null>(null),
    [rangeWarning, setRangeWarning] = useState("");
  const [, tick] = useState(0);
  const [documentVersion, documentTick] = useState(0);
  const pageDecorations = useRef(DecorationSet.empty);
  const measuredPages = useRef<FlowPage[]>([]);
  const pageFlowTask = useRef<{finish:()=>boolean;cancel:()=>void;pending:boolean}|null>(null);
  const lastPageMeasurement = useRef<{
    doc: PMNode;
    key: string;
    layout: string;
    flowKey: string;
    displayScale: number;
  } | null>(null);
  const [sectionDialog, setSectionDialog] = useState<{
    initial: SectionSettings;
    doc: PMNode;
    selection: Selection;
    pos: number | null;
  } | null>(null);
  const canvasWidth = props.pageLayout
    ? documentCanvasWidth(view.current?.state.doc, props.pageLayout)
    : 0;
  const [sheetPages, setSheetPages] = useState<FlowPage[]>([]);
  const [flowHeaders, setFlowHeaders] = useState<string[]>([]);
  const [pageInset, setPageInset] = useState(0);
  const [pageDisplayScale, setPageDisplayScale] = useState(1);
  const pageDisplayScaleRef = useRef(1);
  const [pageFontVersion, setPageFontVersion] = useState(0);
  const imageStories = useMemo(()=>[
    ...noteBodies(props.document),
    ...runningImageStories(props.pageLayout?.runningMatter),
    ...(props.document.content || []).flatMap((node) =>
      runningImageStories(node.attrs?.runningMatter),
    ),
  ],[props.document,props.pageLayout?.runningMatter]);
  const imageStorySignature = useMemo(()=>JSON.stringify(imageStories),[imageStories]);
  useEffect(() => {
    let active = true;
    const before = runningImageVersion;
    prepareRunningImages(imageStories)
      .then(() => {
        if (active && before !== runningImageVersion)
          window.dispatchEvent(new Event("alder-running-images"));
      })
      .catch((error) => {
        if (active) setRangeWarning(error.message);
      });
    return () => {
      active = false;
    };
  }, [imageStorySignature]);
  const formatting = view.current
    ? selectionFormatting(view.current.state, props.styles, {
        fontFamily: props.fontFamily || DOCUMENT_FONT,
        fontSize: editorFontPoints(props.fontSize),
      })
    : null;
  const currentFont = formatting
    ? formatting.fontFamily
    : props.fontFamily || DOCUMENT_FONT;
  const fontCatalogue = useFontCatalogue(currentFont);
  const installedFonts = fontCatalogue.families;
  useEffect(() => {
    if (!fontCatalogue.catalogue) return;
    const families = new Set<string>([props.fontFamily || DOCUMENT_FONT]);
    for (const style of props.styles || [])
      if (style.fontFamily) families.add(style.fontFamily);
    const visit = (node: DocNode) => {
      if (node.attrs?.fontFamily) families.add(String(node.attrs.fontFamily));
      for (const mark of node.marks || [])
        if (mark.attrs?.fontFamily) families.add(String(mark.attrs.fontFamily));
      for (const child of node.content || []) visit(child);
      if (node.type === 'document_note') visit(node.attrs!.body);
    };
    visit(props.document);
    for (const family of families)
      if (!fontIsAvailable(family, fontCatalogue.catalogue))
        void loadDocumentFont(family).catch(() => {});
  }, [props.document, props.styles, props.fontFamily, fontCatalogue.catalogue]);
  latest.current = props;
  decos.current = visibleAnnotations;
  const command = (cmd: import("prosemirror-state").Command) => {
    if (view.current && !blocked.current) {
      refreshEditorDecorations(view.current);
      cmd(view.current.state, view.current.dispatch, view.current);
      view.current.focus();
    }
  };
  const editableView = () => (blocked.current ? null : view.current);
  const changePageSettings = (position:number, patch:import("./pageGeometry").PageSettings) => {
    const v=editableView();if(!v)return;
    let source:number|null=null;
    v.state.doc.forEach((node,pos)=>{if(pos<=position&&node.type.name==="section_break")source=pos;});
    if(source==null)latest.current.onBasePageSettings?.(patch);
    else {
      const node=v.state.doc.nodeAt(source)!;
      const tr=closeHistory(v.state.tr).setNodeMarkup(source,undefined,{...node.attrs,page:{...node.attrs.page,...patch}});
      v.dispatch(tr);v.dispatch(closeHistory(v.state.tr));
    }
  };
  const showPageSetup = (position=view.current?.state.selection.from||0) => {
    const v=editableView(),base=latest.current.pageLayout;if(!v||!base)return;
    let active=base;
    v.state.doc.forEach((node,pos)=>{if(pos<=position&&node.type.name==="section_break")active=sectionLayout(base,node.attrs.page);});
    setPageSetup({position,doc:v.state.doc,initial:settingsForLayout(active)});
  };
  const changeRunningDistances = (position:number, patch:import("./runningMatter").RunningMatter) => {
    const v=editableView();if(!v)return;
    let source:number|null=null;
    v.state.doc.forEach((node,pos)=>{if(pos<=position&&node.type.name==="section_break")source=pos;});
    if(source==null)latest.current.onBaseRunningMatter?.(patch);
    else {
      const node=v.state.doc.nodeAt(source)!;
      v.dispatch(closeHistory(v.state.tr).setNodeMarkup(source,undefined,{...node.attrs,runningMatter:{...node.attrs.runningMatter,...patch}}));
      v.dispatch(closeHistory(v.state.tr));
    }
  };
  const rulerProperties = (position:number, part?:import("./runningMatter").StoryPart, variant?:import("./runningMatter").StoryVariant) => {
    if(!part){showPageSetup(position);return;}
    let sectionId=latest.current.pageLayout?.runningSectionId;
    view.current?.state.doc.forEach((node,pos)=>{if(pos<=position&&node.type.name==="section_break")sectionId=node.attrs.blockId;});
    window.dispatchEvent(new CustomEvent("alder-running-matter",{detail:{projectId:latest.current.projectId,sectionId,part,variant}}));
  };
  const runFormat = (name: string) => {
    const v = editableView();
    if (v) command(formattingCommands(v.state)[name].command);
  };
  const showParagraph = () => {
    setParagraphTabFocus(false);
    const v = editableView();
    if (v)
      setParagraphDialog(
        selectionFormatting(v.state, latest.current.styles).paragraph,
      );
  };
  const copyFormat = () => {
    const v = editableView();
    if (!v || latest.current.rawMode) return false;
    refreshEditorDecorations(v);
    const copied = copyFormatting(v.state, latest.current.styles, {
      fontFamily: latest.current.fontFamily || DOCUMENT_FONT,
      fontSize: editorFontPoints(latest.current.fontSize),
      lineHeight: latest.current.pageLayout?.lineHeight || 1.7,
    });
    if (copied) {
      window.dispatchEvent(new Event("alder-authoring-state"));
      setRangeWarning(
        "Formatting copied. Paste formatting applies it to selected text; a whole paragraph or caret also receives paragraph formatting.",
      );
      v.focus();
    }
    return copied;
  };
  const tableCommands = [
    { label: "Insert row above", command: insertTableRows(-1) },
    { label: "Insert row below", command: insertTableRows(1) },
    { label: "Insert column left", command: addColumnBefore },
    { label: "Insert column right", command: addColumnAfter },
    { label: "Delete row", command: deleteRow },
    { label: "Delete column", command: deleteColumn },
    { label: "Merge cells", command: mergeCells },
    { label: "Split cell", command: splitCell },
    { label: "Toggle header row", command: toggleHeaderRow },
    { label: "Move rows up", command: moveTableRows(-1) },
    { label: "Move rows down", command: moveTableRows(1) },
    { label: "Split table before this row", command: splitTable },
    { label: "Join with previous table", command: joinTable(-1) },
    { label: "Join with next table", command: joinTable(1) },
    { label: "Sort by this column, ascending", command: sortTableRows(1, props.language) },
    { label: "Sort by this column, descending", command: sortTableRows(-1, props.language) },
    { label: "Convert table to text", command: tableToText() },
    { label: "Delete table", command: deleteTable },
  ];
  useEffect(() => {
    window.dispatchEvent(new Event("alder-authoring-state"));
  }, [JSON.stringify(formatting), documentVersion, props.rawMode, props.identity]);
  const formatActions = (): { context?: boolean; label: string; disabled?: boolean; checked?:boolean|"mixed"; run: () => unknown }[] => {
    const v = editableView();
    if (!v || latest.current.rawMode) return [];
    const documentEditor = !!(latest.current.pageLayout || latest.current.continuousLayout);
    const commands = formattingCommands(v.state);
    const menuFormatting = selectionFormatting(v.state, latest.current.styles);
    return [
      ...(latest.current.pageLayout ? [{label:"Page setup…",run:()=>showPageSetup()}] : []),
      {label:"Tabs…",run:()=>{showParagraph();setParagraphTabFocus(true);}},
      ...(captionObject(v.state)
        ? [
            {
              context: true, label: "Insert caption…",
              run: () => {
                const target = captionObject(v.state)!;
                setCaptionDialog({
                  id: target.id,
                  label: target.label,
                  identity: latest.current.identity,
                });
              },
            },
          ]
        : []),
      ...(v.state.selection instanceof NodeSelection && v.state.selection.node.type.name === "shape" ? [{context: true, label:"Shape properties…",run:()=>showShape((v.state.selection as NodeSelection).node.attrs.blockId)}] : []),
      ...(v.state.selection instanceof NodeSelection && v.state.selection.node.type.name === "equation" ? [{context: true, label:"Equation properties…",run:()=>showEquation((v.state.selection as NodeSelection).node.attrs.blockId)}] : []),
      ...(v.state.selection instanceof NodeSelection && ["form_field","form_block"].includes(v.state.selection.node.type.name) ? [{context: true, label:"Form field properties…",run:()=>showFormField((v.state.selection as NodeSelection).node.attrs.blockId)}] : []),
      ...(v.state.selection instanceof NodeSelection && v.state.selection.node.type.name === "text_box" ? [{context: true, label:"Text box properties…",run:()=>showTextBox((v.state.selection as NodeSelection).node.attrs.blockId)}] : []),
      ...(selectedImage(v.state)
        ? [
            {
              context: true, label: "Image properties…",
              run: () =>
                setImageDialog({
                  ...selectedImage(v.state)!.node.attrs,
                  placement: selectedImage(v.state)!.node.isInline
                    ? "inline"
                    : "block",
                }),
            },
          ]
        : []),
      { context: true, label: "Paragraph…", run: showParagraph },
      { label: "Comments…", run: () => showComments() },
      { label: "Review changes…", run: showReview },
      {label:'Check accessibility…',run:()=>window.dispatchEvent(new CustomEvent('alder-accessibility-check',{detail:{identity:latest.current.identity,document:v.state.doc.toJSON()}}))},
      ...(latest.current.label === "Chapter text editor"
        ? [
            {
              label: selectedContents(v.state)
                ? "Table of contents…"
                : "Insert table of contents…",
              run: () =>
                window.dispatchEvent(
                  new CustomEvent("alder-contents-dialog", {
                    detail: {
                      identity: latest.current.identity,
                      node: selectedContents(v.state)?.toJSON(),
                    },
                  }),
                ),
            },
          ]
        : []),
      {
        label: "Insert field…",
        run: () =>
          window.dispatchEvent(
            new CustomEvent("alder-field-dialog", {
              detail: { identity: latest.current.identity },
            }),
          ),
      },
      ...(latest.current.pageLayout ? [{label: "Mail merge…", run: () => window.dispatchEvent(new CustomEvent("alder-mail-merge", {detail:{identity:latest.current.identity}}))}] : []),
      ...(latest.current.pageLayout ? [{label: "Compare documents…", run: () => window.dispatchEvent(new CustomEvent("alder-compare-documents", {detail:{identity:latest.current.identity}}))}] : []),
      ...(latest.current.pageLayout ? [{label: "Combine reviewed copies…", run: () => window.dispatchEvent(new CustomEvent("alder-compare-documents", {detail:{identity:latest.current.identity,mode:'combine'}}))}] : []),
      ...(selectedList(v.state)
        ? [
            ...([-1,1] as const).map(direction=>({context: true, label:direction<0?'Move items up':'Move items down',disabled:!moveListItems(direction)(v.state),run:()=>command(moveListItems(direction))})),
            ...([-1,1] as const).map(direction=>({context: true, label:direction<0?'Insert item before':'Insert item after',run:()=>command(insertListItem(direction))})),
            {context: true, label:'Delete items',disabled:!deleteListItems(v.state),run:()=>command(deleteListItems)},
            {
              context: true, label: "List…",
              run: () => {
                const current = selectedList(v.state);
                const outline = selectedOutlineList(v.state);
                if (current)
                  setListDialog({
                    ordered: current.node.type.name === "ordered_list",
                    order: current.node.attrs.order || 1,
                    continuePrevious: !!current.node.attrs.continuePrevious,
                    document: v.state.doc,
                    identity: latest.current.identity,
                    listStyle:
                      current.node.attrs.listStyle ||
                      (current.node.type.name === "ordered_list"
                        ? "decimal"
                        : "disc"),
                    index: current.index,
                    template: outline?.node.attrs.listTemplate || null,
                    outlineLevel: outline?.level || 0,
                    outlineOrder: outline?.node.attrs.order || 1,
                    outlineContinuation: !!outline?.node.attrs.continuePrevious,
                    nestedOrdinary: !outline?.node.attrs.listTemplate && outline?.pos !== current.position,
                  });
              },
            },
          ]
        : []),
      { label: "Text colour…", run: () => setColourDialog(true) },
      { label: "Copy formatting", run: copyFormat },
      {
        label: "Paste formatting",
        disabled: !hasCopiedFormatting() || !pasteFormatting()(v.state),
        run: () => command(pasteFormatting()),
      },
      ...(
        [
          ["source", "Paste keeping formatting"],
          ["destination", "Paste matching destination"],
          ["plain", "Paste plain text"],
        ] as const
      ).map(([mode, label]) => ({ label, run: () => void paste(mode) })),
      ...[
        "strong",
        "em",
        "underline",
        "left",
        "center",
        "right",
        "justify",
        "bullets",
        "numbers",
        "strike",
        "subscript",
        "superscript",
        "highlight",
        "clear",
        "resetParagraph",
      ].map((name) => ({
        label: commands[name].label,
        disabled: !commands[name].command(v.state),
        checked: Object.hasOwn(menuFormatting.marks,name) ? menuFormatting.marks[name] : undefined,
        run: () => runFormat(name),
      })),
      {
        label: "Block quote",
        run: () => command(wrapIn(schema.nodes.blockquote)),
      },
      {
        label: "Insert image…",
        run: () => latest.current.onImage(),
      },
      { label: "Insert symbol…", run: showSymbol },
      { label: "Insert equation…", run: () => showEquation() },
      { label: "Insert shape…", run: () => showShape() },
      { label: "Insert form field…", run: () => showFormField() },
      { label: "Insert text box…", run: () => showTextBox() },
      { label: "Insert table…", run: () => setTableDialog(true) },
      {
        label: "Insert cross-reference…",
        run: () =>
          window.dispatchEvent(
            new CustomEvent("alder-reference-dialog", {
              detail: { identity: latest.current.identity },
            }),
          ),
      },
      {
        label: "Update fields",
        run: () => window.dispatchEvent(new Event("alder-update-references")),
      },
      {
        label: "Bookmarks…",
        run: () =>
          setBookmarkDialog({
            doc: v.state.doc,
            identity: latest.current.identity,
            items: documentBookmarks(v.state.doc),
          }),
      },
      {
        label:'Index entries…',
        run:()=>setIndexDialog({doc:v.state.doc,identity:latest.current.identity,selection:v.state.doc.textBetween(v.state.selection.from,v.state.selection.to,' ')}),
      },
      ...(documentEditor ? [
        { label: "Notes…", run: () => showNotes() },
        { label: "Sources…", run: () => window.dispatchEvent(new CustomEvent("alder-sources-dialog", { detail: { identity: latest.current.identity } })) },
      ] : []),
      {
        label: "Convert tab-separated text to table",
        disabled: !textToTable()(v.state),
        run: () => command(textToTable()),
      },
      {
        label: "Insert link…",
        run: () => latest.current.onLink(),
      },
      ...(!latest.current.continuousLayout
        ? [{
            label: "Insert page break",
            run: () =>
              command((state, dispatch) => {
                dispatch?.(
                  state.tr.replaceSelectionWith(schema.nodes.page_break.create()),
                );
                return true;
              }),
          }]
        : []),
      ...(latest.current.pageLayout
        ? [
            {
              label: "Insert column break",
              run: () => command((state,dispatch)=>{
                dispatch?.(state.tr.replaceSelectionWith(schema.nodes.column_break.create()));
                return true;
              }),
            },
            {
              label: "Headers and footers…",
              run: () => {
                let sectionId: string | undefined =
                  latest.current.pageLayout?.runningSectionId;
                v.state.doc.forEach((node, pos) => {
                  if (
                    pos <= v.state.selection.from &&
                    node.type.name === "section_break"
                  )
                    sectionId = node.attrs.blockId;
                });
                window.dispatchEvent(
                  new CustomEvent("alder-running-matter", {
                    detail: { projectId: latest.current.projectId, sectionId },
                  }),
                );
              },
            },
          ]
        : []),
      ...(latest.current.pageLayout
        ? [
            {
              label: "Insert section break…",
              disabled: v.state.selection.$from.depth > 1,
              run: () => {
                let active = latest.current.pageLayout!;
                v.state.doc.forEach((node, pos) => {
                  if (
                    pos <= v.state.selection.from &&
                    node.type.name === "section_break"
                  )
                    active = sectionLayout(active, node.attrs.page);
                });
                setSectionDialog({
                  initial: {
                    kind: "nextPage",
                    page: settingsForLayout(active),
                  },
                  doc: v.state.doc,
                  selection: v.state.selection,
                  pos: null,
                });
              },
            },
            {
              label: "Section properties…",
              disabled:
                !Array.from({ length: v.state.doc.childCount }, (_, i) =>
                  v.state.doc.child(i),
                ).some((n) => n.type.name === "section_break") ||
                !(() => {
                  let found = false;
                  v.state.doc.forEach((n, p) => {
                    if (
                      p <= v.state.selection.from &&
                      n.type.name === "section_break"
                    )
                      found = true;
                  });
                  return found;
                })(),
              run: () => {
                let pos: number | null = null;
                v.state.doc.forEach((node, at) => {
                  if (
                    at <= v.state.selection.from &&
                    node.type.name === "section_break"
                  )
                    pos = at;
                });
                if (pos !== null)
                  setSectionDialog({
                    initial: v.state.doc.nodeAt(pos)!.attrs as SectionSettings,
                    doc: v.state.doc,
                    selection: v.state.selection,
                    pos,
                  });
              },
            },
          ]
        : []),
      ...(deleteTable(v.state)
        ? [
            {
              context: true, label: "Table properties…",
              run: () => {
                const initial = selectedTableProperties(v.state);
                if (initial)
                  setTablePropertiesDialog({
                    initial,
                    doc: v.state.doc,
                    selection: v.state.selection,
                  });
              },
            },
            {
              context: true, label: "Fit table to page",
              run: () => {
                const context = tableContext(v.state);
                const node = context && v.nodeDOM(context.tableStart - 1);
                const container = node instanceof HTMLElement ? node : v.dom;
                const css = getComputedStyle(container);
                const width =
                  container.clientWidth -
                  parseFloat(css.paddingLeft) -
                  parseFloat(css.paddingRight);
                if (context && context.map.width * 25 > width) {
                  setRangeWarning(
                    "This table has too many columns to fit at the minimum column width. Use a wider page or fewer columns.",
                  );
                  return;
                }
                command(sizeTableColumns(null));
              },
            },
            {
              context: true, label: "Fit columns to content",
              run: () => {
                const widths = contentColumnWidths(v);
                if (widths) command(sizeTableColumns(widths));
                else
                  setRangeWarning(
                    "This table cannot fit at the minimum column width. Use a wider page or fewer columns.",
                  );
              },
            },
            {
              context: true, label: "Distribute columns evenly",
              run: () => {
                const context = tableContext(v.state);
                if (!context) return;
                const dom = v.nodeDOM(
                  context.tableStart - 1,
                ) as HTMLElement | null;
                const table = dom?.querySelector("table");
                const width = table?.offsetWidth || v.dom.clientWidth;
                command(
                  sizeTableColumns(
                    Array.from({ length: context.map.width }, () =>
                      Math.max(25, Math.round(width / context.map.width)),
                    ),
                  ),
                );
              },
            },
            ...tableCommands.map((item) => ({
              context: true, label: item.label,
              disabled: !item.command(v.state),
              run: () => command(item.command),
            })),
          ]
        : []),
    ].filter(action => formatActionSupported(latest.current.fileType || "alder", action.label));
  };
  const paste = async (mode: PasteMode) => {
    const v = editableView();
    if (!v) return;
    const doc = v.state.doc,
      range = v.state.selection;
    try {
      const contents = window.alder?.readClipboardContent
        ? await window.alder.readClipboardContent()
        : { text: await navigator.clipboard.readText(), html: "" };
      if (
        v !== view.current ||
        v.state.doc !== doc ||
        !v.state.selection.eq(range)
      )
        throw new Error(
          "The text changed before paste completed. Select the destination again.",
        );
      let notice = "";
      const slice = clipboardSlice(
        schema,
        contents.text,
        contents.html,
        latest.current.rawMode ? "plain" : mode,
        (message) => {
          notice = message;
        },
        new Set(latest.current.styles?.map((style) => style.id)),
        new Map(
          latest.current.assets.map((asset) => [
            `/api/projects/${latest.current.projectId}/assets/${asset.id}`,
            asset.id,
          ]),
        ),
      );
      v.dispatch(
        closeHistory(v.state.tr)
          .replaceSelection(slice)
          .setMeta("uiEvent", "paste")
          .scrollIntoView(),
      );
      v.dispatch(closeHistory(v.state.tr));
      if (notice) setRangeWarning(notice);
      v.focus();
    } catch (error) {
      setRangeWarning((error as Error).message);
    }
  };
  const selectionRange = (v: EditorView) => {
    const span = selection.current || v.state.selection;
    if (
      span.from < 0 ||
      span.to < span.from ||
      span.to > v.state.doc.content.size ||
      (selection.current &&
        v.state.doc.textBetween(span.from, span.to, "\n") !==
          selection.current.text)
    ) {
      setRangeWarning(
        "The selected wording has changed. Select it again before replacing it.",
      );
      return null;
    }
    return span;
  };
  const textRange = (v: EditorView, start: number, end: number) => {
    try {
      const projection = projectText(v.state.doc);
      if (
        decos.current.some((a) => a.start === start && a.end === end) &&
        annotationSource.current !== projection.text
      )
        throw new RangeError(
          "This result refers to earlier text. Run the check again.",
        );
      return projectedRange(v.state.doc, start, end, undefined, projection);
    } catch (error) {
      setRangeWarning((error as Error).message);
      return null;
    }
  };
  const menuActionsCache = useRef<{state:EditorState;key:unknown[];actions:ReturnType<typeof formatActions>} | null>(null);
  const menuAction = (label:string) => {
    const v=editableView();if(!v)return undefined;
    const key=[latest.current.styles,latest.current.identity,!!latest.current.pageLayout,latest.current.rawMode,hasCopiedFormatting()];
    if(menuActionsCache.current?.state!==v.state || key.some((value,index)=>value!==menuActionsCache.current?.key[index]))
      menuActionsCache.current={state:v.state,key,actions:formatActions()};
    const id=authoringCommand(label).id;
    return menuActionsCache.current!.actions.find(item=>authoringCommand(item.label).id===id);
  };
  useImperativeHandle(
    ref,
    () => ({
      canRunMenuCommand(label) {
        const action = menuAction(label);
        return !!action && !action.disabled;
      },
      menuCommandChecked(label) { return menuAction(label)?.checked; },
      runMenuCommand(label) {
        const action = menuAction(label);
        if (!action || action.disabled) return false;
        action.run();
        return true;
      },
      isLayoutReady() {
        const v = view.current, layout = latest.current.pageLayout;
        return !pageFlowTask.current?.pending && !!v && !!layout && !hyphenationStatus(v).pending && !hyphenationStatus(v).error &&
          !hyphenationLayoutChange(v) && lastPageMeasurement.current?.doc === v.state.doc &&
          lastPageMeasurement.current.displayScale === pageDisplayScaleRef.current &&
          lastPageMeasurement.current.layout === JSON.stringify([layout, latest.current.fontFamily,
            latest.current.fontSize, latest.current.styles, latest.current.headingStarts, latest.current.defaultTabStopPt]) &&
          document.fonts.status === 'loaded';
      },
      getPagePublication(chapters) {
        pageFlowTask.current?.finish();
        const v = editableView();
        if (v && hyphenationStatus(v).error)
          throw new Error(hyphenationStatus(v).error);
        const layout = latest.current.pageLayout;
        if (
          !v ||
          !layout ||
          hyphenationStatus(v).pending ||
          hyphenationLayoutChange(v) ||
          lastPageMeasurement.current?.doc !== v.state.doc ||
          lastPageMeasurement.current.displayScale !== pageDisplayScaleRef.current ||
          lastPageMeasurement.current.layout !==
            JSON.stringify([
              layout,
              latest.current.fontFamily,
              latest.current.fontSize,
              latest.current.styles,
              latest.current.headingStarts,
              latest.current.defaultTabStopPt,
            ]) ||
          document.fonts.status !== "loaded"
        )
          throw new Error("Wait for the current document layout to finish.");
        const publication = capturePagePublication(
          v,
          layout,
          measuredPages.current,
          latest.current.identity,
        );
        return chapters ? {...publication, chapterContext: bookPageContext(v.state.doc, measuredPages.current, layout, chapters)} : publication;
      },
      getIdentity: () => latest.current.identity,
      resolvePageReferences() {
        pageFlowTask.current?.finish();
        const v = editableView(),
          layout = latest.current.pageLayout;
        if (!v || !layout || lastPageMeasurement.current?.doc !== v.state.doc || lastPageMeasurement.current.displayScale !== pageDisplayScaleRef.current)
          throw new Error("Wait for the current document layout to finish.");
        const values = pageReferenceValues(
          v.state.doc,
          measuredPages.current,
          layout,
        );
        const tr = pageReferenceTransaction(v.state, values);
        if (tr) v.dispatch(tr);
        const document = v.state.doc.toJSON(),
          index = referenceIndex([{ document }], latest.current.styles,layout.noteOptions,layout.noteStarts);
        const refreshed = refreshedReferences(document, index);
        const derived = referenceRefreshTransaction(
          v.state,
          v.state.schema.nodeFromJSON(refreshed),
        );
        if (derived)
          v.dispatch(
            derived
              .setMeta("addToHistory", false)
              .setMeta("referenceRefresh", true),
          );
        return { ...values, changed: !!tr || !!derived };
      },
      citationSelection() {const v=editableView();return v?selectedCitation(v.state.doc,v.state.selection.from,v.state.selection.to)?.node.toJSON():undefined;},
      prepareCitation(node) {
        const v=editableView();if(!v)return null;
        const before=v.state,identity=latest.current.identity;
        const current=selectedCitation(before.doc,before.selection.from,before.selection.to);
        const nodeId=current?.node.attrs.blockId||`block_${crypto.randomUUID()}`;
        const citation=schema.nodeFromJSON({...node,attrs:{...node.attrs,blockId:nodeId}});
        const build=()=>{if(current)return closeHistory(v.state.tr).replaceWith(current.pos,current.pos+current.node.nodeSize,citation);const at=v.state.selection.to,previous=v.state.doc.textBetween(Math.max(0,at-1),at,'',''),following=v.state.doc.textBetween(at,Math.min(v.state.doc.content.size,at+1),'','');const nodes=[];if(previous&&!/[\s([{]$/.test(previous))nodes.push(schema.text(' '));nodes.push(citation);if(following&&!/^[\s.,;:!?\])}]/.test(following))nodes.push(schema.text(' '));return closeHistory(v.state.tr).insert(at,Fragment.fromArray(nodes));};
        const initial=build();
        return {document:initial.doc.toJSON(),nodeId,apply(document,commit){
          if(view.current!==v||latest.current.identity!==identity||!v.state.doc.eq(before.doc)||!v.state.selection.eq(before.selection))return false;
          const tr=build(),next=schema.nodeFromJSON(document),refresh=referenceRefreshTransaction(v.state.apply(tr),next);
          if(!tr.doc.eq(next)&&!refresh)return false;
          for(const step of refresh?.steps||[])tr.step(step);
          let committed=false;
          if(commit)tr.setMeta('projectCommit',(doc:DocNode,text:string)=>{commit(doc,text);committed=true;});
          v.dispatch(tr.setMeta('contentsUpdate',true).scrollIntoView());v.dispatch(closeHistory(v.state.tr));v.focus();return commit?committed:true;
        }};
      },
      contents(document) {
        const v = editableView();
        if (!v) return;
        v.dispatch(
          insertContents(v.state, document).setMeta("contentsUpdate", true),
        );
        v.dispatch(closeHistory(v.state.tr));
        v.focus();
      },
      prepareContents(document) {
        const v = editableView();
        if (!v) return null;
        const before = v.state,
          identity = latest.current.identity;
        return {
          document: insertContents(before, document).doc.toJSON(),
          apply(node,commit,fullDocument) {
            if (
              view.current !== v ||
              latest.current.identity !== identity ||
              !v.state.doc.eq(before.doc) ||
              !v.state.selection.eq(before.selection)
            )
              return false;
            const tr=insertContents(v.state,node).setMeta('contentsUpdate',true);let committed=false;
            if(fullDocument){const target=schema.nodeFromJSON(fullDocument),refresh=referenceRefreshTransaction(v.state.apply(tr),target);if(!tr.doc.eq(target)&&!refresh)return false;for(const step of refresh?.steps||[])tr.step(step);}
            if(commit)tr.setMeta('projectCommit',(doc:DocNode,text:string)=>{commit(doc,text);committed=true;});
            v.dispatch(tr);
            v.dispatch(closeHistory(v.state.tr));
            v.focus();
            return commit?committed:true;
          },
        };
      },
      field(kind, text, mergeKey) {
        const v = editableView();
        if (!v) return;
        v.dispatch(insertDocumentField(v.state, kind, text, undefined, mergeKey));
        v.dispatch(closeHistory(v.state.tr));
        v.focus();
      },
      prepareField(kind, text) {
        const v = editableView();
        if (!v) return null;
        const before = v.state,
          identity = latest.current.identity,
          fieldId = `block_${crypto.randomUUID()}`;
        return {
          document: insertDocumentField(
            before,
            kind,
            text,
            fieldId,
          ).doc.toJSON(),
          fieldId,
          apply(value) {
            if (
              view.current !== v ||
              latest.current.identity !== identity ||
              !v.state.doc.eq(before.doc) ||
              !v.state.selection.eq(before.selection)
            )
              return false;
            v.dispatch(insertDocumentField(v.state, kind, value, fieldId));
            v.dispatch(closeHistory(v.state.tr));
            v.focus();
            return true;
          },
        };
      },
      reference(targetId, text, format) {
        const v = editableView();
        if (!v) return;
        v.dispatch(insertReference(v.state, targetId, text, format));
        v.dispatch(closeHistory(v.state.tr));
        v.focus();
      },
      navigateBookmark(id) {
        const v = editableView();
        if (v && goToDocumentBookmark(id)(v.state, v.dispatch)) v.focus();
      },
      openComment(id) {
        const v = editableView();
        if (v && goToDocumentComment(id)(v.state, v.dispatch)) {
          v.focus();
          showComments(id);
        }
      },
      navigateReference(id) {
        const v = editableView();
        if (!v) return;
        if (!goToDocumentBookmark(id)(v.state, v.dispatch)) {
          let position: number | null = null;
          v.state.doc.descendants((node, pos) => {
            if (node.attrs.blockId === id) position = pos;
          });
          if (position != null)
            v.dispatch(
              v.state.tr
                .setSelection(
                  TextSelection.near(v.state.doc.resolve(position + 1)),
                )
                .scrollIntoView(),
            );
        }
        v.focus();
      },
      accessibilityTarget(id,noteId) {
        const v=editableView();if(!v)return;
        let found:{node:PMNode;pos:number}|undefined;
        v.state.doc.descendants((node,pos)=>{if(node.attrs.blockId===(noteId||id))found={node,pos};});
        if(!found)return;
        const {node,pos}=found;
        const image=['image','inline_image'].includes(node.type.name);
        v.dispatch(v.state.tr.setSelection((image||node.type.name==="shape")?NodeSelection.create(v.state.doc,pos):TextSelection.near(v.state.doc.resolve(Math.min(pos+1,v.state.doc.content.size)))).scrollIntoView());
        v.focus();
        if(noteId)showNotes(noteId);
        else if(image)setImageDialog({...node.attrs,placement:node.isInline?'inline':'block'});
        else if(node.type.name==='shape')showShape(node.attrs.blockId);
      },
      navigateHeading(id) {
        const v = editableView();
        if (!v) return;
        const heading = documentOutline(v.state.doc).find(
          (item) => item.id === id,
        );
        if (!heading) return;
        v.dispatch(
          v.state.tr
            .setSelection(
              TextSelection.near(v.state.doc.resolve(heading.from + 1)),
            )
            .scrollIntoView(),
        );
        v.focus();
      },
      moveHeading(source, target, after) {
        const v = editableView();
        if (!v) return;
        const tr = moveOutlineSection(v.state, source, target, after);
        if (tr) {
          v.dispatch(tr);
          v.dispatch(closeHistory(v.state.tr));
        }
      },
      getDocumentPosition() {
        const v = view.current;
        const viewport = v?.dom.closest<HTMLElement>(".editor-scroll");
        const projection = v ? projectText(v.state.doc) : undefined;
        const live = v?.dom.ownerDocument.getSelection();
        const caret =
          v && live?.focusNode && v.dom.contains(live.focusNode)
            ? v.posAtDOM(live.focusNode, live.focusOffset)
            : v?.state.selection.from || 0;
        return {
          top: viewport?.scrollTop || 0,
          left: viewport?.scrollLeft || 0,
          offset: projection ? Math.min(projectionOffset(projection, caret), projection.text.length) : 0,
        };
      },
      restoreDocumentPosition(position) {
        const v = view.current;
        if (!v || positionInteracted.current) return;
        const projection = projectText(v.state.doc);
        const offset = Math.min(projection.text.length, position.offset);
        // Switching open documents restores the complete editor selection.
        // The persisted single offset is only for a genuinely reopened file.
        if (!restoredEditorSession.current)
          v.dispatch(
            v.state.tr.setSelection(
              TextSelection.near(v.state.doc.resolve(projectionPosition(projection, offset))),
            ),
          );
        const viewport = v.dom.closest<HTMLElement>(".editor-scroll");
        viewport?.scrollTo({
          top: position.top,
          left: position.left,
          behavior: "instant",
        });
      },
      getSpeechText(start, end, readReferences) {
        return view.current
          ? speechText(view.current.state.doc, start, end, readReferences)
          : { text: "", offsets: [0], endOffsets: [0] };
      },
      setReadingRange(range) {
        directReadingRange.current = range;
        if (view.current) view.current.updateState(view.current.state);
      },
      format: runFormat,
      getFormatting() {
        const v = editableView();
        if (!v) return null;
        const values = selectionFormatting(v.state, latest.current.styles, {
          fontFamily: latest.current.fontFamily || "Cambria",
          fontSize: editorFontPoints(latest.current.fontSize),
        });
        return {
          ...Object.fromEntries(
            Object.entries(values.paragraph).filter(
              ([, value]) => value != null,
            ),
          ),
          ...(values.fontFamily ? { fontFamily: values.fontFamily } : {}),
          ...(values.fontSize ? { fontSize: Number(values.fontSize) } : {}),
        };
      },
      paragraph: showParagraph,
      replaceMatches(matches, replacement, expectedText) {
        const v = editableView();
        if (!v) throw new Error("The document is not editable.");
        v.dispatch(replaceMatches(v.state, matches, replacement, expectedText));
        v.focus();
      },
      replaceAll(find, replacement) {
        const v = editableView();
        if (!v || !find) return;
        const projection = projectText(v.state.doc),
          matches: { from: number; to: number }[] = [];
        for (
          let start = projection.text.indexOf(find);
          start >= 0;
          start = projection.text.indexOf(find, start + find.length)
        )
          matches.push(
            projectedRange(
              v.state.doc,
              start,
              start + find.length,
              undefined,
              projection,
            ),
          );
        const tr = v.state.tr;
        for (const span of matches.reverse())
          tr.insertText(replacement, span.from, span.to);
        if (matches.length) v.dispatch(tr);
      },
      getSelectionOffsets() {
        const v = editableView();
        if (!v) return { start: 0, end: 0 };
        const projection = projectText(v.state.doc);
        const offset = (position: number) => Math.min(projectionOffset(projection, position), projection.text.length);
        // Native cursor movement can precede ProseMirror's selectionchange
        // observer. Read the live caret before a toolbar action takes focus.
        const live = v.dom.ownerDocument.getSelection();
        if (
          live?.anchorNode &&
          live.focusNode &&
          v.dom.contains(live.anchorNode) &&
          v.dom.contains(live.focusNode)
        ) {
          const anchor = v.posAtDOM(live.anchorNode, live.anchorOffset);
          const focus = v.posAtDOM(live.focusNode, live.focusOffset);
          return {
            start: offset(Math.min(anchor, focus)),
            end: offset(Math.max(anchor, focus)),
          };
        }
        return {
          start: offset(v.state.selection.from),
          end: offset(v.state.selection.to),
        };
      },
      hasFocus() { return view.current?.hasFocus() === true; },
      getText() {
        return view.current ? projectText(view.current.state.doc).text : "";
      },
      pageAtTextOffset(offset,note) {
        if(pageFlowTask.current?.pending)return null;
        const v = view.current;
        if (!v) return null;
        try {
          if(note){
            const canvas=v.dom.closest('.flow-canvas'), runs=canvas?.querySelectorAll<HTMLElement>(`[data-note-fragment="${CSS.escape(note.id)}"] [data-note-from]`);
            const run=runs&&[...runs].find(run=>Number(run.dataset.noteFrom)<=note.start&&Number(run.dataset.noteTo)>note.start), sheet=run?.closest('.page-sheet');
            if(sheet)return [...sheet.parentElement!.children].indexOf(sheet);
          }
          const { from } = projectedRange(v.state.doc, offset, offset);
          return pageAtPosition(measuredPages.current, from);
        } catch {
          return null;
        }
      },
      insertDocument(document) {
        const v = editableView();
        const parsed = parseEditorDocument(document);
        if (!v || !parsed.document) return;
        v.dispatch(
          v.state.tr
            .replaceSelection(new Slice(parsed.document.content, 0, 0))
            .scrollIntoView(),
        );
        v.focus();
      },
      navigatePage(page) {
        if(pageFlowTask.current?.pending&&!pageFlowTask.current.finish())return;
        const v = editableView(),
          layout = latest.current.pageLayout;
        if (!v || !layout) return;
        const pages = measuredPages.current,
          target = pages[page];
        if (!target) return;
        v.dispatch(
          v.state.tr.setSelection(
            TextSelection.findFrom(v.state.doc.resolve(target.from), 1, true) ||
              TextSelection.atEnd(v.state.doc),
          ),
        );
        const scroll = host.current?.closest(".editor-scroll");
        scroll?.scrollTo({
          top: pageFrame(pages, page, layout).top * layout.zoom,
          behavior: "smooth",
        });
      },
      movePage(from, to) {
        if(pageFlowTask.current?.pending&&!pageFlowTask.current.finish())return;
        const v = editableView(),
          layout = latest.current.pageLayout;
        if (!v || !layout) return;
        try {
          const next = rearrangePages(
            v.state.doc,
            measuredPages.current,
            from,
            to,
          );
          if (next !== v.state.doc) {
            v.dispatch(
              closeHistory(
                v.state.tr.replaceWith(
                  0,
                  v.state.doc.content.size,
                  next.content,
                ),
              ),
            );
            v.dispatch(closeHistory(v.state.tr));
          }
        } catch (e) {
          setRangeWarning((e as Error).message);
        }
      },
      moveUnit(unit, destination) {
        const v = editableView();
        if (!v) return;
        try {
          const move = moveArrangementUnit(v.state, unit, destination);
          if (move) {
            v.dispatch(closeHistory(move.tr));
            v.dispatch(closeHistory(v.state.tr));
          }
        } catch (error) {
          setRangeWarning((error as Error).message);
        }
      },
      insert(text) {
        const v = editableView();
        if (!v) return;
        v.dispatch(v.state.tr.insertText(text));
        v.focus();
      },
      replace(text) {
        const v = editableView();
        if (!v) return;
        const span = selectionRange(v);
        if (!span) return;
        v.dispatch(v.state.tr.insertText(text, span.from, span.to));
        v.focus();
      },
      replaceRange(start, end, text) {
        const v = editableView();
        if (!v) return;
        const span = textRange(v, start, end);
        if (!span) return;
        v.dispatch(v.state.tr.insertText(text, span.from, span.to));
        v.focus();
      },
      applyProofreading(edits, expectedText, revision = false) {
        const v = editableView();
        if (!v) throw new Error("The editor is not available for corrections.");
        v.dispatch(proofreadingTransaction(v.state, expectedText, edits, revision));
        v.dispatch(closeHistory(v.state.tr));
        v.focus();
      },
      selectRange(start, end) {
        const v = editableView();
        if (!v) return;
        const span = textRange(v, start, end);
        if (!span) return;
        v.dispatch(
          v.state.tr
            .setSelection(TextSelection.create(v.state.doc, span.from, span.to))
            .scrollIntoView(),
        );
        v.focus();
      },
      selectReviewRange(from,to){
        const v=editableView();if(!v)return;
        if(from<0||to<from||to>v.state.doc.content.size)throw Error('This review position changed. Open Review again.');
        v.dispatch(v.state.tr.setSelection(TextSelection.between(v.state.doc.resolve(from),v.state.doc.resolve(to))).scrollIntoView());v.focus();
      },
      image(src, assetId, alt) {
        const v = editableView();
        if (!v) return;
        const selected = selectedImage(v.state);
        v.dispatch(
          closeHistory(v.state.tr).replaceSelectionWith(
            (
              selected?.node.type ||
              (v.state.selection.$from.parent.type.contentMatch.matchType(
                schema.nodes.inline_image,
              )
                ? schema.nodes.inline_image
                : schema.nodes.image)
            ).create({
              ...(selected?.node.attrs || {}),
              src,
              assetId,
              alt: selected?.node.attrs.alt || alt,
            }),
          ),
        );
        v.dispatch(closeHistory(v.state.tr));
        v.focus();
      },
      link(text, url) {
        const v = editableView();
        if (!v) return;
        const span = selectionRange(v);
        if (!span) return;
        v.dispatch(
          closeHistory(v.state.tr).replaceWith(
            span.from,
            span.to,
            schema.text(text, [schema.marks.link.create({ href: url })]),
          ),
        );
        v.dispatch(closeHistory(v.state.tr));
        v.focus();
      },
      style(id, kind) {
        const v = editableView();
        if (!v) return;
        const style = latest.current.styles?.find((style) => style.id === id);
        if (id && !style) {
          setRangeWarning(
            "This style is no longer available. Choose a current project style.",
          );
          return;
        }
        v.dispatch(
          namedStyleTransaction(
            v.state,
            id,
            kind || style?.kind || "paragraph",
          ),
        );
        v.focus();
      },
      focus() {
        view.current?.focus();
      },
      getSelection() {
        const v = editableView();
        if (!v) return "";
        const range = selectionOffsets(
          v.state.doc,
          v.state.selection.from,
          v.state.selection.to,
        );
        return projectText(v.state.doc).text.slice(range.start, range.end);
      },
    }),
    [],
  );
  useLayoutEffect(() => {
    if (!host.current) return;
    const parsed = preparedEditorDocument(props.document);
    blocked.current = !parsed.document;
    setParseError(parsed.error);
    setRangeWarning("");
    selection.current = null;
    annotationSource.current = null;
    latest.current.onSelection("", "");
    const doc =
      parsed.document || schema.node("doc", null, [schema.node("paragraph")]);
    lastDocument.current = props.document;
    pageDecorations.current = DecorationSet.empty;
    measuredPages.current = [];
    let annotationsCache: {
      doc: PMNode;
      annotations: Annotation[];
      source: string | null;
      decorations: DecorationSet;
    } | null = null;
    const publishSelection = (state: EditorState) => {
      const s = state.selection;
      const range = selectionOffsets(state.doc, s.from, s.to);
      const selected = projectText(state.doc).text.slice(range.start, range.end);
      let word = selected.trim();
      selection.current = null;
      if (s.empty && s.$from.parent.isTextblock) {
        selection.current = wordAtPosition(state.doc, s.from);
        word = selection.current?.text || "";
      } else if (!s.empty)
        selection.current = { from: s.from, to: s.to, text: selected };
      latest.current.onSelection(word, selected, { from: s.from, to: s.to });
    };
    const config = {
      doc,
      plugins: [
        directTyping(),
        justificationLayout(
          () => latest.current.styles,
          () => !blocked.current && !latest.current.rawMode,
        ),
        discretionaryHyphens(
          () => ({
            styles: latest.current.styles || [],
            language: latest.current.language || "en",
            enabled: !latest.current.rawMode,
            runningMatter: latest.current.pageLayout?.runningMatter,
          }),
          (v) => {
            setPageFontVersion((version) => version + 1);
            refreshEditorDecorations(v);
          },
          setRangeWarning,
        ),
        protectContents(),
        formFieldGuards(setRangeWarning),
        equationGuard,
        noteNumbers(() => latest.current.pageLayout?.noteStarts,() => latest.current.pageLayout?.noteOptions),
        headingNumbers(() => ({
          styles: latest.current.styles || [],
          initial: latest.current.headingStarts || [0, 0, 0, 0, 0, 0],
          enabled: !latest.current.rawMode,
        })),
        exactLeading(
          () => latest.current.styles || [],
          () => !latest.current.rawMode,
        ),
        tabLayout(() => !latest.current.rawMode),
        typingAssistance(() =>
          !latest.current.rawMode && inputCase.current === "free"
            ? typingPreferencesRef.current
            : null,
        ),
        caseInputPlugin(
          () => inputCase.current,
          () => view.current?.composing || false,
        ),
        new Plugin({ props: { decorations: () => indexedDecorations(pageDecorations.current) } }),
        horizontalPagePlacement(),
        columnPlacementPlugin(),
        structureMarks(
          () => !blocked.current && !latest.current.rawMode,
          () => latest.current.showStructure,
          () => measuredPages.current,
        ),
        structureGuides(() => ({
          enabled: !blocked.current && !latest.current.rawMode && latest.current.showStructure,
          layout: latest.current.pageLayout,
          pages: measuredPages.current,
          styles: latest.current.styles,
        })),
        ...(props.persistentCaret && !blocked.current
          ? [persistentCaret()]
          : []),
        history(),
        blockIdentities(),
        imageAnchors(),
        captionAnchors(),
        commentDecorations(),
        continuedLists(),
        outlineLists(),
        imageResize(),
        keymap({
          "Mod-Alt-m": () => {
            showComments();
            return true;
          },
          "Mod-Home": (state, dispatch) => {
            dispatch?.(
              state.tr
                .setSelection(TextSelection.atStart(state.doc))
                .scrollIntoView(),
            );
            return true;
          },
          "Mod-End": (state, dispatch) => {
            dispatch?.(
              state.tr
                .setSelection(TextSelection.atEnd(state.doc))
                .scrollIntoView(),
            );
            return true;
          },
          "Mod-Enter": () => {
            if (!latest.current.onToggleSpeech) return false;
            latest.current.onToggleSpeech();
            return true;
          },
          "Ctrl-Space": () => {
            latest.current.onComplete?.();
            return true;
          },
          "Mod-z": undo,
          "Mod-y": redo,
          "Mod-Shift-z": redo,
          'Alt-Shift-ArrowUp': (state,dispatch)=>!latest.current.rawMode && moveListItems(-1)(state,dispatch),
          'Alt-Shift-ArrowDown': (state,dispatch)=>!latest.current.rawMode && moveListItems(1)(state,dispatch),
          "Mod-Shift-v": () => {
            void paste("plain");
            return true;
          },
          "Mod-Alt-c": () => (latest.current.rawMode ? false : copyFormat()),
          "Mod-Alt-v": (state, dispatch) =>
            latest.current.rawMode
              ? false
              : pasteFormatting()(state, dispatch),
          ...(!props.rawMode
            ? Object.fromEntries(
                Object.values(formattingCommands(EditorState.create({ doc })))
                  .filter((c) => c.shortcut)
                  .map((c) => [c.shortcut!, c.command]),
              )
            : {
                "Mod-b": () => true,
                "Mod-i": () => true,
                "Mod-u": () => true,
              }),
          Enter: chainCommands(
            splitCaption,
            splitListItem(schema.nodes.list_item),
            (state, dispatch) => {
              const { $from, empty } = state.selection;
              const next = latest.current.styles?.find(
                (style) => style.id === $from.parent.attrs.styleId,
              )?.nextStyle;
              if (
                !empty ||
                $from.parentOffset !== $from.parent.content.size ||
                !next ||
                !latest.current.styles?.some((style) => style.id === next)
              )
                return false;
              return splitBlock(
                state,
                dispatch &&
                  ((tr) => {
                    tr.setNodeMarkup(
                      tr.selection.$from.before(),
                      schema.nodes.paragraph,
                      { styleId: next },
                    );
                    dispatch(tr);
                  }),
              );
            },
            splitNumberedHeading,
          ),
          Tab: props.rawMode
            ? (state, dispatch) => {
                dispatch?.(state.tr.insertText("\t"));
                return true;
              }
            : chainCommands(
                goToNextCell(1),
                sinkListItem(schema.nodes.list_item),
                (state, dispatch) => {
                  dispatch?.(state.tr.insertText("\t"));
                  return true;
                },
              ),
          "Shift-Tab": chainCommands(
            goToNextCell(-1),
            liftListItem(schema.nodes.list_item),
          ),
          "Shift-Enter": props.rawMode
            ? baseKeymap.Enter
            : chainCommands(exitCode, (state, dispatch) => {
                dispatch?.(
                  state.tr.replaceSelectionWith(
                    schema.nodes.hard_break.create(),
                  ),
                );
                return true;
              }),
        }),
        keymap(baseKeymap),
        columnResizing({ View: AlderTableView, defaultCellMinWidth: 25 }),
        tableEditing(),
        dropCursor(),
        readingHighlight(
          () =>
            blocked.current
              ? null
              : directReadingRange.current === undefined
                ? latest.current.readingRange
                : directReadingRange.current,
          () => latest.current.layoutVisible !== false,
        ),
        new Plugin({
          props: {
            handleClick(_view, _position, event) {
              const comment = (event.target as HTMLElement)?.closest(
                "[data-comment-thread]",
              );
              if (comment) {
                showComments(
                  comment.getAttribute("data-comment-thread") || undefined,
                );
                return true;
              }
              const target = (event.target as HTMLElement)?.closest(
                "[data-proofreading-id]",
              );
              if (!target) return false;
              window.dispatchEvent(
                new CustomEvent("alder-proofreading-select", {
                  detail: target.getAttribute("data-proofreading-id"),
                }),
              );
              return false;
            },
            decorations(state) {
              if (blocked.current) return DecorationSet.empty;
              if (
                annotationsCache?.doc === state.doc &&
                annotationsCache.annotations === decos.current &&
                annotationsCache.source === annotationSource.current
              )
                return annotationsCache.decorations;
              const projection = projectText(state.doc);
              if (annotationSource.current !== projection.text)
                return DecorationSet.empty;
              const spans: Decoration[] = [];
              for (const annotation of decos.current) {
                try {
                  const { from, to } = projectedRange(
                    state.doc,
                    annotation.start,
                    annotation.end,
                    undefined,
                    projection,
                  );
                  if (to > from)
                    spans.push(
                      Decoration.inline(from, to, {
                        class: `annotation annotation-${annotation.type} proofreading-issue-${annotation.id}${annotation.type === "spelling" ? "" : " annotation-grammar"}`,
                        "aria-description": annotation.message,
                        "data-proofreading-id": annotation.id,
                      }),
                    );
                  else if (annotation.alternatives?.length) {
                    spans.push(
                      Decoration.widget(
                        from,
                        () => {
                          const marker = document.createElement("span");
                          marker.className = "annotation-insertion";
                          marker.textContent = "⌃";
                          marker.setAttribute("role", "note");
                          marker.setAttribute(
                            "aria-label",
                            annotation.message,
                          );
                          marker.setAttribute(
                            "data-proofreading-id",
                            annotation.id,
                          );
                          return marker;
                        },
                        { key: annotation.id, side: -1 },
                      ),
                    );
                  }
                } catch {
                  /* An outdated annotation must never address arbitrary editor positions. */
                }
              }
              const decorations = DecorationSet.create(state.doc, spans);
              annotationsCache = {
                doc: state.doc,
                annotations: decos.current,
                source: annotationSource.current,
                decorations,
              };
              return decorations;
            },
          },
        }),
      ],
    };
    const cached = editorSession(props.identity);
    restoredEditorSession.current = !!(!blocked.current && cached?.doc.eq(doc));
    const initialState = restoredEditorSession.current
      ? cached!.reconfigure({plugins:config.plugins}) : EditorState.create(config);
    // Keep the view in a separate lexical scope. Cached plugin closures may
    // outlive a mounted editor; sharing their scope with the view retains its
    // entire detached DOM even after destroy() and effect cleanup.
    return (() => {
      const v = new EditorView(host.current, {
        state: initialState,
        editable: () => !blocked.current,
        attributes: () => ({
          role: "textbox",
          lang: latest.current.language || "en",
          "aria-label": props.label || "Sandbox text editor",
          "aria-multiline": "true",
          spellcheck: "false",
        }),
        clipboardTextSerializer: (slice) => clipboardText(schema, slice),
        dispatchTransaction(tr) {
          const transactionStarted = performance.now();
          if (blocked.current && tr.docChanged) return;
          const previous = v.state;
          if (
            !latest.current.rawMode &&
            tr.docChanged &&
            !tr.getMeta("reviewDecision") &&
            !tr.getMeta("reviewAnnotation") &&
            tr.getMeta("addToHistory") !== false &&
            !isHistoryTransaction(tr)
          ) {
            try {
              const settings = latest.current.review;
              if (settings?.tracking) {
                const step = tr.steps[0] as any,
                  kind = step?.mark
                    ? "format"
                    : step?.slice?.size
                      ? "insert"
                      : "delete";
                const old = reviewGroup.current,
                  now = performance.now();
                const stamp =
                  old &&
                  !tr.getMeta("arrangementMove") &&
                  old.doc === previous.doc &&
                  old.head === previous.selection.head &&
                  old.kind === kind &&
                  old.stamp.author === settings.author &&
                  now - old.at < 1200
                    ? old.stamp
                    : {
                        id: `change_${crypto.randomUUID()}`,
                        author: settings.author,
                        date: new Date().toISOString(),
                      };
                tr = trackReviewTransaction(previous, tr, stamp);
                reviewGroup.current = {
                  stamp,
                  at: now,
                  doc: tr.doc,
                  head: tr.selection.head,
                  kind,
                };
                if(tr.getMeta("arrangementMove")||tr.getMeta('structuralReview'))reviewGroup.current=null;
              } else if (hasReviewChanges(previous.doc))
                tr = editReviewedDocument(previous, tr);
            } catch (cause) {
              reviewGroup.current = null;
              setRangeWarning((cause as Error).message);
              // Reconcile a DOM-input mutation rejected before state application.
              v.updateState(previous);
              return;
            }
          }
          if (
            tr.docChanged &&
            breakEditorHistory(latest.current.projectId, latest.current.identity)
          )
            tr = closeHistory(tr);
          const applied = v.state.applyTransaction(tr);
          recordOperation('editor.apply',transactionStarted,undefined,{size:applied.state.doc.content.size});
          const next = applied.state;
          const docChanged = applied.transactions.some(
            (transaction) => transaction.docChanged,
          );
          if (docChanged) {
            annotationSource.current = null;
            for (const transaction of applied.transactions) {
              pageDecorations.current = pageDecorations.current.map(
                transaction.mapping,
                transaction.doc,
              );
            }
          }
          const viewStarted = performance.now();
          v.updateState(next);
          recordOperation('editor.view',viewStarted);
          if (reviewGroup.current?.doc === tr.doc)
            reviewGroup.current.doc = next.doc;
          if (docChanged) {
            documentTick((n) => n + 1);
            setRangeWarning("");
            const jsonStarted = performance.now();
            const json = documentJSON(next.doc);
            preparedDocuments.set(json,next.doc);
            const text = projectText(next.doc).text;
            recordOperation('editor.project',jsonStarted);
            lastDocument.current = json;
            const commitStarted = performance.now();
            withinEditorEdit(
              {
                projectId: latest.current.projectId,
                identity: latest.current.identity,
                before: portableEditorState(previous),
                after: portableEditorState(next),
                joined: undoDepth(previous) === undoDepth(next),
              },
              () => (tr.getMeta('projectCommit') || latest.current.onChange)(json, text),
            );
            recordOperation('editor.commit',commitStarted);
          }
          const selectionStarted = performance.now();
          publishSelection(next);
          recordOperation('editor.selection',selectionStarted);
          if (tr.selectionSet || docChanged)
            window.dispatchEvent(new Event("alder-proofreading-caret"));
          tick((n) => n + 1);
        },
        handlePaste(v, event) {
          const text = event.clipboardData?.getData("text/plain");
          const html = event.clipboardData?.getData("text/html") || "";
          if (text === undefined) return false;
          if (!text && !html) {
            if (event.clipboardData?.files.length) {
              setRangeWarning(
                "Use Insert image to collect image files from the clipboard.",
              );
              return true;
            }
            return false;
          }
          refreshEditorDecorations(v);
          try {
            let notice = "";
            const slice = clipboardSlice(
              schema,
              text,
              html,
              latest.current.rawMode ? "plain" : "source",
              (message) => {
                notice = message;
              },
              new Set(latest.current.styles?.map((style) => style.id)),
              new Map(
                latest.current.assets.map((asset) => [
                  `/api/projects/${latest.current.projectId}/assets/${asset.id}`,
                  asset.id,
                ]),
              ),
            );
            v.dispatch(
              closeHistory(v.state.tr)
                .replaceSelection(slice)
                .setMeta("uiEvent", "paste")
                .scrollIntoView(),
            );
            v.dispatch(closeHistory(v.state.tr));
            if (notice) setRangeWarning(notice);
          } catch (error) {
            setRangeWarning((error as Error).message);
          }
          return true;
        },
        handleDOMEvents: {
          pointerdown() {
            positionInteracted.current = true;
            return false;
          },
          beforeinput() {
            positionInteracted.current = true;
            return false;
          },
          click(v, event) {
            const reference = (event.target as HTMLElement)?.closest<HTMLElement>(
              "[data-cross-reference]",
            );
            if (reference && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              window.dispatchEvent(
                new CustomEvent("alder-reference-navigate", {
                  detail: {
                    projectId: latest.current.projectId,
                    target: reference.dataset.crossReference,
                  },
                }),
              );
              return true;
            }
            const anchor = (
              event.target as HTMLElement
            )?.closest<HTMLAnchorElement>("a[href^='#']");
            if (!anchor) return false;
            event.preventDefault();
            if (!(event.ctrlKey || event.metaKey)) return false;
            const target = anchor.getAttribute("href")!.slice(1);
            const local = documentBookmarks(v.state.doc).find(
              (item) => item.id === target || item.name === target,
            );
            if (local) {
              goToDocumentBookmark(local.id)(v.state, v.dispatch);
              v.focus();
            } else
              window.dispatchEvent(
                new CustomEvent("alder-bookmark-navigate", {
                  detail: { projectId: latest.current.projectId, target },
                }),
              );
            return true;
          },
          keydown(_view, event) {
            positionInteracted.current = true;
            if (_view.editable && !latest.current.rawMode && _view.state.selection instanceof NodeSelection && _view.state.selection.node.type.name === "shape" && event.key === "Enter" && !event.ctrlKey && !event.metaKey) {event.preventDefault();showShape(_view.state.selection.node.attrs.blockId);return true;}
            if (_view.editable && !latest.current.rawMode && _view.state.selection instanceof NodeSelection && _view.state.selection.node.type.name === "equation" && event.key === "Enter" && !event.ctrlKey && !event.metaKey) {event.preventDefault();showEquation(_view.state.selection.node.attrs.blockId);return true;}
            if (_view.editable && !latest.current.rawMode && _view.state.selection instanceof NodeSelection && ["form_field","form_block"].includes(_view.state.selection.node.type.name)) {
              const field = _view.state.selection.node;
              if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) { event.preventDefault();showFormField(field.attrs.blockId);return true; }
              if (event.key === " " && !event.ctrlKey && !event.metaKey && !event.altKey && field.attrs.kind === "checkbox") {
                event.preventDefault();
                if (field.attrs.lockContent) setRangeWarning("This checkbox is locked. Change its restrictions in Form field properties.");
                else putFormField({...field.attrs,checked:!field.attrs.checked},[],field.attrs.blockId)(_view.state,_view.dispatch);
                return true;
              }
              if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey) {
                const positions:number[]=[];_view.state.doc.descendants((n,pos)=>{if(["form_field","form_block"].includes(n.type.name))positions.push(pos);});
                const index=positions.indexOf(_view.state.selection.from),next=(index+(event.shiftKey?-1:1)+positions.length)%positions.length;
                if(positions.length){event.preventDefault();_view.dispatch(_view.state.tr.setSelection(NodeSelection.create(_view.state.doc,positions[next])).scrollIntoView());return true;}
              }
            }
            // Enter/list commands must use a just-moved native caret even when
            // selectionchange has not reached ProseMirror yet.
            if (!_view.composing)
              refreshEditorDecorations(_view, false);
            // AltGr produces Ctrl+Alt on several layouts. Leave its character
            // input to the browser instead of interpreting it as format paste.
            return (
              event.getModifierState("AltGraph") &&
              ["c", "v"].includes(event.key.toLowerCase())
            );
          },
          dblclick(v, event) {
            const shape=event.target instanceof Element ? event.target.closest<HTMLElement>("[data-document-shape]") : null;
            if(shape&&v.editable&&!latest.current.rawMode){event.preventDefault();showShape(shape.dataset.shapeId);return true;}
            const equation=event.target instanceof Element ? event.target.closest<HTMLElement>("[data-equation]") : null;
            if(equation&&v.editable&&!latest.current.rawMode){event.preventDefault();showEquation(equation.dataset.equationId);return true;}
            const field=event.target instanceof Element ? event.target.closest<HTMLElement>("[data-form-field]") : null;
            if(field&&v.editable&&!latest.current.rawMode){event.preventDefault();showFormField(field.dataset.fieldId);return true;}
            const citation=(event.target as HTMLElement)?.closest<HTMLElement>('[data-document-citation]');
            if(citation&&v.editable&&!latest.current.rawMode&&(latest.current.pageLayout||latest.current.continuousLayout)){event.preventDefault();const pos=v.posAtDOM(citation,0);const found=selectedCitation(v.state.doc,pos,pos);if(found)v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc,found.pos)));window.dispatchEvent(new CustomEvent('alder-sources-dialog',{detail:{identity:latest.current.identity}}));return true;}
            const note=(event.target as HTMLElement)?.closest<HTMLElement>('[data-note-id]');
            const box=event.target instanceof Element ? event.target.closest<HTMLElement>("[data-text-box]") : null;
            if(box&&v.editable&&!latest.current.rawMode){event.preventDefault();showTextBox(box.dataset.objectId);return true;}
            if(note&&v.editable&&!latest.current.rawMode){event.preventDefault();showNotes(note.dataset.noteId);return true;}
            if (
              !v.editable ||
              latest.current.rawMode ||
              !(event.target instanceof HTMLImageElement)
            )
              return false;
            const target = event.target.closest("figure") || event.target;
            const pos = v.posAtDOM(target, 0);
            const node = v.state.doc.nodeAt(pos);
            if (!node || !["image", "inline_image"].includes(node.type.name))
              return false;
            v.dispatch(
              v.state.tr.setSelection(NodeSelection.create(v.state.doc, pos)),
            );
            setImageDialog({
              ...node.attrs,
              placement: node.isInline ? "inline" : "block",
            });
            event.preventDefault();
            return true;
          },
          compositionend(v) {
            setTimeout(() => {
              if (!v.isDestroyed)
                v.dispatch(v.state.tr.setMeta("caseCompositionEnd", true));
            }, 0);
            return false;
          },
          contextmenu(v, event) {
            const target = event.target instanceof Element ? event.target : null;
            const hit = v.posAtCoords({ left: event.clientX, top: event.clientY });
            if (hit && (event.clientX || event.clientY)) {
              const selection = v.state.selection;
              const node = hit.inside >= 0 ? v.state.doc.nodeAt(hit.inside) : null;
              if (node?.isAtom && !node.isText && NodeSelection.isSelectable(node)) {
                v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, hit.inside)));
              } else if (!selection.ranges.some(({ $from, $to }) => hit.pos >= $from.pos && hit.pos <= $to.pos)) {
                v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(hit.pos))));
              }
            }
            v.focus();
            const contextActions = formatActions().filter(item =>
              item.context || (item.label === "Comments…" && !v.state.selection.empty) ||
              (item.label === "Sources…" && target?.closest("[data-document-citation]")) ||
              (item.label === "Insert link…" && target?.closest("a[href]")) ||
              item.label === "Table of contents…"
            );
            const note = target?.closest<HTMLElement>("[data-note-id]");
            if (note && (latest.current.pageLayout || latest.current.continuousLayout) && !latest.current.rawMode)
              contextActions.push({ label: "Edit note…", run: () => showNotes(note.dataset.noteId) });
            refreshEditorDecorations(v);
            openContextMenu(
              event,
              [
                {
                  label: "Undo",
                  disabled: !v.editable || !undo(v.state),
                  run: () => {
                    undo(v.state, v.dispatch);
                    v.focus();
                  },
                },
                {
                  label: "Redo",
                  disabled: !v.editable || !redo(v.state),
                  run: () => {
                    redo(v.state, v.dispatch);
                    v.focus();
                  },
                },
                {
                  label: "Cut",
                  disabled: !v.editable || v.state.selection.empty,
                  run: () => {
                    v.dispatch(closeHistory(v.state.tr));
                    v.focus();
                    editCommand("cut");
                  },
                },
                {
                  label: "Copy",
                  disabled: v.state.selection.empty,
                  run: () => {
                    v.focus();
                    editCommand("copy");
                  },
                },
                {
                  label: "Paste",
                  disabled: !v.editable,
                  run: () => {
                    v.focus();
                    editCommand("paste");
                  },
                },
                {
                  label: "Select all",
                  run: () => {
                    v.dispatch(
                      v.state.tr.setSelection(new AllSelection(v.state.doc)),
                    );
                    v.focus();
                  },
                },
                ...contextActions,
              ],
              { label: "Text actions" },
            );
            return true;
          },
          blur(v) {
            // Keep the last native selection when a popup takes focus, including
            // Sandbox, whose inactive caret is not painted like Write's.
            if (!v.composing && v.state.selection instanceof TextSelection)
              refreshEditorDecorations(v, false, true);
            return false;
          },
          focus(v) {
            latest.current.onFocus?.();
            // Native focus (including keyboard focus after a tab switch) can put
            // the DOM caret at the start before ProseMirror's delayed focus
            // handler runs. Restore the saved structured selection synchronously
            // so the first key cannot replace it with that temporary caret.
            v.focus();
            // A restored selection can predate focus and have been ignored while
            // the other editor owned status. Publish it after ownership changes.
            publishSelection(v.state);
            return false;
          },
          drop(_v, event) {
            if (blocked.current) return false;
            const e = event as DragEvent,
              raw = e.dataTransfer?.getData("application/x-alder-idea");
            if (!raw) return false;
            try {
              const idea: Idea = JSON.parse(raw),
                at = v.posAtCoords({ left: e.clientX, top: e.clientY });
              if (at) {
                const position = TextSelection.near(
                  v.state.doc.resolve(at.pos),
                ).$from;
                const parent = position.parent;
                const before = parent.textBetween(0, position.parentOffset);
                const after = parent.textBetween(
                  position.parentOffset,
                  parent.content.size,
                );
                v.dispatch(
                  v.state.tr.insertText(
                    spacedWord(idea.word, before, after),
                    position.pos,
                  ),
                );
              }
              e.preventDefault();
              return true;
            } catch {
              return false;
            }
          },
        },
      });
      view.current = v;
      const releaseSelectionBridge = editorSelectionBridge(v);
      const unregisterSession = registerEditorSession(
        props.projectId,
        props.identity,
        () => v.state,
      );
      positionInteracted.current = false;
      tick((n) => n + 1);
      return () => {
        unregisterSession(blocked.current ? undefined : v.state);
        releaseSelectionBridge();
        disposeParagraphPaint(v);
        disposePageLayout(v);
        v.destroy();
        view.current = null;
        selection.current = null;
        annotationSource.current = null;
        annotationsCache = null;
        pageDecorations.current = DecorationSet.empty;
        measuredPages.current = [];
        lastPageMeasurement.current = null;
      };
    })();
  }, [props.identity]);
  useLayoutEffect(() => {
    const v = view.current;
    // Local edits return the same immutable JSON object through onChange.
    // Avoid serializing the whole manuscript on both sides of that round trip.
    // External objects still pass schema parsing and semantic comparison below.
    if (v && props.document !== lastDocument.current) {
      const parsed = preparedEditorDocument(props.document);
      // Source paragraphs omit default attributes. Equivalent parent updates
      // must not recreate editor state, reset the caret or clear undo history.
      if (parsed.document?.eq(v.state.doc) && !blocked.current) {
        lastDocument.current = props.document;
        return;
      }
      const referenceUpdate =
        parsed.document && !blocked.current
          ? referenceRefreshTransaction(v.state, parsed.document)
          : null;
      if (referenceUpdate) {
        lastDocument.current = props.document;
        pageDecorations.current = pageDecorations.current.map(
          referenceUpdate.mapping,
          referenceUpdate.doc,
        );
        selection.current = null;
        annotationSource.current = null;
        v.updateState(v.state.apply(referenceUpdate));
        documentTick((version) => version + 1);
        return;
      }
      blocked.current = !parsed.document;
      setParseError(parsed.error);
      setRangeWarning("");
      selection.current = null;
      annotationSource.current = null;
      latest.current.onSelection("", "");
      const doc =
        parsed.document || schema.node("doc", null, [schema.node("paragraph")]);
      pageDecorations.current = DecorationSet.empty;
      const cached = editorSession(props.identity);
      v.updateState(
        cached?.doc.eq(doc)
          ? cached.reconfigure({ plugins: v.state.plugins })
          : EditorState.create({ doc, plugins: v.state.plugins }),
      );
      lastDocument.current = props.document;
      // Commit the new section canvas width before measuring snapshots. A
      // prop-driven document replacement otherwise measures against the old
      // canvas and offsets mixed-size Arrangement pages incorrectly.
      documentTick((version) => version + 1);
    }
  }, [props.document]);
  const hadAnnotations = useRef(false);
  useLayoutEffect(() => {
    const v = view.current;
    if (v) {
      annotationSource.current =
        !blocked.current && props.annotations?.length
          ? (props.annotationText ?? projectText(v.state.doc).text)
          : null;
      const hasAnnotations = Boolean(visibleAnnotations?.length);
      if (hasAnnotations || hadAnnotations.current) refreshEditorDecorations(v);
      hadAnnotations.current = hasAnnotations;
    }
  }, [visibleAnnotations, props.annotationText]);
  const initialStyles = useRef(true);
  useLayoutEffect(() => {
    if (initialStyles.current) { initialStyles.current = false; return; }
    if (view.current) refreshEditorDecorations(view.current);
    if (view.current) refreshStructureGuides(view.current);
  }, [props.styles, props.headingStarts, props.pageLayout?.noteStarts, props.pageLayout?.noteOptions, props.showStructure]);
  const initialReading = useRef(true);
  useLayoutEffect(() => {
    const v = view.current;
    if (!v) return;
    if (initialReading.current) {
      initialReading.current = false;
      if (!props.readingRange) return;
    }
    refreshEditorDecorations(v);
  }, [props.readingRange, props.layoutVisible]);
  useLayoutEffect(() => {
    const v = view.current;
    if (!v || props.pageLayout || props.layoutVisible === false || props.rawMode)
      return;
    const observer = new ResizeObserver(() => layoutJustification(v));
    const fontsChanged = () => layoutJustification(v, true);
    observer.observe(v.dom);
    layoutJustification(v);
    document.fonts.addEventListener("loadingdone", fontsChanged);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", fontsChanged);
    };
  }, [
    documentVersion,
    props.document,
    props.identity,
    props.pageLayout,
    props.layoutVisible,
    props.rawMode,
    props.fontFamily,
    props.fontSize,
    namedStyles.css,
  ]);
  useLayoutEffect(() => {
    const layout = props.pageLayout;
    const scroll = host.current?.closest<HTMLElement>(".editor-scroll");
    if (!layout || !scroll || props.layoutVisible === false) return;
    const pixelRatio = () => Math.round((window.devicePixelRatio || 1) * 10000) / 10000;
    const centrePage = () => {
      const style = getComputedStyle(scroll);
      const available =
        scroll.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight);
      // Measure text at the same pixel density as PDF layout. Fractional
      // monitor scaling otherwise rounds glyph advances differently from print,
      // causing wrapped copies to lose lines despite identical CSS widths.
      let scale = pixelRatio();
      for (
        let element: HTMLElement | null = scroll;
        element;
        element = element.parentElement
      )
        scale *= Number(getComputedStyle(element).zoom) || 1;
      pageDisplayScaleRef.current = scale;
      setPageDisplayScale(scale);
      setPageInset(Math.max(0, (available - canvasWidth * layout.zoom) / 2));
    };
    centrePage();
    let width: number | undefined, frame = 0;
    const observer = new ResizeObserver(entries => {
      const next = entries[0]?.contentRect.width;
      if (next === undefined) return;
      if (width === undefined) { width = next; return; }
      if (Math.abs(next - width) < 0.5) return;
      width = next;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(centrePage);
    });
    observer.observe(scroll, { box: "device-pixel-content-box" });
    window.addEventListener("resize", centrePage);
    // Chromium can expose a density such as 1.7500001 after a monitor change.
    // An exact query would already be false and never notify on the next change.
    const resolutionQuery = () => matchMedia(`(min-resolution: ${pixelRatio() - 0.0001}dppx) and (max-resolution: ${pixelRatio() + 0.0001}dppx)`);
    let resolution = resolutionQuery();
    const densityChanged = () => {
      resolution.removeEventListener("change", densityChanged);
      centrePage();
      resolution = resolutionQuery();
      resolution.addEventListener("change", densityChanged);
    };
    resolution.addEventListener("change", densityChanged);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", centrePage);
      resolution.removeEventListener("change", densityChanged);
    };
  }, [canvasWidth, props.pageLayout?.zoom, props.layoutVisible]);
  useLayoutEffect(() => {
    const v = view.current;
    if (
      !v ||
      !props.pageLayout ||
      blocked.current ||
      (props.layoutVisible === false && !props.capturePages)
    )
      return;
    let frame = 0;
    let forceMeasurement = false;
    let flowTask:ReturnType<typeof slicedJob<FlowPage[]>>|undefined;
    let active=true;
    const measure = (force = false) => {
      flowTask?.cancel();
      if(pageFlowTask.current===flowTask)pageFlowTask.current=null;
      forceMeasurement ||= force;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!view.current || !v.dom.getBoundingClientRect().width) return;
        const settings = latest.current;
        const flowKey = JSON.stringify([
          settings.language,
          pageDisplayScale,
          settings.pageLayout?.width,
          settings.pageLayout?.height,
          settings.pageLayout?.margin,
          settings.pageLayout?.margins,
          settings.pageLayout?.columns,
          settings.pageLayout?.lineHeight,
          settings.fontFamily,
          settings.fontSize,
          namedStyles.css,
          settings.styles,
          settings.headingStarts,
          settings.defaultTabStopPt,
          v.dom.offsetWidth,
        ]);
        const key = JSON.stringify([
          pageDisplayScale,
          settings.pageLayout,
          settings.capturePages,
          settings.layoutVisible,
          settings.styles,
          settings.headingStarts,
          settings.fontFamily,
          settings.fontSize,
          settings.defaultTabStopPt,
          namedStyles.css,
          v.dom.getBoundingClientRect().width,
          v.dom.closest(".flow-canvas")?.getBoundingClientRect().width,
        ]);
        if (
          !forceMeasurement &&
          !hyphenationLayoutChange(v) &&
          lastPageMeasurement.current?.doc === v.state.doc &&
          lastPageMeasurement.current.key === key
        )
          return;
        const invalidateFlow =
          forceMeasurement || lastPageMeasurement.current?.flowKey !== flowKey;
        forceMeasurement = false;
        if (invalidateFlow) expandHyphenation(v);
        const viewport = v.dom.closest<HTMLElement>(".editor-scroll");
        const scrollTop = viewport?.scrollTop;
        const scrollLeft = viewport?.scrollLeft;
        // Input and option changes already refreshed the view. Synchronise a
        // pending native selection without repainting every plugin again.
        refreshEditorDecorations(v, false);
        const layout = latest.current.pageLayout!;
        const sourceDoc=v.state.doc;
        const layoutStarted=performance.now();
        const deferredFlow=!invalidateFlow&&!settings.capturePages&&canSlicePageFlow(v,layout);
        const apply=(decorations:DecorationSet)=>{
          if(!sameDecorations(pageDecorations.current,decorations)){
            pageDecorations.current=decorations;v.updateState(v.state);
          }
        };
        const complete=(result:FlowPage[])=>{
        if(!active||view.current!==v||v.state.doc!==sourceDoc)return;
        if(pageFlowTask.current===flowTask)pageFlowTask.current=null;
        let pages=result;
        recordOperation('layout.measure',layoutStarted,undefined,{pages:pages.length,invalidated:invalidateFlow?1:0});
        if (!deferredFlow && viewport && scrollTop !== undefined && scrollLeft !== undefined) {
          viewport.scrollTop = scrollTop;
          viewport.scrollLeft = scrollLeft;
        }
        const hasColumns=v.dom.hasAttribute('data-column-layout');
        layoutMirroredMargins(v, hasColumns ? {...layout,mirrorMargins:false} : layout, pages);
        if (!hasColumns) layoutParagraphPaint(v, layout, pages, latest.current.styles);
        pages=numberedLines(v,pages,layout,invalidateFlow);
        if (!hasColumns && !pages.some(page => page.frame || page.fragments)) settleHyphenation(v, true);
        measuredPages.current = pages;
        refreshStructureGuides(v);
        const headerCache = new Map<string, string>();
        const headers = pages.map((page, index) => {
          if(page.columnHeaders)return page.columnHeaders.join('');
          if (!page.header) return "";
          const cacheKey = `${JSON.stringify(page.header)}-${layout.mirrorMargins ? index % 2 : 0}`;
          if (!headerCache.has(cacheKey))
            headerCache.set(
              cacheKey,
              tableHeaderHTML(
                v,
                page.frame?.layout || layout,
                page.header,
                index,
              ),
            );
          return headerCache.get(cacheKey)!;
        });
        setFlowHeaders((old) =>
          old.length === headers.length &&
          old.every((value, index) => value === headers[index])
            ? old
            : headers,
        );
        setSheetPages((old) =>
          sameSheetPages(old, pages) ? old : pages,
        );
        latest.current.onPages?.(pages);
        if (latest.current.capturePages)
          latest.current.onPageSnapshots?.(
            pageSnapshots(
              v.dom,
              layout,
              pages,
              v,
              undefined,
              undefined,
              headers,
            ),
          );
        lastPageMeasurement.current = {
          doc: v.state.doc,
          key,
          flowKey,
          displayScale: pageDisplayScale,
          layout: JSON.stringify([
            layout,
            settings.fontFamily,
            settings.fontSize,
            settings.styles,
            settings.headingStarts,
            settings.defaultTabStopPt,
          ]),
        };
        };
        if(deferredFlow){
          let sliceStarted=0,sliceTop=0,sliceLeft=0;
          flowTask=slicedJob(paginatePageSteps(v,layout,apply,false,6),{
            current:()=>active&&view.current===v&&v.state.doc===sourceDoc,
            complete,
            error:cause=>{if(pageFlowTask.current===flowTask)pageFlowTask.current=null;setRangeWarning(cause instanceof Error?cause.message:String(cause));},
            before:()=>{sliceStarted=performance.now();sliceTop=viewport?.scrollTop||0;sliceLeft=viewport?.scrollLeft||0;},
            after:()=>{if(viewport?.isConnected){viewport.scrollTop=sliceTop;viewport.scrollLeft=sliceLeft;}recordOperation('layout.slice',sliceStarted);},
          });
          pageFlowTask.current=flowTask;flowTask.start();
        }else{
          try{complete(paginateDocumentNotes(v,layout,apply,invalidateFlow));}
          catch(cause){setRangeWarning(cause instanceof Error?cause.message:String(cause));}
        }
      });
    };
    measure();
    // Pagination itself changes the editor height. Observing that height can
    // schedule another full pagination after every drop (and keep doing so).
    // Document edits, image loads and font changes have their own invalidation.
    const widths = new WeakMap<Element, number>();
    const observer = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const width = entry.contentRect.width;
        const previous = widths.get(entry.target);
        widths.set(entry.target, width);
        if (previous !== undefined && Math.abs(width - previous) > 0.5)
          changed = true;
      }
      if (changed) measure();
    });
    observer.observe(v.dom);
    const viewport = v.dom.closest(".editor-scroll");
    if (viewport) observer.observe(viewport);
    const assetsChanged = () => measure(true);
    const textLayoutChanged = () => measure();
    const fontsChanged = () => {
      setPageFontVersion((version) => version + 1);
      measure(true);
    };
    v.dom.addEventListener("load", assetsChanged, true);
    v.dom.addEventListener("alder-text-layout", textLayoutChanged);
    document.fonts.addEventListener("loadingdone", fontsChanged);
    window.addEventListener("alder-fonts-changed", fontsChanged);
    window.addEventListener("alder-running-images", fontsChanged);
    return () => {
      active=false;flowTask?.cancel();if(pageFlowTask.current===flowTask)pageFlowTask.current=null;
      cancelAnimationFrame(frame);
      observer.disconnect();
      v.dom.removeEventListener("load", assetsChanged, true);
      v.dom.removeEventListener("alder-text-layout", textLayoutChanged);
      document.fonts.removeEventListener("loadingdone", fontsChanged);
      window.removeEventListener("alder-fonts-changed", fontsChanged);
      window.removeEventListener("alder-running-images", fontsChanged);
    };
  }, [
    documentVersion,
    canvasWidth,
    props.identity,
    props.document,
    props.pageLayout?.width,
    props.pageLayout?.columns,
    props.pageLayout?.pageBorder,
    props.pageLayout?.watermark,
    props.pageLayout?.lineNumbering,
    props.pageLayout?.height,
    props.pageLayout?.margin,
    props.pageLayout?.margins?.top,
    props.pageLayout?.margins?.right,
    props.pageLayout?.margins?.bottom,
    props.pageLayout?.margins?.left,
    props.pageLayout?.lineHeight,
    props.pageLayout?.zoom,
    props.pageLayout?.header,
    props.pageLayout?.footer,
    props.pageLayout?.runningMatter,
    props.pageLayout?.runningSectionId,
    props.pageLayout?.firstPageNumber,
    props.pageLayout?.pageNumberFormat,
    props.pageLayout?.mirrorMargins,
    props.pageLayout?.noteStarts,
    props.pageLayout?.noteOptions,
    pageDisplayScale,
    props.layoutVisible,
    props.capturePages,
    props.styles,
    props.headingStarts,
    props.fontSize,
    props.fontFamily,
    props.language,
    props.defaultTabStopPt,
  ]);
  const mark = (name: string) => formatting?.marks[name] || false;
  const rulerVersion = useMemo(()=>({}),[props.identity,documentVersion,props.styles,props.fontFamily,props.fontSize,
    props.pageLayout?.zoom,view.current?.state.selection.from,view.current?.state.selection.to]);
  const rulerTabs = useMemo(() => view.current && ruler && !props.rawMode
    ? selectionRulerTabs(view.current.state, props.styles || []) : { stops: [], mixed: false },
    [rulerVersion, ruler, props.rawMode]);
  useLayoutEffect(() => {
    const v = view.current;
    if (!v || props.pageLayout) return;
    const measure = () => {
      layoutExactLeading(v, true);
      layoutTabs(v, true);
    };
    const frame = requestAnimationFrame(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(v.dom);
    document.fonts.addEventListener("loadingdone", measure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", measure);
    };
  }, [
    props.pageLayout,
    props.fontSize,
    props.fontFamily,
    namedStyles.css,
    props.defaultTabStopPt,
    props.identity,
  ]);
  const setFont = (name: string, value: any) => {
    const v = editableView();
    if (!v) return;
    command(setTextStyle({ [name]: value }));
  };
  const align = (value: string) => {
    const v = editableView();
    if (!v) return;
    command(setParagraph({ align: value }));
  };
  const justificationMenu = (event: {
    clientX: number;
    clientY: number;
    preventDefault(): void;
    currentTarget: HTMLButtonElement;
  }) => {
    const rect = event.currentTarget.getBoundingClientRect();
    openContextMenu(
      {
        clientX: event.clientX || rect.left,
        clientY: event.clientY || rect.bottom,
        preventDefault: () => event.preventDefault(),
      },
      (Object.keys(justificationModes) as JustificationMode[]).map((mode) => ({
        label: justificationModes[mode],
        radioChecked: formatting?.paragraph.justificationMode === mode,
        run: () => command(setParagraph({
          align: "justify",
          justificationMode: mode === "perceptual" ? null : mode,
        })),
      })),
      { label: "Justification method" },
    );
  };
  const table = (rows: number, columns: number) => {
    const v = editableView();
    if (!v) return;
    insertDocumentTable(rows,columns)(v.state,tr=>v.dispatch(tr));
    setTableDialog(false);
    v.focus();
  };
  return (
    <div
      className={
        "editor-shell" +
        (props.rawMode ? " raw-mode" : "") +
        (props.pageLayout ? " paginated-editor" : "") +
        (props.persistentCaret ? " persistent-caret" : "")
      }
      data-alder-editor={editorScope}
      style={{"--alder-default-tab": props.defaultTabStopPt || 36} as React.CSSProperties}
    >
      <style>{namedStyles.css}</style>
      {pageSetup && <PageSetupDialog initial={pageSetup.initial}
        wholeDocument={!!props.onDocumentPageSettings}
        onClose={()=>{setPageSetup(null);requestAnimationFrame(()=>view.current?.focus());}}
        onApply={(patch,scope)=>{
          if(view.current?.state.doc===pageSetup.doc) {
            if(scope==="document")latest.current.onDocumentPageSettings?.(patch);
            else changePageSettings(pageSetup.position,patch);
          }
          else setRangeWarning("The document changed. Open page settings again.");
          setPageSetup(null);requestAnimationFrame(()=>view.current?.focus());
        }} />}
      {props.pageLayout && props.layoutVisible !== false && !props.rawMode && (ruler || verticalRuler) &&
        <PageRulers view={()=>view.current} layout={props.pageLayout} pages={sheetPages}
          version={rulerVersion} horizontal={ruler} vertical={verticalRuler}
          readingOffset={props.readingRange?.start} onChange={changePageSettings}
          onTableCommand={command} onTableProperties={()=>{const v=editableView();if(v){const initial=selectedTableProperties(v.state);if(initial)setTablePropertiesDialog({initial,doc:v.state.doc,selection:v.state.selection});}}}
          onRunningChange={changeRunningDistances} onProperties={rulerProperties} />}
      {reviewDialog && (
        <ReviewDialog
          doc={reviewDialog.doc}
          selection={reviewDialog.selection}
          preferences={props.review || { tracking: false, author: "" }}
          onPreferences={(value) => props.onReviewPreferences?.(value)}
          book={reviewDialog.book?{...reviewDialog.book,onResolve:(ids,decision)=>{if(latest.current.identity!==reviewDialog.identity)throw Error('The active document changed. Open Review again.');latest.current.reviewBook?.onResolve(reviewDialog.book!.sources,ids,decision);setReviewDialog(null);},onGo:(id,from,to)=>{const saved=reviewDialog.book!.sources.find(s=>s.id===id),current=latest.current.reviewBook?.sources.find(s=>s.id===id);if(latest.current.identity!==reviewDialog.identity||!saved||!current||!parseEditorDocument(current.document).document?.eq(saved.doc))throw Error('The chapter changed. Open Review again before navigating.');latest.current.reviewBook?.onGo(id,from,to);setReviewDialog(null);}}:undefined}
          onClose={() => {
            setReviewDialog(null);
            requestAnimationFrame(() => view.current?.focus());
          }}
          onResolve={(ids, decision) => {
            const v = editableView();
            if (
              !v ||
              latest.current.identity !== reviewDialog.identity ||
              v.state.doc !== reviewDialog.doc
            )
              throw new Error(
                "The document changed. Open Review again before applying this decision.",
              );
            v.dispatch(resolveReviewChanges(v.state, ids, decision));
            v.dispatch(closeHistory(v.state.tr));
            reviewGroup.current = null;
            setReviewDialog({ ...reviewDialog, doc: v.state.doc,...(reviewDialog.book?{book:{...reviewDialog.book,sources:reviewDialog.book.sources.map(s=>s.id===reviewDialog.book!.currentId?{...s,doc:v.state.doc,document:v.state.doc.toJSON()}:s)}}:{}) });
          }}
          onGo={(from, to) => {
            const v = editableView();
            if (v && latest.current.identity === reviewDialog.identity) {
              setReviewDialog(null);
              const select = () => {
                if (view.current === v) {
                  v.dispatch(
                    v.state.tr
                      .setSelection(TextSelection.create(v.state.doc, from, to))
                      .scrollIntoView(),
                  );
                  v.focus();
                }
              };
              select();
              requestAnimationFrame(select);
            }
          }}
        />
      )}
      {commentsDialog && (
        <CommentsDialog
          items={documentComments(commentsDialog.doc)}
          initial={commentsDialog.initial}
          onClose={() => {
            setCommentsDialog(null);
            requestAnimationFrame(() => view.current?.focus());
          }}
          onAdd={(thread) => {
            const v = editableView();
            if (
              !v ||
              latest.current.identity !== commentsDialog.identity ||
              v.state.doc !== commentsDialog.doc
            )
              return false;
            return addDocumentComment(thread)(v.state, (tr) => {
              v.dispatch(tr);
              v.dispatch(closeHistory(v.state.tr));
            });
          }}
          onChange={(id, thread) => {
            const v = editableView();
            if (
              !v ||
              latest.current.identity !== commentsDialog.identity ||
              v.state.doc !== commentsDialog.doc
            )
              return false;
            const ok = changeDocumentComment(id, thread)(v.state, (tr) => {
              v.dispatch(tr);
              v.dispatch(closeHistory(v.state.tr));
            });
            if (ok) setCommentsDialog({ ...commentsDialog, doc: v.state.doc });
            return ok;
          }}
          onReanchor={(id) => {
            const v = editableView(),
              item = documentComments(commentsDialog.doc).find(
                (c) => c.id === id,
              );
            if (
              !v ||
              !item ||
              latest.current.identity !== commentsDialog.identity ||
              v.state.doc !== commentsDialog.doc
            )
              return false;
            const ok = addDocumentComment(item.thread, id)(v.state, (tr) => {
              v.dispatch(tr);
              v.dispatch(closeHistory(v.state.tr));
            });
            if (ok) setCommentsDialog({ ...commentsDialog, doc: v.state.doc });
            return ok;
          }}
          onGo={(id) => {
            const v = editableView();
            if (v && latest.current.identity === commentsDialog.identity)
              goToDocumentComment(id)(v.state, (tr) => v.dispatch(tr));
            setCommentsDialog(null);
            v?.focus();
            requestAnimationFrame(() => {
              if (v && view.current === v) {
                goToDocumentComment(id)(v.state, (tr) => v.dispatch(tr));
                v.focus();
              }
            });
          }}
        />
      )}
      {colourDialog && (
        <TextColourDialog
          onApply={(colour) => {
            command(setTextStyle({ color: colour }));
            setColourDialog(false);
          }}
          onClose={() => {
            setColourDialog(false);
            view.current?.focus();
          }}
        />
      )}
      {bookmarkDialog && (
        <BookmarksDialog
          items={bookmarkDialog.items}
          onClose={() => {
            const origin = view.current;
            setBookmarkDialog(null);
            origin?.focus();
            requestAnimationFrame(() => {
              if (origin && view.current === origin) origin.focus();
            });
          }}
          onAdd={(name) => {
            const v = editableView();
            return (
              !!v &&
              v.state.doc === bookmarkDialog.doc &&
              latest.current.identity === bookmarkDialog.identity &&
              addDocumentBookmark(name)(v.state, (tr) => {
                v.dispatch(tr);
                v.dispatch(closeHistory(v.state.tr));
              })
            );
          }}
          onChange={(id, name) => {
            const v = editableView();
            return (
              !!v &&
              v.state.doc === bookmarkDialog.doc &&
              latest.current.identity === bookmarkDialog.identity &&
              changeDocumentBookmark(id, name)(v.state, (tr) => {
                v.dispatch(tr);
                v.dispatch(closeHistory(v.state.tr));
              })
            );
          }}
          onGo={(id) => {
            const v = editableView();
            if (v && latest.current.identity === bookmarkDialog.identity) {
              goToDocumentBookmark(id)(v.state, (tr) => v.dispatch(tr));
              setBookmarkDialog(null);
              v.focus();
              requestAnimationFrame(() => {
                if (view.current === v) v.focus();
              });
            }
          }}
        />
      )}
      {indexDialog&&<IndexEntriesDialog entries={indexEntries(indexDialog.doc)} ranges={documentBookmarks(indexDialog.doc).filter(b=>b.end!=null&&!b.incomplete)} selection={indexDialog.selection} onClose={()=>{setIndexDialog(null);requestAnimationFrame(()=>view.current?.focus());}} onApply={(value,id)=>{
        const v=editableView();
        if(!v||v.state.doc!==indexDialog.doc||latest.current.identity!==indexDialog.identity)return false;
        return setIndexEntry(value,id)(v.state,tr=>{v.dispatch(tr);v.dispatch(closeHistory(v.state.tr));});
      }} onGo={id=>{const v=editableView(),entry=indexEntries(indexDialog.doc).find(entry=>entry.id===id);if(v&&entry&&v.state.doc===indexDialog.doc){v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(entry.pos))).scrollIntoView());}setIndexDialog(null);requestAnimationFrame(()=>v?.focus());}}/>}
      {notesDialog&&<NotesDialog assets={props.assets} projectId={props.projectId} onCollect={props.onCollectImage||(()=>Promise.reject(new Error("Image collection is unavailable in this view.")))} entries={documentNotes(notesDialog.doc,props.pageLayout?.noteStarts,props.pageLayout?.noteOptions)} initialId={notesDialog.id} styles={props.styles||[]} fontFamily={props.fontFamily||'Cambria'} language={props.language||'en'} onClose={()=>{setNotesDialog(null);requestAnimationFrame(()=>view.current?.focus());}} onApply={(value,id)=>{const v=editableView();if(!v||v.state.doc!==notesDialog.doc||latest.current.identity!==notesDialog.identity)return false;return setDocumentNote(value,id)(v.state,tr=>{v.dispatch(tr);v.dispatch(closeHistory(v.state.tr));});}} onGo={id=>{const v=editableView(),note=documentNotes(notesDialog.doc).find(note=>note.id===id);if(v&&note&&v.state.doc===notesDialog.doc)v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(note.pos))).scrollIntoView());}}/>}
      {captionDialog && (
        <CaptionDialog
          label={captionDialog.label}
          onClose={() => {
            setCaptionDialog(null);
            requestAnimationFrame(() => view.current?.focus());
          }}
          onApply={(label, title, position) => {
            const v = editableView();
            if (
              v &&
              latest.current.identity === captionDialog.identity &&
              !addCaption(
                captionDialog.id,
                label,
                title,
                position,
                latest.current.captionStarts,
              )(v.state, v.dispatch)
            )
              setRangeWarning(
                "This object already has a caption or is no longer available.",
              );
            else if (v) v.dispatch(closeHistory(v.state.tr));
          }}
        />
      )}
      {tableDialog && (
        <InsertTableDialog
          onInsert={table}
          onClose={() => {
            setTableDialog(false);
            requestAnimationFrame(() => view.current?.focus());
          }}
        />
      )}
      {tableProperties && (
        <TableDialog
          initial={tableProperties.initial}
          onClose={() => {
            setTablePropertiesDialog(null);
            view.current?.focus();
          }}
          onApply={(values) => {
            const v = editableView();
            const applied =
              v &&
              v.state.doc === tableProperties.doc &&
              v.state.selection.eq(tableProperties.selection) &&
              setTableProperties(tableProperties.initial.identity, values)(
                v.state,
                v.dispatch,
              );
            if (!applied)
              setRangeWarning(
                "The selected table changed. Select it again to edit its properties.",
              );
            setTablePropertiesDialog(null);
            v?.focus();
          }}
        />
      )}
      {symbolDialog && <SymbolDialog onClose={()=>{setSymbolDialog(null);view.current?.focus();}} onInsert={value=>{
        const v=editableView(); if(!v||v.state.doc!==symbolDialog.doc||latest.current.identity!==symbolDialog.identity)return false;
        const before=v.state.doc;v.dispatch(insertSymbol(v.state,value,symbolDialog.selection,symbolDialog.marks));
        if(v.state.doc===before)return false;v.dispatch(closeHistory(v.state.tr));return true;
      }}/>}
      {shapeDialog && <ShapeDialog initial={shapeDialog.attrs} onClose={()=>{setShapeDialog(null);view.current?.focus();}} onApply={attrs=>{const v=editableView();if(!v||v.state.doc!==shapeDialog.doc||latest.current.identity!==shapeDialog.identity)return false;const before=v.state.doc;putShape(attrs,shapeDialog.id)(v.state,v.dispatch);const changed=v.state.doc!==before;if(changed)v.dispatch(closeHistory(v.state.tr));return changed;}}/>}
      {equationDialog && <EquationDialog initial={equationDialog.node} onClose={()=>{setEquationDialog(null);view.current?.focus();}} onApply={(attrs,description)=>{const v=editableView();if(!v||v.state.doc!==equationDialog.doc||latest.current.identity!==equationDialog.identity)return false;const before=v.state.doc;putEquation(attrs,description,equationDialog.id)(v.state,v.dispatch);const changed=v.state.doc!==before;if(changed)v.dispatch(closeHistory(v.state.tr));return changed;}}/>}
      {formDialog && <FormFieldDialog assets={props.assets} styles={props.styles||[]} projectId={props.projectId} onCollect={props.onCollectImage||(()=>Promise.reject(new Error("Image collection is unavailable in this view.")))} initial={formDialog.node} onClose={()=>{setFormDialog(null);view.current?.focus();}} onApply={(attrs,content,block)=>{const v=editableView();if(!v||v.state.doc!==formDialog.doc||latest.current.identity!==formDialog.identity)return false;const before=v.state.doc;putFormField(attrs,content,formDialog.id,block)(v.state,v.dispatch);const changed=v.state.doc!==before;if(changed)v.dispatch(closeHistory(v.state.tr));return changed;}}/>}
      {textBoxDialog && <TextBoxDialog initial={textBoxDialog.node} onClose={()=>{setTextBoxDialog(null);view.current?.focus();}} onApply={(attrs,content)=>{const v=editableView();if(!v||v.state.doc!==textBoxDialog.doc||latest.current.identity!==textBoxDialog.identity)return false;const result=putTextBox(attrs,content,textBoxDialog.id)(v.state,v.dispatch);if(result)v.dispatch(closeHistory(v.state.tr));return result;}}/>}
      {imageDialog && (
        <ImageDialog
          initial={imageDialog}
          allowWrapping
          assets={props.assets}
          onClose={() => {
            setImageDialog(null);
            view.current?.focus();
          }}
          onApply={(values) => {
            const v = editableView();
            const asset = values.assetId
              ? latest.current.assets.find(
                  (asset) => asset.id === values.assetId,
                )
              : null;
            if (values.assetId && !asset) {
              setRangeWarning("That image is no longer available.");
              return;
            }
            const applied =
              v &&
              setImageProperties(imageDialog.blockId, {
                ...values,
                ...(asset
                  ? {
                      src: `/api/projects/${latest.current.projectId}/assets/${asset.id}`,
                    }
                  : {}),
              })(v.state, v.dispatch);
            setImageDialog(null);
            if (applied && v) v.dispatch(closeHistory(v.state.tr));
            if (!applied)
              setRangeWarning(
                "The selected image changed. Select it again to edit its properties.",
              );
            v?.focus();
          }}
        />
      )}
      {listDialog && (
        <ListDialog
          ordered={listDialog.ordered}
          initial={listDialog}
          onClose={() => {
            setListDialog(null);
            view.current?.focus();
          }}
          onApply={(marker, order, fromItem, continuation, template, currentOnly) => {
            const v = editableView();
            if (
              v &&
              v.state.doc === listDialog.document &&
              latest.current.identity === listDialog.identity
            )
              command(
                applyListOptions(
                  marker,
                  order,
                  fromItem,
                  continuation,
                  template,
                  currentOnly,
                ),
              );
            else
              setRangeWarning(
                "The selected list changed. Select it again to edit its properties.",
              );
            setListDialog(null);
            requestAnimationFrame(() => view.current?.focus());
          }}
        />
      )}
      {sectionDialog && (
        <SectionDialog
          initial={sectionDialog.initial}
          inheritedNotes={sectionNoteOptions(sectionDialog.doc,sectionDialog.pos??sectionDialog.selection.from,props.pageLayout?.noteOptions,props.pageLayout?.noteStarts)}
          editing={sectionDialog.pos !== null}
          onRemove={() => {
            const v = editableView();
            if (
              v &&
              v.state.doc === sectionDialog.doc &&
              sectionDialog.pos !== null
            ) {
              const pos = sectionDialog.pos;
              const tr = v.state.tr.delete(
                pos,
                pos + v.state.doc.nodeAt(pos)!.nodeSize,
              );
              tr.setSelection(
                TextSelection.near(
                  tr.doc.resolve(Math.min(pos, tr.doc.content.size)),
                ),
              );
              v.dispatch(closeHistory(tr).scrollIntoView());
              v.dispatch(closeHistory(v.state.tr));
            } else
              setRangeWarning(
                "The document changed. Open section settings again.",
              );
            setSectionDialog(null);
            requestAnimationFrame(() => view.current?.focus());
          }}
          onClose={() => {
            setSectionDialog(null);
            requestAnimationFrame(() => view.current?.focus());
          }}
          onApply={(value) => {
            const v = editableView();
            if (v && v.state.doc === sectionDialog.doc) {
              const tr = v.state.tr.setSelection(sectionDialog.selection);
              if (sectionDialog.pos === null) {
                const boundary = schema.nodes.section_break.create(value);
                tr.replaceSelectionWith(boundary);
                if (tr.doc.lastChild?.type.name === "section_break")
                  tr.insert(
                    tr.doc.content.size,
                    schema.nodes.paragraph.create(),
                  );
                tr.doc.forEach((node, pos) => {
                  if (node === boundary) {
                    const next = TextSelection.findFrom(
                      tr.doc.resolve(pos + node.nodeSize),
                      1,
                      true,
                    );
                    if (next) tr.setSelection(next);
                  }
                });
              } else
                tr.setNodeMarkup(sectionDialog.pos, undefined, {
                  ...v.state.doc.nodeAt(sectionDialog.pos)!.attrs,
                  ...value,
                });
              v.dispatch(closeHistory(tr).scrollIntoView());
              v.dispatch(closeHistory(v.state.tr));
              v.focus();
            } else
              setRangeWarning(
                "The document changed. Open section settings again.",
              );
            setSectionDialog(null);
            requestAnimationFrame(() => view.current?.focus());
          }}
        />
      )}
      {paragraphDialog && (
        <ParagraphDialog
          initial={paragraphDialog}
          focusTabs={paragraphTabFocus}
          defaultTabStopPt={props.defaultTabStopPt || 36}
          onClose={() => {
            setParagraphDialog(null);
            view.current?.focus();
          }}
          onApply={(values, interval) => {
            const origin = editableView();
            if (origin && interval !== undefined && interval !== (props.defaultTabStopPt || 36)) {
              const commit=(doc:DocNode,text:string)=>latest.current.onChange(doc,text,{defaultTabStopPt:interval});
              let changed=false;
              command((state,dispatch) => {
                changed=setParagraph(values)(state,tr=>{tr.setMeta("projectCommit",commit);dispatch?.(tr);});
                return changed;
              });
              if (!changed) commit(documentJSON(origin.state.doc),projectText(origin.state.doc).text);
            } else command(setParagraph(values));
            setParagraphDialog(null);
            requestAnimationFrame(() => {
              if (origin && view.current === origin) origin.focus();
            });
          }}
        />
      )}
      {(parseError || namedStyles.error || rangeWarning) && (
        <div
          className="editor-source-warning"
          role={parseError ? "alert" : "status"}
          style={{
            padding: "7px 10px",
            background: "#eee0ad",
            color: "#302e25",
            fontSize: 12,
            borderBottom: "1px solid #8b8060",
          }}
        >
          {parseError || namedStyles.error || rangeWarning}
        </div>
      )}
      <WriteToolbar disabled={!!parseError} fileType={props.fileType}>
        {!props.rawMode && (
          <>
            <select
              aria-label="Paragraph type"
              value={
                formatting?.styleId
                  ? `style:${formatting.styleId}`
                  : formatting?.block || ""
              }
              onChange={(e) =>
                e.target.value.startsWith("style:")
                  ? command((state, dispatch) => {
                      dispatch?.(
                        namedStyleTransaction(state, e.target.value.slice(6)),
                      );
                      return true;
                    })
                  : runFormat(
                      e.target.value === "paragraph"
                        ? "body"
                        : `heading${e.target.value}`,
                    )
              }
            >
              <option value="" disabled>
                Mixed
              </option>
              <option value="paragraph">Body</option>
              {[1, 2, 3, 4, 5, 6].map((level) => (
                <option key={level} value={level}>
                  Heading {level}
                </option>
              ))}
              {(props.styles || [])
                .filter((style) => style.kind !== "character")
                .map((style) => (
                  <option key={style.id} value={`style:${style.id}`}>
                    {style.name}
                  </option>
                ))}
              {formatting?.block === "code_block" && (
                <option value="code_block" disabled>
                  Code
                </option>
              )}
            </select>
            <select
              aria-label="Font family"
              title={
                fontCatalogue.missing
                  ? `${currentFont} is unavailable. Displaying ${fontCatalogue.fallback}; the saved font choice is preserved.`
                  : "Font family"
              }
              value={currentFont}
              onChange={(e) => setFont("fontFamily", e.target.value)}
            >
              {!currentFont && (
                <option value="" disabled>
                  Mixed
                </option>
              )}
              {installedFonts.map((f) => (
                <option key={f} value={f}>
                  {f}
                  {f === currentFont && fontCatalogue.missing
                    ? " (unavailable)"
                    : ""}
                </option>
              ))}
            </select>
            <FontSizeField
              value={
                formatting?.fontSize ?? String(editorFontPoints(props.fontSize))
              }
              onApply={(size) => setFont("fontSize", size)}
            />
            <button
              data-help-label={shortcutLabel("Bold (Ctrl+B)")}
              aria-label="Bold"
              aria-pressed={mark("strong")}
              className={mark("strong") ? "active" : ""}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runFormat("strong")}
            >
              <Bold />
            </button>
            <button
              data-help-label={shortcutLabel("Italic (Ctrl+I)")}
              aria-label="Italic"
              aria-pressed={mark("em")}
              className={mark("em") ? "active" : ""}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runFormat("em")}
            >
              <Italic />
            </button>
            <button
              data-help-label={shortcutLabel("Underline (Ctrl+U)")}
              aria-label="Underline"
              aria-pressed={mark("underline")}
              className={mark("underline") ? "active" : ""}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runFormat("underline")}
            >
              <Underline />
            </button>
            <i />
            <button
              data-help-label="Align left"
              aria-label="Align left"
              data-overflow
              aria-pressed={formatting?.align === "left"}
              onClick={() => align("left")}
            >
              <AlignLeft />
            </button>
            <button
              data-help-label="Align centre"
              aria-label="Align centre"
              data-overflow
              aria-pressed={formatting?.align === "center"}
              onClick={() => align("center")}
            >
              <AlignCenter />
            </button>
            <button
              data-help-label="Align right"
              aria-label="Align right"
              data-overflow
              aria-pressed={formatting?.align === "right"}
              onClick={() => align("right")}
            >
              <AlignRight />
            </button>
            <button
              data-help-label="Justify"
              aria-label="Justify"
              aria-haspopup="menu"
              title="Justify. Right-click for justification methods."
              data-overflow
              aria-pressed={formatting?.align === "justify"}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => align("justify")}
              onContextMenu={justificationMenu}
              onKeyDown={(event) => {
                if (
                  event.key === "ContextMenu" ||
                  (event.shiftKey && event.key === "F10")
                ) {
                  justificationMenu({
                    currentTarget: event.currentTarget,
                    clientX: 0,
                    clientY: 0,
                    preventDefault: () => event.preventDefault(),
                  });
                }
              }}
            >
              <AlignJustify />
            </button>
            <button
              data-help-label="Bullet list"
              aria-label="Bullet list"
              data-overflow
              onClick={() => runFormat("bullets")}
            >
              <List />
            </button>
            <button
              data-help-label="Numbered list"
              aria-label="Numbered list"
              data-overflow
              onClick={() => runFormat("numbers")}
            >
              <ListOrdered />
            </button>
            <button
              data-help-label="Block quote"
              aria-label="Block quote"
              data-overflow
              onClick={() => command(wrapIn(schema.nodes.blockquote))}
            >
              <Quote />
            </button>
            <i />
            <button
              data-help-label="Insert image"
              aria-label="Insert image"
              data-overflow
              onClick={props.onImage}
            >
              <ImagePlus />
            </button>
            <button
              data-help-label="Insert table"
              aria-label="Insert table"
              data-overflow
              onClick={() => setTableDialog(true)}
            >
              <Table2 />
            </button>
            <button
              aria-label="More formatting"
              aria-haspopup="menu"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                openContextMenu(
                  {
                    clientX: rect.left,
                    clientY: rect.bottom,
                    preventDefault() {},
                  },
                  formatActions().filter(item=>item.context || new Set([
                    "Tabs…","Text colour…","Copy formatting","Paste formatting","Paste keeping formatting",
                    "Paste matching destination","Paste plain text","Strikethrough","Subscript","Superscript",
                    "Highlight","Clear character formatting","Reset paragraph formatting","Align left","Align center",
                    "Align right","Align justify","Bullet list","Numbered list","Block quote",
                  ]).has(item.label)),
                  { label: "Formatting" },
                );
              }}
            >
              <MoreHorizontal />
            </button>
            {(props.review?.tracking ||
              (view.current && hasReviewChanges(view.current.state.doc))) && (
              <button
                type="button"
                className="review-indicator"
                onMouseDown={(e) => e.preventDefault()}
                onClick={showReview}
              >
                {props.review?.tracking ? "Tracking" : "Review"}
              </button>
            )}
            <button
              data-help-label="Insert link"
              aria-label="Insert link"
              data-overflow
              onClick={props.onLink}
            >
              <Link />
            </button>
            {!props.continuousLayout && <button
              data-help-label="Insert page break"
              aria-label="Insert page break"
              data-overflow
              onClick={() => {
                const v = editableView();
                if (v)
                  v.dispatch(
                    v.state.tr.replaceSelectionWith(
                      schema.nodes.page_break.create(),
                    ),
                  );
              }}
            >
              <WrapText />
            </button>}
          </>
        )}
        <button
          aria-label="Spelling and grammar"
          aria-pressed={spellcheck}
          className={spellcheck ? "active" : ""}
          data-help="Show or hide spelling and grammar checks. Both are hidden during TTS playback."
          onClick={() => setSpellcheck(String(!spellcheck))}
        >
          <SpellCheck />
        </button>
        <select
          aria-label="Case"
          value={caseMode}
          data-help={
            props.caseScope === "document"
              ? "Change case throughout this sandbox draft and future input. Free leaves input unchanged."
              : "Change case in selected text and use this case for new writing. Free leaves input unchanged."
          }
          onChange={(event) => {
            const v = view.current;
            if (!v || blocked.current) return;
            const chosen = event.target.value as CaseMode;
            inputCase.current = chosen;
            setCaseMode(chosen);
            if (chosen === "free") {
              v.focus();
              return;
            }
            // A native dropdown can take focus before selectionchange reaches ProseMirror.
            const live = v.dom.ownerDocument.getSelection();
            if (
              props.caseScope !== "document" &&
              live?.anchorNode &&
              live.focusNode &&
              v.dom.contains(live.anchorNode) &&
              v.dom.contains(live.focusNode)
            ) {
              v.dispatch(
                v.state.tr.setSelection(
                  TextSelection.between(
                    v.state.doc.resolve(
                      v.posAtDOM(live.anchorNode, live.anchorOffset),
                    ),
                    v.state.doc.resolve(
                      v.posAtDOM(live.focusNode, live.focusOffset),
                    ),
                  ),
                ),
              );
            }
            v.dispatch(
              changeCase(
                v.state,
                event.target.value as LetterCase,
                props.caseScope === "document",
              ),
            );
            v.focus();
          }}
        >
          <option value="free">Free</option>
          <option value="sentence">Sentence case</option>
          <option value="lower">lowercase</option>
          <option value="upper">UPPERCASE</option>
          <option value="title">Title Case</option>
        </select>
        <button
          className={showStructure ? "active" : ""}
          data-help-label="Show structure"
          aria-label="Show structure"
          aria-pressed={showStructure}
          disabled={!!props.suppressChecks}
          onClick={props.onToggleStructure}
        >
          <Pilcrow />
        </button>
        {props.onToggleRaw && (
          <button
            type="button"
            aria-label="Raw"
            aria-pressed={!!props.rawMode}
            disabled={props.rawDisabled}
            onClick={props.onToggleRaw}
            data-help="Edit source markup on the document pages. Turn Raw off to return to formatted writing."
          >
            Raw
          </button>
        )}
        <span className="toolbar-spacer" />
        <button
          data-help-label="Undo last change"
          aria-label="Undo last change"
          onClick={() => command(undo)}
        >
          <Undo2 />
        </button>
        <button
          data-help-label="Redo last change"
          aria-label="Redo last change"
          onClick={() => command(redo)}
        >
          <Redo2 />
        </button>
        {props.toolbarContent}
      </WriteToolbar>
      {ruler && !props.rawMode && (
        <ParagraphRuler
          defaultInterval={props.defaultTabStopPt || 36}
          view={() => view.current}
          stops={rulerTabs.stops}
          mixed={rulerTabs.mixed}
          version={rulerVersion}
          paragraph={formatting?.paragraph || {}}
          onProperties={showParagraph}
          onHanging={(value, rtl) => {
            const v = editableView();
            if (!v) return;
            const styles = resolveStyles(latest.current.styles || []);
            setParagraph(node => rulerIndentChange("hangingIndent", value, {
              ...styles.get(node.attrs.styleId),
              ...Object.fromEntries(Object.entries(node.attrs).filter(([, value]) => value != null)),
            }, rtl))(v.state, v.dispatch);
          }}
          onFormat={(attributes) => {
            const v = editableView();
            if (v) setParagraph(attributes)(v.state, v.dispatch);
          }}
          onChange={(tabStops) => {
            const v = editableView();
            if (!v) return;
            const styles = resolveStyles(latest.current.styles || []);
            const before = selectionRulerTabs(v.state, latest.current.styles || []).stops;
            setParagraph(node => {
              const current = paragraphTabs(node, styles);
              const next = applyRulerTabEdit(current, before, tabStops);
              return JSON.stringify(current) === JSON.stringify(next) ? {} : { tabStops: next };
            })(v.state, v.dispatch);
          }}
        />
      )}
      <div
        className={
          "editor-scroll" + (showStructure && !props.rawMode ? " show-structure" : "")
        }
        onScroll={(e) => {
          if (!props.pageLayout) return;

          const page = Math.max(
            0,
            Math.min(
              sheetPages.length - 1,
              pageAtY(
                sheetPages,
                (e.currentTarget.scrollTop + 24) / props.pageLayout.zoom,
                props.pageLayout,
              ),
            ),
          );
          props.onVisiblePage?.(page);
        }}
        style={{
          fontFamily: props.fontFamily || DOCUMENT_FONT,
          fontSize: `${props.fontSize || 16}px`,
        }}
      >
        {props.pageLayout ? (
          <div
            className="flow-display"
            style={{
              width: canvasWidth * props.pageLayout.zoom,
              height:
                pageCanvasHeight(sheetPages, props.pageLayout) *
                props.pageLayout.zoom,
              marginInline: pageInset,
            }}
          >
            <div
              className="flow-canvas"
              onDoubleClick={(event) => {
                const note=(event.target as HTMLElement).closest<HTMLElement>('[data-note-fragment]');
                if(note){event.preventDefault();showNotes(note.dataset.noteFragment);return;}
                const currentPages = measuredPages.current;
                if (!currentPages.length) return;
                const rect = event.currentTarget.getBoundingClientRect(),
                  scale = rect.width / canvasWidth;
                const y = (event.clientY - rect.top) / scale,
                  index = pageAtY(currentPages, y, props.pageLayout!),
                  frame = pageFrame(currentPages, index, props.pageLayout!),
                  insets = pageInsets(frame.layout),
                  local = y - frame.top;
                const part =
                  local < insets.top
                    ? "header"
                    : local > frame.layout.height - insets.bottom &&
                        local < frame.layout.height
                      ? "footer"
                      : null;
                const v = view.current;
                if (!part || !v) return;
                event.preventDefault();
                event.stopPropagation();
                let sectionId: string | undefined =
                  props.pageLayout?.runningSectionId;
                v.state.doc.forEach((node, pos) => {
                  if (
                    pos <= currentPages[index].from &&
                    node.type.name === "section_break"
                  )
                    sectionId = node.attrs.blockId;
                });
                window.dispatchEvent(
                  new CustomEvent("alder-running-matter", {
                    detail: { projectId: props.projectId, sectionId, part,
                      variant:frame.layout.runningMatter ? storyVariant(frame.layout.runningMatter,index,frame.layout.sectionStartPage||0) : "default" },
                  }),
                );
              }}
              style={
                {
                  "--page-width": `${props.pageLayout.width}px`,
                  "--page-height": `${props.pageLayout.height}px`,
                  "--page-margin": `${props.pageLayout.margin}px`,
                  ...pageGeometryCSS(props.pageLayout),
                  "--page-gap": `${PAGE_GAP}px`,
                  "--page-leading": props.pageLayout.lineHeight,
                  width: canvasWidth,
                  minHeight: pageCanvasHeight(sheetPages, props.pageLayout),
                  zoom: 1 / pageDisplayScale,
                  transform: `scale(${props.pageLayout.zoom * pageDisplayScale})`,
                  transformOrigin: "top left",
                } as React.CSSProperties
              }
            >
              <PageSheets
                pages={sheetPages}
                headers={flowHeaders}
                layout={props.pageLayout}
                schema={schema}
                fontVersion={pageFontVersion}
              />
              <div
                className="page-flow"
                ref={host}
                style={{
                  paddingLeft: `calc(var(--page-margin-left) + ${(canvasWidth - props.pageLayout.width) / 2}px)`,
                }}
              />
            </div>
          </div>
        ) : (
          <div
            ref={host}
            style={{
              position: "relative",
              zoom: props.continuousLayout?.zoom,
              "--alder-editor-leading": props.continuousLayout?.lineHeight,
            } as React.CSSProperties}
          />
        )}
      </div>
    </div>
  );
});
import CommentsDialog from "./CommentsDialog";
import ReviewDialog, { type ReviewPreferences } from "./ReviewDialog";
import {
  parseParagraphFormat,
  validParagraphFormatLog,
  type ParagraphFormatLog,
} from "./trackedParagraphFormatting";
import {
  trackReviewTransaction,
  resolveReviewChanges,
  hasReviewChanges,
  editReviewedDocument,
} from "./trackedReview";
import { isHistoryTransaction } from "prosemirror-history";
import {
  revisionMarkSpec,
  isRevisionMark,
  validRevisionStamp,
} from "./trackedChanges";
import { revisionBreakSpec, validRevisionBreak } from "./trackedParagraphs";
import { revisionFormatSpec, validFormatLog } from "./trackedFormatting";
import {
  commentAnchorSpec,
  commentDecorations,
  documentComments,
  addDocumentComment,
  changeDocumentComment,
  goToDocumentComment,
} from "./documentComments";
