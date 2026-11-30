import type { Node as PMNode } from "prosemirror-model";
import { Plugin } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { createDecorations } from "./decorationTree";
import { indexedDecorations, sameDecorations } from "./indexedDecorations";
import { isJustificationMode } from "./justificationModes";
import {
  composeJustifiedParagraph,
  type MeasuredWord,
} from "./perceptualJustification";
import { resolveStyles } from "./styleResolution";
import type { NamedStyle } from "./types";

type Block = { node: PMNode; pos: number };
type Paint = (pos: number) => Decoration;
type Layout = {
  blocks: (doc: PMNode) => Block[];
  paints: WeakMap<PMNode, Paint[]>;
  current: (doc: PMNode) => DecorationSet;
  refresh: () => void;
  enabled: () => boolean;
};
const layouts = new WeakMap<EditorView, Layout>();
const cssNumber = (value: string) => parseFloat(value) || 0;
const px = (value: number) => `${value.toFixed(5)}px`;

export function justificationLayout(
  styles: () => NamedStyle[] | undefined,
  enabled: () => boolean,
) {
  let doc: PMNode | undefined;
  let definitions: NamedStyle[] | undefined;
  let candidates: Block[] = [];
  let paintedDoc: PMNode | undefined;
  let paintedBlocks: Block[] | undefined;
  let decorations = DecorationSet.empty;
  const paints = new WeakMap<PMNode, Paint[]>();
  const blocks = (next: PMNode) => {
    const current = styles();
    if (doc === next && current === definitions) return candidates;
    doc = next;
    definitions = current;
    candidates = [];
    let resolved: ReturnType<typeof resolveStyles> | undefined;
    try {
      resolved = resolveStyles(current || []);
    } catch {
      // The editor reports invalid style definitions.
    }
    next.descendants((node, pos) => {
      if (!node.isTextblock) return;
      const inherited = resolved?.get(node.attrs.styleId);
      if (
        (node.attrs.align ?? inherited?.align) === "justify" &&
        node.attrs.justificationMode !== "wordSpacing" &&
        !(node.attrs.hyphenation ?? inherited?.hyphenation) &&
        node.textContent.includes(" ") &&
        node.content.content.every(
          (child) =>
            child.isText &&
            !child.marks.some((mark) => mark.type.name === "revision_deletion"),
        )
      )
        candidates.push({ node, pos });
      return false;
    });
    return candidates;
  };
  const current = (next: PMNode) => {
    const eligible = blocks(next);
    if (!enabled()) return DecorationSet.empty;
    if (paintedDoc !== next || paintedBlocks !== eligible) {
      paintedDoc = next;
      paintedBlocks = eligible;
      decorations = createDecorations(
        next,
        eligible.flatMap(({ node, pos }) =>
          (paints.get(node) || []).map((paint) => paint(pos)),
        ),
      );
    }
    return decorations;
  };
  return new Plugin({
    props: { decorations: (state) => indexedDecorations(current(state.doc)) },
    view(view) {
      layouts.set(view, {
        blocks,
        current,
        refresh() {
          paintedDoc = undefined;
        },
        paints,
        enabled,
      });
      return { destroy: () => layouts.delete(view) };
    },
  });
}

type Word = MeasuredWord & { from: number; to: number };
type Run = { from: number; to: number; style: CSSStyleDeclaration };
const typography = (style: CSSStyleDeclaration) =>
  [
    style.fontStyle,
    style.fontVariantCaps,
    style.fontWeight,
    style.fontStretch,
    style.fontSize,
    style.fontFamily,
    style.fontKerning,
    style.letterSpacing,
    style.wordSpacing,
    style.textTransform,
  ].join("|");

function textStyle(
  view: EditorView,
  pos: number,
  fallback: CSSStyleDeclaration,
) {
  const { node, offset } = view.domAtPos(pos, 1);
  const element =
    node instanceof Element
      ? node.children[offset] || node
      : node.parentElement;
  if (!element) return fallback;
  const wrapper = element.closest(".justification-word,.justification-gap");
  return getComputedStyle(wrapper?.parentElement || element);
}

function measureWords(
  text: string,
  runs: Run[],
  context: CanvasRenderingContext2D,
) {
  const words: Word[] = [];
  let runIndex = 0;
  const segmenter = new Intl.Segmenter();
  for (const { 0: value, index } of text.matchAll(/[^ ]+/gu)) {
    const from = index!;
    const to = from + value.length;
    let width = 0,
      left = Infinity,
      right = -Infinity;
    while (runIndex < runs.length && runs[runIndex].from < to) {
      const run = runs[runIndex];
      const { style } = run;
      const piece = text.slice(Math.max(from, run.from), Math.min(to, run.to));
      context.font = `${style.fontStyle} ${style.fontVariantCaps === "small-caps" ? "small-caps " : ""}${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      context.fontKerning = style.fontKerning as CanvasFontKerning;
      context.letterSpacing =
        style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
      context.wordSpacing =
        style.wordSpacing === "normal" ? "0px" : style.wordSpacing;
      const metrics = context.measureText(piece);
      left = Math.min(left, width - metrics.actualBoundingBoxLeft);
      right = Math.max(right, width + metrics.actualBoundingBoxRight);
      width += metrics.width;
      if (run.to > to) break;
      runIndex++;
    }
    const glyphs = /^[\x00-\x7f]+$/.test(value)
      ? value.length
      : [...segmenter.segment(value)].length;
    words.push({
      text: value,
      width,
      left,
      right: width - right,
      glyphs,
      from,
      to,
    });
  }
  return words;
}

function inlinePaint(
  from: number,
  to: number,
  className: string,
  style: string,
): Paint {
  return (pos) =>
    Decoration.inline(pos + 1 + from, pos + 1 + to, {
      nodeName: "span",
      class: className,
      style,
    });
}

function compose(
  node: PMNode,
  style: CSSStyleDeclaration,
  runs: Run[],
  width: number,
  context: CanvasRenderingContext2D,
): Paint[] {
  const text = node.textContent;
  // The reference fits intact LTR words separated by ordinary spaces.
  // Keep the browser's script shaping and wrapping for other text.
  if (
    /^ | $| {2}|(?!\u00a0)[^ \S]|[\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f]|[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(
      text,
    ) ||
    runs.some(({ style }) => style.textTransform !== "none")
  )
    return [];
  const selected: unknown = node.attrs.justificationMode;
  const mode = isJustificationMode(selected) ? selected : "perceptual";
  if (mode === "wordSpacing") return [];
  const indent = cssNumber(style.textIndent);
  const fontSize = cssNumber(style.fontSize);
  if (!(width > Math.max(0, indent) + fontSize) || !fontSize) return [];

  const words = measureWords(text, runs, context);
  context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  context.letterSpacing = "0px";
  context.wordSpacing = "0px";
  const spaceWidth =
    context.measureText(" ").width +
    cssNumber(style.letterSpacing) +
    cssNumber(style.wordSpacing);
  if (
    !(spaceWidth > 0) ||
    words.some(
      (word) =>
        !Number.isFinite(word.left) || word.width > width - Math.max(indent, 0),
    )
  )
    return [];
  if (
    words.reduce(
      (sum, word) => sum + word.width,
      (words.length - 1) * spaceWidth,
    ) +
      indent <
    width - 0.5
  )
    return [];
  const lines = composeJustifiedParagraph(words, {
    width: width - 0.2,
    indent,
    fontSize,
    spaceWidth,
    mode,
  });
  if (lines.length < 2) return [];

  const paint: Paint[] = [
    (pos) =>
      Decoration.node(pos, pos + node.nodeSize, {
        "data-composed-justification": mode,
        style: "white-space:nowrap;text-align-last:start",
      }),
  ];
  for (const line of lines.slice(0, -1)) {
    for (let i = line.from; i < line.to; i++) {
      const word = words[i];
      const tracking =
        (line.tracking[i - line.from] * (word.glyphs - 1)) / word.glyphs;
      if (line.scale !== 1 || tracking) {
        // Zoom changes the advance even when a mark or annotation splits a
        // word into fragments. Inverse vertical scaling keeps the glyph height.
        const scale = line.scale.toFixed(7);
        paint.push(
          inlinePaint(
            word.from,
            word.to,
            "justification-word",
            `display:inline-block;zoom:${scale};letter-spacing:${px(tracking)};transform:scaleY(${1 / line.scale});line-height:calc(1lh / ${scale})`,
          ),
        );
      }
      const gap = line.spaces[i - line.from];
      paint.push(
        inlinePaint(
          word.to,
          word.to + 1,
          "justification-gap",
          gap === undefined
            ? "font-size:0"
            : `display:inline-block;white-space:pre;width:${px(gap)};word-spacing:${px(gap - spaceWidth)}`,
        ),
      );
    }
    const offset = words[line.to].from;
    paint.push((pos) =>
      Decoration.widget(
        pos + 1 + offset,
        () => {
          const marker = document.createElement("span");
          marker.className = "justification-break";
          marker.setAttribute("aria-hidden", "true");
          marker.style.cssText =
            "display:block;height:0;line-height:0;user-select:none;pointer-events:none";
          return marker;
        },
        {
          side: -3,
          marks: [],
          key: "justification-break",
          ignoreSelection: true,
        },
      ),
    );
  }
  return paint;
}

const caches = new WeakMap<
  EditorView,
  WeakMap<PMNode, { key: string; paint: Paint[] }>
>();

/** Run after setting the section or column width and before reading line positions. */
export function layoutJustification(view: EditorView, invalidate = false) {
  const layout = layouts.get(view);
  if (!layout?.enabled() || !view.dom.isConnected) return;
  const { doc } = view.state;
  const blocks = layout.blocks(doc);
  if (!blocks.length) return;
  let cache = caches.get(view);
  if (!cache || invalidate) {
    cache = new WeakMap();
    caches.set(view, cache);
  }
  const old = layout.current(doc);
  const floating = view.dom.querySelector(
    '[data-image-wrap="left"],[data-image-wrap="right"]',
  );
  const roots = [...view.dom.children].filter(
    (element) => !element.classList.contains("ProseMirror-widget"),
  );
  const positions = new Map<number, Element>();
  if (roots.length === doc.childCount)
    doc.forEach((_node, pos, index) => positions.set(pos, roots[index]));
  let context: CanvasRenderingContext2D | null | undefined;
  let changed = false;
  const setPaint = (node: PMNode, paint: Paint[]) => {
    if (!paint.length) {
      changed = layout.paints.delete(node) || changed;
    } else if (layout.paints.get(node) !== paint) {
      layout.paints.set(node, paint);
      changed = true;
    }
  };
  for (const { node, pos } of blocks) {
    const element = positions.get(pos) || view.nodeDOM(pos);
    if (!(element instanceof HTMLElement)) continue;
    const style = getComputedStyle(element);
    if (
      floating ||
      style.direction !== "ltr" ||
      style.textAlign !== "justify" ||
      element.tagName === "PRE" ||
      element.querySelector(".heading-number")
    ) {
      changed = layout.paints.delete(node) || changed;
      continue;
    }
    const width =
      cssNumber(style.width) -
      (style.boxSizing === "border-box"
        ? cssNumber(style.paddingLeft) +
          cssNumber(style.paddingRight) +
          cssNumber(style.borderLeftWidth) +
          cssNumber(style.borderRightWidth)
        : 0);
    const runs: Run[] = [];
    node.forEach((child, offset) => {
      runs.push({
        from: offset,
        to: offset + child.nodeSize,
        style: child.marks.length
          ? textStyle(view, pos + 1 + offset, style)
          : style,
      });
    });
    const key = [
      width,
      style.textIndent,
      typography(style),
      ...runs.map((run) => typography(run.style)),
    ].join("|");
    const cached = cache.get(node);
    if (cached?.key === key) {
      setPaint(node, cached.paint);
      continue;
    }
    context ??= view.dom.ownerDocument.createElement("canvas").getContext("2d");
    if (!context) return;
    const paint = compose(node, style, runs, width, context);
    cache.set(node, { key, paint });
    setPaint(node, paint);
  }
  if (changed) {
    layout.refresh();
    if (!sameDecorations(old, layout.current(doc))) view.updateState(view.state);
  }
}
