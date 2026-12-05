import { readingInk } from "../../frontend/src/readingInk";
import { pagePlayback } from "./pagePlayback";

(() => {
  if (globalThis.alderReaderLoaded) return;
  globalThis.alderReaderLoaded = true;
  const blocks = "p,li,blockquote,pre,h1,h2,h3,h4,h5,h6,td,th,figcaption,div,section";
  const ignored = "script,style,noscript,template,nav,aside,footer,button,input,select,textarea,[contenteditable]:not([contenteditable=false]),[role=button],[aria-hidden=true],[hidden]";
  const nonInteractiveText = ignored + ",a[href],[role=link],[role=menuitem],summary,label,[data-alder-reader-controls]";
  const highlightName = "alder-current-word";
  const readableName = "alder-readable-text";
  const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
  let snapshot, controls, readable, hovered;
  let anchor, anchorResize, positionFrame, previousWord, inkLayer, animation;
  let inkX = 0, inkY = 0;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const tinted = new Map();
  let passage = 0;
  let lastScroll = -Infinity, followingScroll = -Infinity, pointer;
  const state = { button: null, status: "" };
  const player = pagePlayback({
    message(message) {
      if (message.type === "clear") clear();
      else if (snapshot && message.passage === passage) showWord(message);
    },
    update(changes) {
      Object.assign(state, changes);
      playback();
      void chrome.runtime.sendMessage({ type: "reader-page-state", ...state }).catch(() => {});
    },
  });

  function clear() {
    CSS.highlights.delete(highlightName);
    animation?.clear();
  }
  function visible(node) {
    const parent = node.parentElement;
    return parent && !parent.closest(ignored) &&
      parent.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true });
  }
  function tintTree(root, removed = false) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode();
    while (node) {
      const existing = tinted.get(node);
      if (removed || !node.data.trim() || node.parentElement?.closest(nonInteractiveText)) {
        if (existing) {
          readable.delete(existing);
          tinted.delete(node);
        }
      } else {
        const range = existing || document.createRange();
        range.selectNodeContents(node);
        if (!existing) {
          tinted.set(node, range);
          readable.add(range);
        }
      }
      node = walker.nextNode();
    }
  }
  function enable() {
    if (readable) return;
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", enable, { once: true });
      return;
    }
    readable = new Highlight();
    tintTree(document.body);
    CSS.highlights.set(readableName, readable);
    const observer = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === "childList") {
          for (const node of record.removedNodes) tintTree(node, true);
          for (const node of record.addedNodes) if (node.isConnected) tintTree(node);
        } else tintTree(record.target);
      }
      queuePosition();
    });
    observer.observe(document.body, {
      childList: true, characterData: true, subtree: true, attributes: true,
      attributeFilter: ["aria-hidden", "contenteditable", "hidden", "role", "href"],
    });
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
  function projection(range) {
    const root = range.commonAncestorContainer;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: node => node.nodeType === Node.TEXT_NODE || node.nodeName === "BR"
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
    });
    const points = [], text = [];
    let previousBlock, truncated = false;
    if (range.startContainer.nodeType === Node.TEXT_NODE) walker.currentNode = range.startContainer;
    let node = walker.currentNode.nodeType === Node.TEXT_NODE ? walker.currentNode : walker.nextNode();
    while (node) {
      const parent = node.parentElement;
      if (node.nodeName === "BR" && range.intersectsNode(node) && visible(node)) {
        if (text.length && !/\s/u.test(text.at(-1))) {
          text.push("\n");
          points.push(null);
        }
      } else if (node.nodeType === Node.TEXT_NODE && range.intersectsNode(node) && visible(node)) {
        const start = node === range.startContainer ? range.startOffset : 0;
        const end = node === range.endContainer ? range.endOffset : node.length;
        const block = parent.closest(blocks);
        if (block !== previousBlock && previousBlock && text.length < 15998 && text.length) {
          text.push("\n", "\n");
          points.push(null, null);
        }
        previousBlock = block;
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
  function deliver(range) {
    snapshot = projection(range);
    passage++;
    previousWord = undefined;
    anchor = undefined;
    clear();
    if (!snapshot.text.trim()) return false;
    else {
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
  }
  function wordStart(node, offset) {
    const root = node.parentElement.closest(blocks) || node.parentElement;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: item => item.nodeType === Node.TEXT_NODE || item.nodeName === "BR"
        ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
    });
    walker.currentNode = node;
    const parts = [];
    let prefix = "", previous;
    while (prefix.length < 128 && (previous = walker.previousNode())) {
      if (previous.nodeName === "BR" || previous.parentElement.closest(blocks) !== node.parentElement.closest(blocks)) break;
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
        event.target.closest(nonInteractiveText)) return;
    const caret = document.caretRangeFromPoint(event.clientX, event.clientY);
    const node = caret?.startContainer;
    if (node?.nodeType !== Node.TEXT_NODE || !tinted.has(node) || !visible(node)) return;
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
    const end = node.parentElement.closest("article,main,[role=main]") || document.body;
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

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL("panel.html") ||
        message.type !== "reader-page-command") return;
    if (message.action === "selection") {
      const selection = document.getSelection();
      if (!selection || selection.isCollapsed || !selection.rangeCount || !deliver(selection.getRangeAt(0))) {
        respond({ ...state, status: "Select a visible passage on the page first." });
        return;
      }
      selection.removeAllRanges();
    } else if (message.action === "toggle") {
      void player.togglePlayback();
    } else if (message.action === "stop") player.stop();
    respond(state);
  });
  window.addEventListener("pagehide", () => player.stop());
  enable();
})();
