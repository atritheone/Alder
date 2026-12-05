export function speechConnection(name, onDisconnect) {
  const port = chrome.runtime.connect({ name });
  const pending = new Map();
  let serial = 0;
  let hostError;

  function close(reason) {
    for (const request of pending.values()) {
      clearTimeout(request.timeout);
      request.reject(new Error(reason));
    }
    pending.clear();
  }

  port.onMessage.addListener(reply => {
    if (reply.hostError) {
      hostError = reply.hostError;
      return;
    }
    const request = pending.get(reply.id);
    if (!request) return;
    clearTimeout(request.timeout);
    pending.delete(reply.id);
    if (reply.error) request.reject(new Error(reply.error));
    else request.resolve(reply.result);
  });
  port.onDisconnect.addListener(() => {
    const reason = hostError || chrome.runtime.lastError?.message || "Alder’s speech service disconnected.";
    close(reason);
    onDisconnect(reason);
  });

  return {
    send(op, fields = {}) {
      return new Promise((resolve, reject) => {
        const id = ++serial;
        port.postMessage({ id, data: { op, ...fields } });
        const timeout = setTimeout(() => {
          pending.delete(id);
          reject(new Error("Alder did not respond. Click the text to try again."));
        }, 15000);
        pending.set(id, { resolve, reject, timeout });
      });
    },
    disconnect() {
      port.disconnect();
      close("Reading ended.");
    },
  };
}
