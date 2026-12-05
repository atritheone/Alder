export function pagePlayback(view) {
  let port, request = 0;

  function connection() {
    if (port) return port;
    const active = chrome.runtime.connect({ name: "alder-page-reader" });
    port = active;
    active.onMessage.addListener(message => {
      if (port !== active) return;
      if (message.type === "error") {
        stop(message.reason);
        return;
      }
      if (message.request !== request) return;
      if (message.type === "highlight") view.message(message.message);
      if (message.type === "state") {
        if (message.changes.button === null) stop(message.changes.status);
        else view.update(message.changes);
      }
    });
    active.onDisconnect.addListener(() => {
      const reason = chrome.runtime.lastError?.message;
      if (port === active) stop(reason || "Alder’s audio player disconnected. Click the text to try again.");
    });
    return active;
  }

  async function readText(passage) {
    const current = ++request;
    view.message({ type: "clear" });
    view.update({ button: "Pause", status: "Preparing the voice and buffering audio…" });
    try {
      const active = connection();
      const preferences = await chrome.storage.local.get(["voice", "speed", "follow"]);
      if (port === active && current === request) active.postMessage({ action: "read", passage, preferences, request: current });
    } catch (error) {
      if (current === request) stop(error.message);
    }
  }

  function stop(status = "") {
    request++;
    const active = port;
    port = undefined;
    active?.disconnect();
    view.message({ type: "clear" });
    view.update({ button: null, status });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !port || (!changes.speed && !changes.follow)) return;
    port.postMessage({ action: "preferences", preferences: {
      speed: changes.speed?.newValue, follow: changes.follow?.newValue,
    } });
  });

  return {
    readText,
    stop,
    togglePlayback() { port?.postMessage({ action: "toggle" }); },
  };
}
