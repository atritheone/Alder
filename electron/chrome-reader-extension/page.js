(() => {
  if (globalThis.alderReaderLoaded) return;
  globalThis.alderReaderLoaded = true;
  const blocks = "p,li,blockquote,pre,h1,h2,h3,h4,h5,h6,td,th,figcaption,div,section";
  const ignored = "script,style,noscript,template,nav,aside,footer,button,input,select,textarea,[contenteditable]:not([contenteditable=false]),[role=button],[aria-hidden=true],[hidden]";
  const highlightName = "alder-current-word";
  const readableName = "alder-readable-text";
  const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
  let active, armed, snapshot, controls, observer, readable;
  const tinted = new Map();
  let passage = 0;
  let lastScroll = -Infinity, followingScroll = -Infinity, pointer;

  function clear() {
    CSS.highlights.delete(highlightName);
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
      if (removed || !node.data.trim() || node.parentElement?.closest(ignored)) {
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
  function enable(port) {
    if (armed === port) return;
    armed = port;
    readable = new Highlight();
    tintTree(document.body);
    CSS.highlights.set(readableName, readable);
    observer ??= new MutationObserver(records => {
      for (const record of records) {
        if (record.type === "childList") {
          for (const node of record.removedNodes) tintTree(node, true);
          for (const node of record.addedNodes) if (node.isConnected) tintTree(node);
        } else tintTree(record.target);
      }
    });
    observer.observe(document.body, {
      childList: true, characterData: true, subtree: true, attributes: true,
      attributeFilter: ["aria-hidden", "contenteditable", "hidden", "role"],
    });
  }
  function disable() {
    armed = null;
    observer?.disconnect();
    tinted.clear();
    readable = undefined;
    CSS.highlights.delete(readableName);
  }
  function playback(state) {
    if (!state) {
      controls?.remove();
      controls = undefined;
      return;
    }
    if (!controls) {
      controls = document.createElement("div");
      controls.dataset.alderReaderControls = "";
      Object.assign(controls.style, { position: "fixed", bottom: "18px", right: "18px", zIndex: "2147483647" });
      const shadow = controls.attachShadow({ mode: "open" });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`
        :host { color-scheme: light dark; }
        div { display: flex; gap: 6px; align-items: center; padding: 6px;
          background: Canvas; color: CanvasText; border: 1px solid GrayText;
          border-radius: 10px; box-shadow: 0 2px 12px #0003; font: 14px system-ui; }
        button { border: 0; border-radius: 6px; padding: 7px 12px; cursor: pointer;
          color: ButtonText; background: ButtonFace; font: inherit; }
        button:first-child { background: #1c584a; color: white; }
        button:focus-visible { outline: 2px solid Highlight; outline-offset: 2px; }
      `);
      shadow.adoptedStyleSheets = [sheet];
      const toolbar = document.createElement("div");
      toolbar.setAttribute("role", "group");
      toolbar.setAttribute("aria-label", "Read with Alder");
      for (const action of ["toggle", "stop"]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = action === "stop" ? "Stop" : "Pause";
        button.addEventListener("click", event => {
          if (event.isTrusted) active?.postMessage({ type: "control", action });
        });
        toolbar.append(button);
      }
      shadow.append(toolbar);
      document.body.append(controls);
    }
    controls.shadowRoot.querySelector("button").textContent = state;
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
    return { text: text.join("").trimEnd(), points, truncated };
  }
  function deliver(port, range) {
    snapshot = projection(range);
    passage++;
    clear();
    if (!snapshot.text.trim()) port.postMessage({ type: "error", message: "Choose visible text in the page." });
    else port.postMessage({ type: "text", text: snapshot.text, truncated: snapshot.truncated, passage });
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
  function click(event) {
    if (!armed || !event.isTrusted || event.button !== 0 || event.ctrlKey || event.metaKey ||
        event.altKey || event.shiftKey || !(event.target instanceof Element) ||
        event.target.closest(ignored + ",[data-alder-reader-controls]")) return;
    if (pointer && Math.hypot(pointer.x - event.clientX, pointer.y - event.clientY) > 6) return;
    const caret = document.caretRangeFromPoint(event.clientX, event.clientY);
    const node = caret?.startContainer;
    if (node?.nodeType !== Node.TEXT_NODE || !node.data.trim() || !visible(node)) return;
    const hit = document.createRange();
    hit.selectNodeContents(node);
    if (![...hit.getClientRects()].some(rect => event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const end = node.parentElement.closest("article,main,[role=main]") || document.body;
    const range = document.createRange();
    range.selectNodeContents(end);
    const start = wordStart(node, caret.startOffset);
    range.setStart(start.node, start.offset);
    deliver(armed, range);
  }
  document.addEventListener("pointerdown", event => {
    pointer = { x: event.clientX, y: event.clientY };
  }, true);
  document.addEventListener("click", click, true);
  document.addEventListener("keydown", (event) => {
    if (armed && event.isTrusted && event.key === "Escape") {
      armed.postMessage({ type: "cancelled" });
      disable();
    }
  }, true);
  document.addEventListener("scroll", () => {
    if (performance.now() - followingScroll > 650) lastScroll = performance.now();
  }, { capture: true, passive: true });

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== "alder-page-reader" || port.sender?.id !== chrome.runtime.id) return;
    active?.disconnect();
    active = port;
    disable();
    snapshot = undefined;
    clear();
    playback(null);
    port.onDisconnect.addListener(() => {
      if (active !== port) return;
      active = snapshot = null;
      disable();
      clear();
      playback(null);
    });
    port.onMessage.addListener((message) => {
      if (active !== port) return;
      if (message.type === "arm") {
        clear();
        enable(port);
      } else if (message.type === "selection") {
        const selection = document.getSelection();
        if (!selection || selection.isCollapsed || !selection.rangeCount)
          port.postMessage({ type: "error", message: "Select a passage on the page first." });
        else {
          deliver(port, selection.getRangeAt(0));
          selection.removeAllRanges();
        }
      } else if (message.type === "clear") {
        clear();
      } else if (message.type === "playback") {
        playback(message.button);
      } else if (message.type === "word" && snapshot && message.passage === passage) {
        const first = snapshot.points[message.start], last = snapshot.points[message.end - 1];
        if (!first?.node.isConnected || !last?.node.isConnected ||
            first.start >= first.node.length || last.end > last.node.length) {
          clear();
          return;
        }
        const range = document.createRange();
        range.setStart(first.node, first.start);
        range.setEnd(last.node, last.end);
        if (range.toString().replace(/\s+/gu, " ") !== message.text) {
          clear();
          return;
        }
        const highlight = new Highlight(range);
        highlight.priority = 1;
        CSS.highlights.set(highlightName, highlight);
        const bounds = range.getBoundingClientRect();
        if (message.follow && performance.now() - lastScroll > 1800 &&
            (bounds.top < 18 || bounds.bottom > innerHeight - 40 || bounds.left < 0 || bounds.right > innerWidth)) {
          followingScroll = performance.now();
          first.node.parentElement.scrollIntoView({
            block: "center", inline: "nearest",
            behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
          });
        }
      }
    });
  });
})();
