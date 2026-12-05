import { readingInk } from "../../frontend/src/readingInk";
import { pagePlayback } from "./pagePlayback";
import { accessKeys, siteAccess } from "./siteAccess";

(() => {
  if (globalThis.alderReaderLoaded) return;
  globalThis.alderReaderLoaded = true;
  const headings = "h1,h2,h3,h4,h5,h6,[role=heading]";
  const paragraphs = "p,blockquote,[role=paragraph]";
  const articles = "article,[role=article]";
  const articleBody = '[itemprop~="articleBody"]';
  const mainContent = "main,[role=main]";
  const proseFlow = `pre,figcaption,td,th,${paragraphs},${headings}`;
  const blocks = `section,div,li,pre,td,th,figcaption,dd,dt,${paragraphs},${headings},${articles},${articleBody},${mainContent}`;
  const shortArticleBlocks = `li,dd,dt,${paragraphs},${headings}`;
  const minimumBlockSize = 64;
  const maximumParagraphEvidence = 96;
  const minimumParagraphEvidence = 16;
  const pageChrome = [
    "nav", "aside", "footer", `header:not(:is(${articles},${articleBody},${mainContent}) header)`,
    "[role=navigation]", "[role=banner]", "[role=contentinfo]", "[role=complementary]",
    "[role=toolbar]", "[role=search]", "[role=menu]", "[role=menubar]", "[role=tablist]",
  ];
  const widgets = [
    "button", "input", "select", "textarea", "summary", "label",
    "[role=button]", "[role=menuitem]", "[role=menuitemcheckbox]", "[role=menuitemradio]",
    "[role=tab]", "[role=checkbox]", "[role=radio]", "[role=switch]", "[role=option]",
    "[role=slider]", "[role=combobox]", "[role=listbox]", "[onclick][tabindex]",
    "[aria-haspopup]:not([aria-haspopup=false])", "[aria-pressed]", "[aria-expanded][aria-controls]",
  ];
  const ignored = [...pageChrome, ...widgets, "script", "style", "noscript", "template", "svg",
    "[contenteditable]:not([contenteditable=false])", "[aria-hidden=true]", "[hidden]",
    "[data-alder-reader-controls]"].join(",");
  const links = "[href],[role=link]";
  const nonInteractiveText = `${ignored},${links}`;
  const highlightName = "alder-current-word";
  const readableName = "alder-readable-text";
  const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
  let snapshot, controls, readable, hovered, observer;
  let anchor, anchorResize, positionFrame, previousWord, inkLayer, animation;
  let inkX = 0, inkY = 0;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const tinted = new Map();
  const textBlocks = new Map();
  const blocksByElement = new Map();
  const articleGroups = new Map();
  const readableBlocks = new Set();
  let passage = 0;
  let lastScroll = -Infinity, followingScroll = -Infinity, pointer;
  const state = { access: null, button: null, status: "" };
  let accessRequest = 0;
  function publishState() {
    void chrome.runtime.sendMessage({ type: "reader-page-state", ...state }).catch(() => {});
  }
  const player = pagePlayback({
    message(message) {
      if (message.type === "clear") clear();
      else if (snapshot && message.passage === passage) showWord(message);
    },
    update(changes) {
      Object.assign(state, changes);
      playback();
      publishState();
    },
  });

  function clear() {
    CSS.highlights.delete(highlightName);
    animation?.clear();
  }
  function composedClosest(node, selector) {
    // Slotted text can render inside a control that isn't its DOM ancestor.
    for (let item = node; item;) {
      if (item instanceof Element && item.matches(selector)) return item;
      item = item.assignedSlot ?? item.parentNode ?? (item instanceof ShadowRoot ? item.host : null);
    }
  }
  function visible(node) {
    const parent = node.parentElement;
    return parent && !composedClosest(node, ignored) &&
      parent.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true });
  }
  function forgetTint(node) {
    const range = tinted.get(node);
    if (!range) return;
    readable.delete(range);
    tinted.delete(node);
  }
  function layoutBlock(parent, displayCache) {
    const prose = parent?.closest(proseFlow);
    if (prose) return prose;
    for (let element = parent; element; element = element.parentElement) {
      if (element.matches(blocks) || element.localName.includes("-")) return element;
      if (!displayCache.has(element)) {
        const { display } = getComputedStyle(element);
        displayCache.set(element, /^(?:block|flow-root|flex|grid|table|list-item|inline-block|inline-flex|inline-grid)$/u.test(display));
      }
      if (displayCache.get(element)) return element;
    }
    return document.body;
  }
  function proseBlock(node, displayCache) {
    const parent = node.parentElement;
    if (!parent || !node.data.trim() || composedClosest(node, ignored)) return;
    const block = layoutBlock(parent, displayCache);
    const link = composedClosest(node, links);
    // Retain ordinary inline links in speech when the surrounding prose qualifies.
    if (!link || (link.matches("a[href]") && block !== link && block.contains(link))) return block;
  }
  function indexTree(root, dirty, displayCache, removed = false) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode();
    while (node) {
      const before = textBlocks.get(node);
      const block = removed ? undefined : proseBlock(node, displayCache);
      if (before && before !== block) {
        blocksByElement.get(before).nodes.delete(node);
        textBlocks.delete(node);
        dirty.add(before);
        forgetTint(node);
      }
      if (block) {
        if (block !== before) {
          if (!blocksByElement.has(block)) blocksByElement.set(block, { nodes: new Set() });
          blocksByElement.get(block).nodes.add(node);
          textBlocks.set(node, block);
        }
        dirty.add(block);
      }
      node = walker.nextNode();
    }
  }
  function proseLength(nodes) {
    let size = 0;
    for (const node of nodes) {
      if (composedClosest(node, links)) continue;
      size += node.data.trim().replace(/\s+/gu, " ").length;
      if (size >= maximumParagraphEvidence) return maximumParagraphEvidence;
    }
    return size;
  }
  function tintBlock(block, nodes, qualifies) {
    if (qualifies) readableBlocks.add(block);
    else readableBlocks.delete(block);
    for (const node of nodes) {
      if (!qualifies || composedClosest(node, links)) {
        forgetTint(node);
        continue;
      }
      let range = tinted.get(node);
      if (!range) {
        range = document.createRange();
        tinted.set(node, range);
        readable.add(range);
      }
      range.selectNodeContents(node);
    }
  }
  function articleContext(block) {
    return block.closest(articles) || block.closest(articleBody) ||
      (block.closest(mainContent) ? block.parentElement?.closest(mainContent + ",div,section") : null);
  }
  function resemblesParagraph(block, nodes) {
    if (block.matches(paragraphs)) return true;
    if (!block.matches("div,section")) return false;
    for (const node of nodes) {
      if (/[.!?。！？]["'”’»」』)\]]*$/u.test(node.data.trim())) return true;
    }
    return false;
  }
  function hasArticleProse(context, blocks) {
    const minimumParagraphs = context.matches(articleBody) ? 1 : 2;
    let paragraphs = 0, size = 0;
    for (const block of blocks) {
      const entry = blocksByElement.get(block);
      if (!entry.paragraph || entry.length < minimumParagraphEvidence) continue;
      paragraphs++;
      size += entry.length;
      if (paragraphs >= minimumParagraphs && size >= minimumParagraphs * minimumBlockSize) return true;
    }
    return false;
  }
  function tintBlocks(dirty) {
    const affected = new Set();
    for (const block of dirty) {
      const entry = blocksByElement.get(block);
      const { nodes, context: previous } = entry;
      const context = nodes.size ? articleContext(block) : null;
      if (previous && previous !== context) {
        articleGroups.get(previous).blocks.delete(block);
        affected.add(previous);
      }
      entry.context = context;
      entry.length = block.matches(headings) ? 0 : proseLength(nodes);
      const substantial = entry.length >= minimumBlockSize;
      entry.paragraph = resemblesParagraph(block, nodes);
      if (context) {
        if (!articleGroups.has(context)) articleGroups.set(context, { blocks: new Set(), recognized: false });
        articleGroups.get(context).blocks.add(block);
        affected.add(context);
      } else tintBlock(block, nodes, substantial);
      if (!nodes.size) blocksByElement.delete(block);
    }
    for (const context of affected) {
      const group = articleGroups.get(context);
      const recognized = hasArticleProse(context, group.blocks);
      for (const block of group.blocks) {
        if (recognized === group.recognized && !dirty.has(block)) continue;
        const { nodes, length, paragraph } = blocksByElement.get(block);
        tintBlock(block, nodes, length >= minimumBlockSize || (recognized && (paragraph || block.matches(shortArticleBlocks))));
      }
      group.recognized = recognized;
      if (!group.blocks.size) articleGroups.delete(context);
    }
  }
  function enable() {
    if (readable || state.access !== "available") return;
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", enable, { once: true });
      return;
    }
    readable = new Highlight();
    const initial = new Set();
    indexTree(document.body, initial, new WeakMap());
    tintBlocks(initial);
    CSS.highlights.set(readableName, readable);
    observer = new MutationObserver(records => {
      const dirty = new Set();
      const displayCache = new WeakMap();
      for (const record of records) {
        if (record.type === "childList") {
          for (const node of record.removedNodes) indexTree(node, dirty, displayCache, true);
          for (const node of record.addedNodes) if (node.isConnected) indexTree(node, dirty, displayCache);
        } else if (record.target.isConnected) indexTree(record.target, dirty, displayCache);
      }
      tintBlocks(dirty);
      queuePosition();
    });
    observer.observe(document.body, {
      childList: true, characterData: true, subtree: true, attributes: true,
      attributeFilter: ["aria-hidden", "aria-haspopup", "aria-pressed", "aria-expanded", "aria-controls",
        "contenteditable", "hidden", "role", "href", "itemprop", "onclick", "tabindex", "slot"],
    });
  }
  function disable() {
    observer?.disconnect();
    observer = undefined;
    readable = undefined;
    tinted.clear();
    textBlocks.clear();
    blocksByElement.clear();
    articleGroups.clear();
    readableBlocks.clear();
    setCursorTarget(null);
    CSS.highlights.delete(readableName);
    player.stop();
    inkLayer?.remove();
    inkLayer = animation = snapshot = anchor = undefined;
  }
  async function refreshAccess() {
    const current = ++accessRequest;
    const settings = await chrome.storage.local.get(accessKeys);
    let access = siteAccess(location.hostname, settings);
    if (access === "needs-opening") {
      const opened = await chrome.runtime.sendMessage({ type: "reader-tab-opened" });
      if (opened) access = "available";
    }
    if (current !== accessRequest || state.access === access) return;
    const wasAvailable = state.access === "available";
    state.access = access;
    if (access === "available") enable();
    else if (wasAvailable) {
      disable();
      return;
    }
    publishState();
  }
  function positionControls() {
    positionFrame = undefined;
    if (!controls) return;
    const rect = anchor?.startContainer.isConnected && anchor.getClientRects()[0];
    const shown = rect && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth;
    controls.style.visibility = shown ? "visible" : "hidden";
    if (!shown) return;
    controls.style.left = `${Math.max(0, Math.min(rect.left, innerWidth - controls.offsetWidth))}px`;
    controls.style.top = `${rect.top - 4}px`;
  }
  function queuePosition() {
    if (controls && positionFrame === undefined) positionFrame = requestAnimationFrame(positionControls);
  }
  function playbackGlyph(button, name) {
    button.dataset.glyph = name.toLowerCase();
    button.setAttribute("aria-label", name);
    button.title = name;
  }
  function playback() {
    if (!state.button && !state.status) {
      controls?.remove();
      controls = undefined;
      anchorResize?.disconnect();
      resetLayout();
      return;
    }
    if (!anchor) return;
    if (!controls) {
      controls = document.createElement("div");
      controls.dataset.alderReaderControls = "";
      const shadow = controls.attachShadow({ mode: "open" });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`
        :host { all: initial; position: fixed; transform: translateY(-100%);
          z-index: 2147483647; color-scheme: light; }
        div { display: flex; gap: 4px; align-items: center; padding: 3px;
          background: #b1b1b1; color: #292929; border: 1px solid #888;
          border-radius: 2px; box-shadow: 0 2px 6px #0003; font: 12px Aptos, system-ui, Arial, sans-serif; }
        [hidden] { display: none !important; }
        [role=status] { position: absolute; left: 100%; bottom: 0; margin-left: 4px; max-width: 240px;
          width: max-content; padding: 6px; border-radius: 2px; background: #292929; color: white; }
        button { width: 28px; height: 26px; display: grid; place-items: center; padding: 0; border: 1px solid #828282;
          border-radius: 2px; cursor: pointer; color: inherit; background: #c9c9c9; font: inherit; }
        button::before { content: ""; width: 12px; height: 12px; background: currentColor; }
        button[data-glyph="pause"]::before { clip-path: polygon(0 0, 33% 0, 33% 100%, 0 100%, 0 0, 67% 0, 100% 0, 100% 100%, 67% 100%, 67% 0); }
        button[data-glyph="play"]::before { clip-path: polygon(12% 0, 100% 50%, 12% 100%); }
        button[data-glyph="stop"]::before { width: 10px; height: 10px; }
        button:hover { background: #dbdbdb; border-color: #5a5a5a; }
        button:focus-visible { outline: 2px solid #5d5d5d; outline-offset: 1px; }
      `);
      shadow.adoptedStyleSheets = [sheet];
      const toolbar = document.createElement("div");
      toolbar.setAttribute("role", "group");
      toolbar.setAttribute("aria-label", "Read with Alder");
      for (const action of ["toggle", "stop"]) {
        const button = document.createElement("button");
        button.type = "button";
        playbackGlyph(button, action === "stop" ? "Stop" : "Pause");
        button.addEventListener("click", event => {
          if (!event.isTrusted) return;
          if (action === "stop") player.stop();
          else void player.togglePlayback();
        });
        toolbar.append(button);
      }
      const notice = document.createElement("span");
      notice.setAttribute("role", "status");
      toolbar.append(notice);
      shadow.append(toolbar);
      document.body.append(controls);
      anchorResize ??= new ResizeObserver(queuePosition);
      anchorResize.observe(anchor.startContainer.parentElement.closest(blocks) || anchor.startContainer.parentElement);
    }
    const [toggle, stop] = controls.shadowRoot.querySelectorAll("button");
    toggle.hidden = !state.button;
    if (state.button) playbackGlyph(toggle, state.button);
    if (state.button) playbackGlyph(stop, "Stop");
    else {
      stop.setAttribute("aria-label", "Dismiss");
      stop.title = "Dismiss";
    }
    const notice = controls.shadowRoot.querySelector("[role=status]");
    notice.textContent = state.status;
    notice.hidden = !state.status || /^(Reading|Paused)/.test(state.status);
    positionControls();
  }
  function projection(range, selected) {
    const root = range.commonAncestorContainer;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: node => node.nodeType === Node.TEXT_NODE || node.nodeName === "BR"
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
    });
    const points = [], text = [];
    const displayCache = new WeakMap();
    let previousBlock, truncated = false;
    if (range.startContainer.nodeType === Node.TEXT_NODE) walker.currentNode = range.startContainer;
    let node = walker.currentNode.nodeType === Node.TEXT_NODE ? walker.currentNode : walker.nextNode();
    while (node) {
      const parent = node.parentElement;
      // Preserve whitespace between inline elements in an eligible paragraph.
      const block = node.nodeType === Node.TEXT_NODE && node.data.trim()
        ? textBlocks.get(node)
        : layoutBlock(parent, displayCache);
      const included = selected || readableBlocks.has(block);
      if (included && node.nodeName === "BR" && range.intersectsNode(node) && visible(node)) {
        if (text.length && !/\s/u.test(text.at(-1))) {
          text.push("\n");
          points.push(null);
        }
      } else if (included && node.nodeType === Node.TEXT_NODE && range.intersectsNode(node) && visible(node)) {
        const start = node === range.startContainer ? range.startOffset : 0;
        const end = node === range.endContainer ? range.endOffset : node.length;
        const sourceBlock = block || layoutBlock(parent, displayCache);
        if (sourceBlock !== previousBlock && previousBlock && text.length < 15998 && text.length) {
          text.push("\n", "\n");
          points.push(null, null);
        }
        previousBlock = sourceBlock;
        let offset = start;
        for (const char of node.data.slice(start, end)) {
          const next = offset + char.length;
          if (/\s/u.test(char)) {
            if (text.length && !/\s/u.test(text.at(-1))) {
              text.push(" ");
              points.push(null);
            }
          } else {
            text.push(char);
            points.push({ node, start: offset, end: next });
          }
          offset = next;
          if (text.length >= 16000) {
            truncated = true;
            break;
          }
        }
      }
      if (truncated) break;
      node = walker.nextNode();
    }
    if (truncated) {
      const boundary = text.findLastIndex(char => /\s/u.test(char));
      if (boundary > 0) text.length = points.length = boundary;
    }
    return { text: text.join("").trimEnd(), characters: text, points, truncated };
  }
  function pageRange(start, end) {
    const first = snapshot.points[start], last = snapshot.points[end - 1];
    if (!first?.node.isConnected || !last?.node.isConnected ||
        first.start >= first.node.length || last.end > last.node.length) return;
    const range = document.createRange();
    range.setStart(first.node, first.start);
    range.setEnd(last.node, last.end);
    return range;
  }
  function deliver(range, selected = false) {
    const next = projection(range, selected);
    if (!next.text.trim()) return false;
    snapshot = next;
    passage++;
    previousWord = undefined;
    anchor = undefined;
    clear();
    for (const word of segmenter.segment(snapshot.text)) {
      if (!word.isWordLike) continue;
      const start = Array.from(snapshot.text.slice(0, word.index)).length;
      anchor = pageRange(start, start + Array.from(word.segment).length);
      break;
    }
    anchor ||= pageRange(0, 1);
    anchorResize?.disconnect();
    controls?.remove();
    controls = undefined;
    void player.readText({ text: snapshot.text, truncated: snapshot.truncated, passage });
    return true;
  }
  function wordStart(node, offset) {
    const displayCache = new WeakMap();
    const root = textBlocks.get(node);
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: item => item.nodeType === Node.TEXT_NODE || item.nodeName === "BR"
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
    });
    walker.currentNode = node;
    const parts = [];
    let prefix = "", previous;
    while (prefix.length < 128 && (previous = walker.previousNode())) {
      if (previous.nodeName === "BR" || (textBlocks.get(previous) || layoutBlock(previous.parentElement, displayCache)) !== root) break;
      if (!visible(previous)) continue;
      prefix = previous.data.slice(-128) + prefix;
      parts.push({ node: previous, start: prefix.length, offset: Math.max(0, previous.length - 128) });
      if (/\s/u.test(previous.data)) break;
    }
    const words = segmenter.segment(prefix + node.data);
    let word = words.containing(prefix.length + offset);
    if (!word?.isWordLike && offset > 0) word = words.containing(prefix.length + offset - 1);
    if (!word?.isWordLike) return { node, offset };
    const distance = prefix.length - word.index;
    if (distance <= 0) return { node, offset: -distance };
    const part = parts.find(item => item.start >= distance);
    return { node: part.node, offset: part.offset + part.start - distance };
  }
  function readableHit(event) {
    if (!readable || !event.isTrusted || !(event.target instanceof Element) ||
        event.composedPath().some(node => node instanceof Element && node.matches(nonInteractiveText))) return;
    const caret = document.caretRangeFromPoint(event.clientX, event.clientY);
    const node = caret?.startContainer;
    if (node?.nodeType !== Node.TEXT_NODE || !tinted.has(node) || composedClosest(node, nonInteractiveText) || !visible(node)) return;
    const hit = document.createRange();
    hit.setStart(node, Math.max(0, caret.startOffset - 1));
    hit.setEnd(node, Math.min(node.length, caret.startOffset + 1));
    if ([...hit.getClientRects()].some(rect => event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom)) return caret;
  }
  function setCursorTarget(target) {
    if (target === hovered) return;
    hovered?.removeAttribute("data-alder-reader-hover");
    hovered = target;
    hovered?.setAttribute("data-alder-reader-hover", "");
  }
  function click(event) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        document.getSelection()?.isCollapsed === false ||
        (pointer && Math.hypot(pointer.x - event.clientX, pointer.y - event.clientY) > 6)) return;
    const caret = readableHit(event);
    if (!caret) return;
    const node = caret.startContainer;
    event.preventDefault();
    event.stopImmediatePropagation();
    const context = blocksByElement.get(textBlocks.get(node))?.context;
    const end = articleGroups.get(context)?.recognized ? context :
      node.parentElement.closest(`${articles},${articleBody},${mainContent}`) || document.body;
    const range = document.createRange();
    range.selectNodeContents(end);
    const start = wordStart(node, caret.startOffset);
    range.setStart(start.node, start.offset);
    deliver(range);
  }
  document.addEventListener("pointermove", event => {
    if (readable) setCursorTarget(readableHit(event) ? event.target : null);
  }, { capture: true, passive: true });
  document.addEventListener("pointerout", event => {
    if (!event.relatedTarget) setCursorTarget(null);
  }, true);
  document.addEventListener("pointerdown", event => {
    pointer = { x: event.clientX, y: event.clientY };
  }, true);
  document.addEventListener("click", click, true);
  document.addEventListener("keydown", (event) => {
    if ((state.button || state.status) && event.isTrusted && event.key === "Escape") player.stop();
  }, true);
  document.addEventListener("scroll", () => {
    if (performance.now() - followingScroll > 650) lastScroll = performance.now();
    moveInkWithText();
    queuePosition();
  }, { capture: true, passive: true });
  window.addEventListener("resize", resetLayout, { passive: true });
  document.fonts.addEventListener("loadingdone", resetLayout);
  motion.addEventListener("change", resetLayout);

  function resetLayout() {
    previousWord = undefined;
    animation?.clear();
    inkX = inkY = 0;
    inkLayer?.style.removeProperty("translate");
    queuePosition();
  }
  function inkBox(rect) {
    return { left: rect.left - inkX, right: rect.right - inkX, top: rect.top - inkY, height: rect.height };
  }
  function moveInkWithText() {
    if (!previousWord || !inkLayer) return;
    if (!previousWord.range.startContainer.isConnected) {
      resetLayout();
      return;
    }
    const rect = previousWord.range.getBoundingClientRect();
    inkX = rect.left - previousWord.box.left;
    inkY = rect.top - previousWord.box.top;
    inkLayer.style.translate = `${inkX}px ${inkY}px`;
  }
  function darkSurface(element) {
    for (let node = element; node; node = node.parentElement) {
      const channels = getComputedStyle(node).backgroundColor.match(/^rgba?\(([^)]+)\)$/)?.[1].split(",").map(Number);
      if (channels && (channels[3] ?? 1) > 0.5) {
        const [red, green, blue] = channels;
        return 0.213 * red + 0.715 * green + 0.072 * blue < 128;
      }
    }
    return false;
  }
  function animateWord(range, bounds, start, end) {
    if (motion.matches) return;
    const rects = [...range.getClientRects()].filter(rect => rect.width && rect.height);
    if (!rects.length || rects.some(rect => Math.abs(rect.top - rects[0].top) > bounds.height * 0.4)) {
      resetLayout();
      return;
    }
    if (!inkLayer) {
      inkLayer = document.createElement("div");
      inkLayer.dataset.alderReaderInk = "";
      inkLayer.setAttribute("aria-hidden", "true");
      const release = document.createElement("span"), ink = document.createElement("span");
      inkLayer.append(release, ink);
      document.body.append(inkLayer);
      animation = readingInk(ink, release);
    }
    const box = inkBox(bounds);
    const parent = range.startContainer.parentElement;
    const dark = previousWord?.parent === parent ? previousWord.dark : darkSurface(parent);
    inkLayer.style.mixBlendMode = dark ? "lighten" : "darken";
    if (dark) {
      // On dark pages the lighter ink must leave the current word's dark glyphs visible.
      const { left, top, right, height } = box;
      const bottom = top + height;
      inkLayer.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${left}px ${top}px, ${right}px ${top}px, ${right}px ${bottom}px, ${left}px ${bottom}px, ${left}px ${top}px)`;
    } else inkLayer.style.removeProperty("clip-path");
    const time = performance.now();
    const old = previousWord;
    const continuous = old && time - old.time < 1600 && start >= old.end && start - old.end <= 8 &&
      !/\S/u.test(snapshot.characters.slice(old.end, start).join(""));
    animation.draw(box, continuous ? { box: old.box, elapsed: time - old.time } : undefined, inkBox);
    previousWord = { box, end, time, range, parent, dark };
  }

  function showWord(message) {
    const range = pageRange(message.start, message.end);
    if (!range || range.toString().replace(/\s+/gu, " ") !== message.text) {
      clear();
      return;
    }
    const highlight = new Highlight(range);
    highlight.priority = 1;
    CSS.highlights.set(highlightName, highlight);
    const bounds = range.getBoundingClientRect();
    animateWord(range, bounds, message.start, message.end);
    if (message.follow && performance.now() - lastScroll > 1800 &&
        (bounds.top < 18 || bounds.bottom > innerHeight - 40 || bounds.left < 0 || bounds.right > innerWidth)) {
      followingScroll = performance.now();
      range.startContainer.parentElement.scrollIntoView({
        block: "center", inline: "nearest",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
    }
  }

  async function panelCommand(action) {
    await refreshAccess();
    if (state.access !== "available") return state;
    if (action === "selection") {
      const selected = document.getSelection();
      if (!selected || selected.isCollapsed || !selected.rangeCount || !deliver(selected.getRangeAt(0), true)) {
        return { ...state, status: "Select a visible passage on the page first." };
      }
      selected.removeAllRanges();
    } else if (action === "toggle") player.togglePlayback();
    else if (action === "stop") player.stop();
    return state;
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === "reader-tab-enabled") void refreshAccess().catch(console.error);
    if (message.type !== "reader-page-command" || sender.url !== chrome.runtime.getURL("panel.html")) return;
    void panelCommand(message.action).then(respond, error => respond({ status: error.message }));
    return true;
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && accessKeys.some(key => key in changes)) void refreshAccess().catch(console.error);
  });
  window.addEventListener("pagehide", () => player.stop());
  window.addEventListener("pageshow", event => {
    if (event.persisted) void refreshAccess().catch(console.error);
  });
  void refreshAccess().catch(console.error);
})();
