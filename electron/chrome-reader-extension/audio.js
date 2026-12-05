import { readerPlayback } from "./readerPlayback";

// Native synthesis is shared by all tabs. The last tab to request a passage
// owns playback until it stops, leaves the page, or another tab starts.
let owner, request;
const player = readerPlayback({
  message: message => owner?.postMessage({ type: "highlight", request, message }),
  update: changes => owner?.postMessage({ type: "state", request, changes }),
});

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== "alder-audio-host" || port.sender?.id !== chrome.runtime.id ||
      port.sender.tab) return;
  port.onMessage.addListener(message => {
    if (message.action === "read") {
      if (owner !== port) {
        if (owner) player.stop();
        owner = port;
      }
      request = message.request;
      player.setPreferences({ speed: 1, follow: true, voice: "", ...message.preferences });
      void player.readText(message.passage);
    } else if (owner === port) {
      if (message.action === "preferences") player.setPreferences(message.preferences);
      if (message.action === "toggle") void player.togglePlayback();
    }
  });
  port.onDisconnect.addListener(() => {
    if (owner !== port) return;
    owner = undefined;
    player.stop();
  });
});
