import { spokenWord, nextWordDelay } from "../../frontend/src/wordFollowing";

const HOST = "org.alder.reader";
const byId = (id) => document.getElementById(id);
const voice = byId("voice"), speed = byId("speed"), follow = byId("follow");
const fromHere = byId("from-here"), selection = byId("selection"), pause = byId("pause");
const stopButton = byId("stop"), reconnect = byId("reconnect");
const connection = byId("connection"), status = byId("status");
const audio = new Audio();
const slower = byId("slower"), faster = byId("faster");
const minSpeed = 0.25, maxSpeed = 3, speedStep = 0.05;
let playbackSpeed = 1;
let native, page, pageTab, reading, serial = 0, sequence = 0, objectUrl;
let lastWord, tick, voices = [];
const pending = new Map();
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const stopSignal = new Error("Reading ended.");

function setSpeed(rate, save = true) {
  if (Number.isFinite(rate) && rate >= minSpeed && rate <= maxSpeed) {
    playbackSpeed = rate;
    audio.playbackRate = rate;
    if (save) void chrome.storage.local.set({ speed: rate });
  }
  speed.value = playbackSpeed;
  slower.disabled = playbackSpeed <= minSpeed;
  faster.disabled = playbackSpeed >= maxSpeed;
}

function stepSpeed(direction) {
  const rate = Number((playbackSpeed + direction * speedStep).toFixed(10));
  setSpeed(Math.min(maxSpeed, Math.max(minSpeed, rate)));
}

function send(op, fields = {}) {
  return new Promise((resolve, reject) => {
    if (!native) return reject(new Error("Connect to Alder first."));
    const id = ++serial;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error("Alder did not respond. Reconnect and try again."));
    }, 15000);
    pending.set(id, { resolve, reject, timeout });
    try {
      native.postMessage({ id, data: { op, ...fields } });
    } catch (error) {
      clearTimeout(timeout);
      pending.delete(id);
      reject(error);
    }
  });
}
function pageMessage(message) {
  try { page?.postMessage(message); } catch {}
}
function clearAudio() {
  clearTimeout(tick);
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = undefined;
  lastWord = undefined;
  pageMessage({ type: "clear" });
}
function stop(message = "Choose how to start reading.") {
  const previous = reading;
  sequence++;
  reading = undefined;
  previous?.abort.abort();
  clearInterval(previous?.heartbeat);
  if (previous?.id) void send("stop", { reading: previous.id }).catch(() => {});
  clearAudio();
  showPlayback(null);
  status.textContent = message;
}
function showPlayback(button) {
  pause.hidden = stopButton.hidden = !button;
  if (button) pause.textContent = button;
  pageMessage({ type: "playback", button });
}
function ensureCurrent(session) {
  if (reading !== session) throw stopSignal;
}
function highlight(session, chunk) {
  clearTimeout(tick);
  if (reading !== session || session.paused || audio.paused) return;
  const word = spokenWord(chunk.timings, audio.currentTime);
  if (word !== lastWord) {
    lastWord = word;
    pageMessage(word ? {
      type: "word", start: chunk.sourceStart + word.sourceStart,
      end: chunk.sourceStart + word.sourceEnd, text: word.text, follow: follow.checked, passage: session.passage,
    } : { type: "clear" });
  }
  tick = setTimeout(() => highlight(session, chunk),
    nextWordDelay(chunk.timings, audio.currentTime, audio.playbackRate));
}
async function getAudio(session, chunk) {
  const parts = [];
  let offset = 0;
  do {
    ensureCurrent(session);
    const result = await send("audio", { reading: session.id, chunk: chunk.id, offset });
    parts.push(Uint8Array.from(atob(result.audio), byte => byte.charCodeAt(0)));
    if (result.next !== null && result.next <= offset) throw new Error("Alder sent incomplete audio.");
    offset = result.next;
  } while (offset !== null);
  return new Blob(parts, { type: "audio/wav" });
}
function requestStatus(session, index) {
  return send("status", {
    reading: session.id, index, playingIndex: session.index, speed: playbackSpeed,
    mode: session.paused ? "paused" : audio.paused ? "buffering" : "playing",
  });
}
async function getChunk(session, index, prime) {
  for (;;) {
    ensureCurrent(session);
    const result = await requestStatus(session, index);
    ensureCurrent(session);
    if (result.done) return null;
    if (result.chunk && (!prime || session.system || result.complete || result.buffered >= 20 * playbackSpeed))
      return { ...result.chunk, pause: result.pause, audio: await getAudio(session, result.chunk) };
    await delay(index === session.index ? 280 : 650);
  }
}
async function play(session, chunk) {
  ensureCurrent(session);
  while (session.paused) {
    await delay(80);
    ensureCurrent(session);
  }
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(chunk.audio);
  audio.src = objectUrl;
  audio.playbackRate = playbackSpeed;
  session.chunk = chunk;
  try {
    await audio.play();
  } catch (error) {
    ensureCurrent(session);
    if (error.name !== "NotAllowedError" && !(error.name === "AbortError" && session.paused)) throw error;
    session.paused = true;
    showPlayback("Play");
    status.textContent = "Press Play to start audio.";
  }
  ensureCurrent(session);
  if (!session.paused) {
    status.textContent = session.truncated ? "Reading the first 16,000 characters." : "Reading…";
    highlight(session, chunk);
  }
  await new Promise((resolve, reject) => {
    const events = new AbortController();
    function finish(error) {
      events.abort();
      if (error) reject(error); else resolve();
    }
    const options = { once: true, signal: events.signal };
    audio.addEventListener("ended", () => finish(), options);
    audio.addEventListener("error", () => finish(new Error("Audio could not play.")), options);
    session.abort.signal.addEventListener("abort", () => finish(stopSignal), options);
    if (session.abort.signal.aborted) finish(stopSignal);
    else if (audio.ended) finish();
  });
  clearTimeout(tick);
  pageMessage({ type: "clear" });
  session.chunk = undefined;
}
async function readText({ text, truncated, passage }) {
  stop("Preparing the voice and buffering audio…");
  const session = {
    abort: new AbortController(), index: 0, paused: false, truncated, passage,
    system: voices.find(item => item.id === voice.value)?.system === true,
  };
  reading = session;
  showPlayback("Pause");
  try {
    const result = await send("start", { text, voiceId: voice.value });
    if (reading !== session) {
      void send("stop", { reading: result.reading }).catch(() => {});
      return;
    }
    session.id = result.reading;
    session.heartbeat = setInterval(() => {
      if (session.chunk || session.paused) {
        void requestStatus(session, session.index).catch(error => {
          if (reading === session) stop(error.message);
        });
      }
    }, 5000);
    let chunk = await getChunk(session, 0, true);
    while (chunk) {
      // Pull one extra chunk while audio is playing so playback can cross the
      // section boundary without waiting on a fresh native message.
      const next = getChunk(session, session.index + 1, false)
        .then(chunk => ({ chunk }), error => ({ error }));
      await play(session, chunk);
      session.index++;
      status.textContent = session.paused ? "Paused." : "Buffering the next passage…";
      const nextChunk = await next;
      ensureCurrent(session);
      if (nextChunk.error) throw nextChunk.error;
      await delay((chunk.pause || 0) * 1000 / playbackSpeed);
      chunk = nextChunk.chunk;
    }
    if (reading === session) stop(truncated ? "End of this passage. Click farther down to continue." : "Reading finished.");
  } catch (error) {
    if (reading === session) stop(error.message);
  }
}
async function onPage(mode, target) {
  stop();
  const task = sequence;
  try {
    const [tab] = target === undefined ? await chrome.tabs.query({ active: true, currentWindow: true }) : [{ id: target }];
    if (tab?.id === undefined || task !== sequence) return;
    if (page && pageTab === tab.id) {
      page.postMessage({ type: "arm" });
      if (mode === "selection") page.postMessage({ type: mode });
      fromHere.hidden = true;
      status.textContent = "Click a word on the page to start reading.";
      return;
    }
    const previousPage = page;
    page = undefined;
    previousPage?.disconnect();
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["page.js"] });
    await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ["highlight.css"] });
    if (task !== sequence) return;
    const port = chrome.tabs.connect(tab.id, { name: "alder-page-reader", frameId: 0 });
    page = port;
    pageTab = tab.id;
    port.onMessage.addListener(message => {
      if (page !== port) return;
      if (message.type === "text") void readText(message);
      else if (message.type === "cancelled") {
        fromHere.hidden = false;
        stop("Click Read from here to enable click-to-read again.");
      }
      else if (message.type === "control" && message.action === "toggle") void togglePlayback();
      else if (message.type === "control" && message.action === "stop") stop();
      else if (message.type === "error") stop(message.message);
    });
    port.onDisconnect.addListener(() => {
      if (page !== port) return;
      page = undefined;
      fromHere.hidden = false;
      stop("The webpage changed. Click the Alder toolbar icon again to continue.");
    });
    if (mode !== "arm") port.postMessage({ type: "arm" });
    port.postMessage({ type: mode });
    fromHere.hidden = true;
    status.textContent = mode === "arm" ? "Click a word on the page to start reading." : "Reading the selected text…";
  } catch {
    if (task === sequence) {
      fromHere.hidden = false;
      stop("Click the Alder toolbar icon on an ordinary webpage to grant access to that tab.");
    }
  }
}
chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== chrome.runtime.id || message.type !== "activate-reader-tab") return;
  void chrome.windows.getCurrent().then(window => {
    if (window.id === message.windowId && native && voices.length && (!page || pageTab !== message.tabId))
      void onPage("arm", message.tabId);
  });
});
async function connect() {
  reconnect.hidden = true;
  connection.textContent = "Connecting to Alder…";
  const port = chrome.runtime.connectNative(HOST);
  native = port;
  port.onMessage.addListener(reply => {
    if (native !== port) return;
    const awaiting = pending.get(reply.id);
    if (!awaiting) return;
    clearTimeout(awaiting.timeout);
    pending.delete(reply.id);
    if (reply.error) awaiting.reject(new Error(reply.error));
    else awaiting.resolve(reply.result);
  });
  port.onDisconnect.addListener(() => {
    if (native !== port) return;
    native = undefined;
    const error = chrome.runtime.lastError?.message || "Alder disconnected.";
    for (const awaiting of pending.values()) {
      clearTimeout(awaiting.timeout);
      awaiting.reject(new Error(error));
    }
    pending.clear();
    voice.disabled = fromHere.disabled = selection.disabled = true;
    connection.textContent = "Alder disconnected";
    stop("Open Alder and use File → Set up Chrome Reader if the connector is missing.");
    const previousPage = page;
    page = undefined;
    previousPage?.disconnect();
    reconnect.hidden = false;
  });
  try {
    const { platform, protocol } = await send("hello");
    if (protocol !== 1) throw new Error("Reload the extension from Alder’s current Chrome Reader folder.");
    voices = await send("voices");
    const preferences = await chrome.storage.local.get(["voice", "speed", "follow"]);
    voice.replaceChildren(...voices.map(item => new Option(item.name, item.id)));
    if (voices.some(item => item.id === preferences.voice)) voice.value = preferences.voice;
    setSpeed(Number(preferences.speed), false);
    follow.checked = preferences.follow !== false;
    connection.textContent = `Alder connected · ${{ win32: "Windows", darwin: "macOS", linux: "Linux" }[platform] || platform}`;
    voice.disabled = fromHere.disabled = selection.disabled = !voices.length;
    if (voices.length) void onPage("arm");
  } catch (error) {
    port.disconnect();
    native = undefined;
    status.textContent = error.message;
    connection.textContent = "Alder unavailable";
    reconnect.hidden = false;
  }
}
fromHere.addEventListener("click", () => void onPage("arm"));
selection.addEventListener("click", () => void onPage("selection"));
stopButton.addEventListener("click", () => stop());
reconnect.addEventListener("click", () => void connect());
voice.addEventListener("change", () => {
  stop();
  void chrome.storage.local.set({ voice: voice.value });
});
slower.addEventListener("click", () => stepSpeed(-1));
faster.addEventListener("click", () => stepSpeed(1));
speed.addEventListener("change", () => setSpeed(speed.valueAsNumber));
speed.addEventListener("keydown", (event) => {
  if (event.key === "Enter") setSpeed(speed.valueAsNumber);
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  stepSpeed(event.key === "ArrowUp" ? 1 : -1);
});
follow.addEventListener("change", () => void chrome.storage.local.set({ follow: follow.checked }));
async function togglePlayback() {
  const session = reading;
  if (!session) return;
  session.paused = !session.paused;
  showPlayback(session.paused ? "Play" : "Pause");
  if (session.paused) {
    audio.pause();
    clearTimeout(tick);
    status.textContent = "Paused.";
  } else if (session.chunk) {
    try {
      await audio.play();
      if (reading === session && !session.paused) {
        status.textContent = "Reading…";
        highlight(session, session.chunk);
      }
    } catch (error) {
      if (reading !== session || session.paused) return;
      if (error.name === "NotAllowedError") {
        session.paused = true;
        showPlayback("Play");
        status.textContent = "Press Play in the side panel to allow audio.";
      } else stop(error.message);
    }
  } else status.textContent = "Buffering audio…";
}
pause.addEventListener("click", () => void togglePlayback());
window.addEventListener("pagehide", () => {
  stop();
  native?.disconnect();
  page?.disconnect();
});
void connect();
