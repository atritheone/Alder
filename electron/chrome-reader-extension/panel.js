import { speechConnection } from "./speechConnection";
import { accessKeys, accessMessage, parseBlockedDomains } from "./siteAccess";

const byId = id => document.getElementById(id);
const voice = byId("voice"), speed = byId("speed"), follow = byId("follow");
const fromHere = byId("from-here"), selection = byId("selection"), pause = byId("pause");
const stopButton = byId("stop"), reconnect = byId("reconnect");
const connection = byId("connection"), status = byId("status");
const slower = byId("slower"), faster = byId("faster");
const automatic = byId("automatic-reading"), blocked = byId("blocked-domains");
const saveDomains = byId("save-domains"), settingsStatus = byId("site-settings-status");
const minSpeed = 0.25, maxSpeed = 3, speedStep = 0.05;
let playbackSpeed = 1;
let native, pageTab;
let request = 0, voices = [];
let savedDomains = "";

function setSpeed(rate, { save = true, reflect = true } = {}) {
  if (Number.isFinite(rate) && rate >= minSpeed && rate <= maxSpeed) {
    playbackSpeed = rate;
    if (save) void chrome.storage.local.set({ speed: rate });
  }
  if (reflect) speed.value = playbackSpeed;
  slower.disabled = playbackSpeed <= minSpeed;
  faster.disabled = playbackSpeed >= maxSpeed;
}

function stepSpeed(direction) {
  const rate = Number((playbackSpeed + direction * speedStep).toFixed(10));
  setSpeed(Math.min(maxSpeed, Math.max(minSpeed, rate)));
}


function showPageState({ access, button, status: message } = {}) {
  if (access) {
    fromHere.hidden = access !== "needs-opening";
    selection.disabled = access !== "available";
  }
  pause.hidden = stopButton.hidden = !button;
  if (button) pause.textContent = button;
  status.textContent = accessMessage[access] || message || "Click a tinted word on the page to start reading.";
}

async function pageCommand(action, enable = false) {
  const current = ++request;
  try {
    const tab = await chrome.runtime.sendMessage({ type: "reader-tab", enable });
    if (current !== request) return;
    pageTab = tab?.tabId;
    if (pageTab === undefined) throw new Error("Switch to a webpage to use Alder.");
    const target = { tabId: pageTab };
    const message = { type: "reader-page-command", action };
    const send = () => chrome.tabs.sendMessage(target.tabId, message, { frameId: 0 });
    let reply;
    try {
      reply = await send();
    } catch (error) {
      if (current !== request) return;
      await chrome.scripting.executeScript({ target, files: ["page.js"] });
      await chrome.scripting.insertCSS({ target, files: ["highlight.css"] });
      reply = await send();
    }
    if (current !== request) return;
    showPageState(reply);
  } catch (error) {
    if (current !== request) return;
    fromHere.hidden = pageTab === undefined;
    selection.disabled = true;
    const reason = error.message || "";
    const message = /request permission to access|host permission/i.test(reason)
      ? "Set Alder’s Site access to On all sites in Extensions, then refresh this page."
      : /cannot access|cannot be scripted/i.test(reason)
        ? "This browser page does not allow Alder to read it."
        : reason || "Refresh this webpage to start reading.";
    showPageState({ status: message });
  }
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id === chrome.runtime.id && sender.tab?.id === pageTab && sender.frameId === 0 &&
      message.type === "reader-page-state") showPageState(message);
});
chrome.tabs.onActivated.addListener(() => void pageCommand("state"));
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status === "complete" && (pageTab === tabId || tab.active)) void pageCommand("state");
});

async function connect() {
  reconnect.hidden = true;
  connection.textContent = "Connecting to Alder…";
  const port = speechConnection("alder-speech-reader", reason => {
    if (native === port) showConnectionError(reason);
  });
  native = port;
  try {
    const { platform, protocol } = await port.send("hello");
    if (protocol !== 2) throw new Error("Set up Chrome Reader again from the current Alder build.");
    voices = await port.send("voices");
    if (native !== port) return;
    const preferences = await chrome.storage.local.get("voice");
    showVoices(preferences.voice);
    connection.textContent = `Alder connected · ${{ win32: "Windows", darwin: "macOS", linux: "Linux" }[platform] || platform}`;
  } catch (error) {
    if (native !== port) return;
    port.disconnect();
    showConnectionError(error.message);
  }
}

function showConnectionError(reason) {
  native = undefined;
  voice.disabled = true;
  connection.textContent = "Alder unavailable. " + reason;
  reconnect.hidden = false;
}

function showVoices(savedVoice) {
  voice.replaceChildren(...voices.map(item => new Option(item.name, item.id)));
  if (voices.some(item => item.id === savedVoice)) voice.value = savedVoice;
  voice.disabled = !voices.length;
}

fromHere.addEventListener("click", () => void pageCommand("state", true));
selection.addEventListener("click", () => void pageCommand("selection"));
pause.addEventListener("click", () => void pageCommand("toggle"));
stopButton.addEventListener("click", () => void pageCommand("stop"));
reconnect.addEventListener("click", () => void connect());
voice.addEventListener("change", () => void chrome.storage.local.set({ voice: voice.value }));
slower.addEventListener("click", () => stepSpeed(-1));
faster.addEventListener("click", () => stepSpeed(1));
speed.addEventListener("input", () => setSpeed(speed.valueAsNumber, { reflect: false }));
speed.addEventListener("change", () => setSpeed(speed.valueAsNumber));
speed.addEventListener("keydown", (event) => {
  if (event.key === "Enter") setSpeed(speed.valueAsNumber);
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  stepSpeed(event.key === "ArrowUp" ? 1 : -1);
});
follow.addEventListener("change", () => void chrome.storage.local.set({ follow: follow.checked }));

function reflectBlockedDomains(domains, force = false) {
  const update = force || blocked.value === savedDomains;
  savedDomains = (domains || []).join("\n");
  if (update) blocked.value = savedDomains;
  saveDomains.disabled = blocked.value === savedDomains;
}

automatic.addEventListener("change", async () => {
  const checked = automatic.checked;
  try {
    await chrome.storage.local.set({ automaticReading: checked });
  } catch (error) {
    automatic.checked = !checked;
    settingsStatus.textContent = error.message;
  }
});
blocked.addEventListener("input", () => {
  settingsStatus.textContent = "";
  blocked.removeAttribute("aria-invalid");
  saveDomains.disabled = blocked.value === savedDomains;
});
byId("blocked-domains-form").addEventListener("submit", async event => {
  event.preventDefault();
  const { domains, invalid } = parseBlockedDomains(blocked.value);
  if (invalid) {
    blocked.setAttribute("aria-invalid", "true");
    settingsStatus.textContent = `Enter a domain name or website address. Check “${invalid}”.`;
    return;
  }
  try {
    await chrome.storage.local.set({ blockedDomains: domains });
    reflectBlockedDomains(domains, true);
    settingsStatus.textContent = "Blocked domains saved.";
  } catch (error) {
    settingsStatus.textContent = error.message;
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.speed) setSpeed(changes.speed.newValue, { save: false, reflect: document.activeElement !== speed });
  if (changes.follow) follow.checked = changes.follow.newValue !== false;
  if (changes.voice && voices.length) showVoices(changes.voice.newValue);
  if (changes.automaticReading) automatic.checked = changes.automaticReading.newValue !== false;
  if (changes.blockedDomains) reflectBlockedDomains(changes.blockedDomains.newValue);
});
void chrome.storage.local.get(["speed", "follow", ...accessKeys]).then(preferences => {
  setSpeed(preferences.speed, { save: false });
  follow.checked = preferences.follow !== false;
  automatic.checked = preferences.automaticReading !== false;
  reflectBlockedDomains(preferences.blockedDomains, true);
  automatic.disabled = blocked.disabled = false;
}).catch(error => {
  settingsStatus.textContent = error.message;
});
window.addEventListener("pagehide", () => native?.disconnect());
fromHere.disabled = false;
void pageCommand("state", true);
void connect();
