import { accessKeys, accessMessage, siteAccess } from "./siteAccess";

const NATIVE_HOST = "org.alder.reader";
const WARM_IDLE_MS = 30_000;
const clients = new Map();
const pageOperations = new Set(["hello", "voices", "start", "status", "audio", "stop"]);
const panelOperations = new Set(["hello", "voices"]);
const pending = new Map();
const players = new Set();
let speech, retire, sequence = 0;
let toolbarTab;
let creatingAudio, closingAudio, retireAudio;

const tabKey = tabId => `alderReaderTab:${tabId}`;
const readerPage = sender => sender.tab?.id !== undefined && sender.frameId === 0 && /^https?:\/\//i.test(sender.url || "");

async function tabOpened(tabId) {
  const key = tabKey(tabId);
  return (await chrome.storage.session.get(key))[key] === true;
}

async function enableTab(tabId) {
  await chrome.storage.session.set({ [tabKey(tabId)]: true });
  await chrome.tabs.sendMessage(tabId, { type: "reader-tab-enabled" }, { frameId: 0 }).catch(() => {});
}

async function pageAccess(sender) {
  const settings = await chrome.storage.local.get(accessKeys);
  const access = siteAccess(new URL(sender.url).hostname, settings);
  if (access === "needs-opening" && await tabOpened(sender.tab.id)) return "available";
  return access;
}

async function audioIsOpen() {
  const documentUrl = chrome.runtime.getURL("audio.html");
  const open = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [documentUrl] });
  return open.length > 0;
}

function prepareAudio() {
  creatingAudio ??= (async () => {
    await closingAudio;
    if (await audioIsOpen()) return;
    await chrome.offscreen.createDocument({
      url: "audio.html",
      reasons: ["AUDIO_PLAYBACK", "BLOBS"],
      justification: "Play temporary Alder speech audio and keep the current audio available while paused.",
    });
  })().finally(() => { creatingAudio = undefined; });
  return creatingAudio;
}

function bridgeAudio(page) {
  clearTimeout(retireAudio);
  players.add(page);
  let host;
  let ready;
  let readRequest = 0;
  async function forward(message) {
    if (!players.has(page)) return;
    if (message.action === "read") {
      const current = ++readRequest;
      const access = await pageAccess(page.sender);
      if (!players.has(page) || current !== readRequest) return;
      if (access !== "available") {
        page.postMessage({ type: "error", reason: accessMessage[access] });
        return;
      }
      ready ??= prepareAudio().then(() => {
        if (!players.has(page)) return;
        host = chrome.runtime.connect({ name: "alder-audio-host" });
        host.onMessage.addListener(reply => {
          if (players.has(page)) page.postMessage(reply);
        });
        host.onDisconnect.addListener(() => {
          const reason = chrome.runtime.lastError?.message;
          if (players.has(page)) page.postMessage({ type: "error", reason: reason || "Alder’s audio player closed. Click the text to try again." });
        });
      });
      await ready;
      if (current !== readRequest) return;
    } else {
      if (!ready) return;
      await ready;
    }
    if (players.has(page)) host?.postMessage(message);
  }
  page.onMessage.addListener(message => {
    void forward(message).catch(error => {
      if (players.has(page)) page.postMessage({ type: "error", reason: error.message });
    });
  });
  page.onDisconnect.addListener(() => {
    players.delete(page);
    host?.disconnect();
    if (!players.size) retireAudio = setTimeout(() => {
      closingAudio = (async () => {
        await creatingAudio;
        if (!players.size && await audioIsOpen() && !players.size) await chrome.offscreen.closeDocument();
      })().catch(console.error).finally(() => { closingAudio = undefined; });
    }, 1000);
  });
}

async function readerTab(panelTabId) {
  // A docked panel can have its own window in Chromium-based browsers.
  // Use the tab that received activeTab from the toolbar click during opening.
  const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true, windowType: "normal" });
  const viewingPanel = active?.id !== undefined && (
    active.id === panelTabId || active.url === chrome.runtime.getURL("panel.html")
  );
  const invoked = toolbarTab || (await chrome.storage.session.get("readerToolbarTab")).readerToolbarTab;
  const recent = invoked && Date.now() - invoked.at < 10_000;
  if (invoked && (viewingPanel || recent)) {
    const tab = await chrome.tabs.get(invoked.tabId).catch(() => null);
    const panelOpening = recent && active?.windowId === invoked.windowId && !active.url;
    if (tab?.windowId === invoked.windowId && (tab.active || viewingPanel || panelOpening))
      return { tabId: tab.id, windowId: tab.windowId, url: tab.url };
  }
  return active?.id === undefined || viewingPanel ? null : { tabId: active.id, windowId: active.windowId, url: active.url };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message.type === "reader-tab-opened" && readerPage(sender)) {
    void tabOpened(sender.tab.id).then(respond, () => respond(false));
    return true;
  }
  if (message.type === "reader-tab" && sender.url === chrome.runtime.getURL("panel.html")) {
    void readerTab(sender.tab?.id).then(async tab => {
      if (message.enable && tab) await enableTab(tab.tabId);
      return tab;
    }).then(respond, () => respond(null));
    return true;
  }
});

chrome.tabs.onRemoved.addListener(tabId => {
  void chrome.storage.session.remove(tabKey(tabId)).catch(console.error);
});

function speechPort() {
  if (speech) return speech;
  const port = chrome.runtime.connectNative(NATIVE_HOST);
  speech = port;
  port.onMessage.addListener(reply => {
    if (speech !== port) return;
    const request = pending.get(reply.id);
    if (!request) return;
    pending.delete(reply.id);
    request.port.postMessage({ ...reply, id: request.id });
  });
  port.onDisconnect.addListener(() => {
    if (speech !== port) return;
    const error = chrome.runtime.lastError?.message || "Alder's speech service disconnected.";
    speech = undefined;
    pending.clear();
    for (const client of clients.keys()) {
      client.postMessage({ hostError: error });
      client.disconnect();
    }
    clients.clear();
  });
  return port;
}

chrome.runtime.onConnect.addListener(port => {
  const { sender, name } = port;
  if (sender?.id !== chrome.runtime.id) return;
  if (name === "alder-page-reader" && readerPage(sender)) {
    bridgeAudio(port);
    return;
  }
  const panel = name === "alder-speech-reader" && sender.url === chrome.runtime.getURL("panel.html");
  const player = name === "alder-offscreen-speech" && sender.url === chrome.runtime.getURL("audio.html") && !sender.tab;
  if (!panel && !player) return;
  const operations = player ? pageOperations : panelOperations;
  const client = crypto.randomUUID().replaceAll("-", "");
  clearTimeout(retire);
  clients.set(port, client);
  port.onMessage.addListener(message => {
    if (!Number.isSafeInteger(message.id) || !operations.has(message.data?.op)) return;
    const id = ++sequence;
    pending.set(id, { port, id: message.id });
    try {
      speechPort().postMessage({ id, client, data: message.data });
    } catch (error) {
      pending.delete(id);
      port.postMessage({ id: message.id, error: error.message });
    }
  });
  port.onDisconnect.addListener(() => {
    if (!clients.delete(port)) return;
    for (const [id, request] of pending) if (request.port === port) pending.delete(id);
    if (player) {
      try { speech?.postMessage({ id: ++sequence, client, data: { op: "stop" } }); } catch {}
    }
    if (!clients.size) retire = setTimeout(() => {
      if (clients.size || !speech) return;
      const port = speech;
      speech = undefined;
      try { port.postMessage({ id: ++sequence, data: { op: "shutdown" } }); } catch {}
    }, WARM_IDLE_MS);
  });
});

chrome.action.onClicked.addListener((tab) => {
  if (tab.id === undefined) return;
  toolbarTab = { tabId: tab.id, windowId: tab.windowId, at: Date.now() };
  void chrome.sidePanel.open({ tabId: tab.id }).catch(console.error);
  void enableTab(tab.id).catch(console.error);
  void chrome.storage.session.set({ readerToolbarTab: toolbarTab }).catch(console.error);
});
