import { spokenWord, nextWordDelay } from "../../frontend/src/wordFollowing";
import { speechConnection } from "./speechConnection";

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const stopSignal = new Error("Reading ended.");

export function readerPlayback(view) {
  const audio = new Audio();
  audio.preservesPitch = true;
  let native, connection, reading, tick, lastWord, audioUrl;
  let playbackSpeed = 1, follow = true, voice;
  const showStatus = status => view.update({ status });

  function connect() {
    if (!native) {
      const port = speechConnection("alder-offscreen-speech", reason => {
        if (native === port) stop(reason + " Use File → Set up Chrome Reader in Alder to repair the connection.");
      });
      native = port;
      connection = port.send("hello").then(async ({ protocol }) => {
        if (protocol !== 2) throw new Error("Set up Chrome Reader again from the current Alder build.");
        return { voices: await port.send("voices") };
      });
    }
    return connection;
  }

  function send(operation, fields) {
    return native.send(operation, fields);
  }

  function setPreferences(preferences) {
    if (Number.isFinite(preferences.speed) && preferences.speed >= 0.25 && preferences.speed <= 3) {
      playbackSpeed = preferences.speed;
      audio.playbackRate = playbackSpeed;
    }
    if (typeof preferences.follow === "boolean") follow = preferences.follow;
    if (typeof preferences.voice === "string") voice = preferences.voice;
  }

  function loadAudio(blob) {
    audio.pause();
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = blob && URL.createObjectURL(blob);
    if (audioUrl) audio.src = audioUrl;
    else {
      audio.removeAttribute("src");
      audio.load();
    }
  }

  function clearAudio() {
    clearTimeout(tick);
    loadAudio();
    lastWord = undefined;
    view.message({ type: "clear" });
  }
  function endReading(keepConnection) {
    const previous = reading;
    reading = undefined;
    previous?.abort.abort();
    clearInterval(previous?.heartbeat);
    if (previous?.id) void native?.send("stop", { reading: previous.id }).catch(() => {});
    if (!keepConnection) {
      native?.disconnect();
      native = connection = undefined;
    }
    clearAudio();
  }
  function stop(status = "") {
    endReading(false);
    view.update({ button: null, status });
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
      view.message(word ? {
        type: "word", start: chunk.sourceStart + word.sourceStart,
        end: chunk.sourceStart + word.sourceEnd, text: word.text, follow, passage: session.passage,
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
    ensureCurrent(session);
    return new Blob(parts, { type: "audio/wav" });
  }
  function requestStatus(session, index) {
    return send("status", {
      reading: session.id, index, playingIndex: session.index, speed: playbackSpeed,
      mode: session.paused ? "paused" : audio.paused ? "buffering" : "playing",
    });
  }
  async function getChunk(session, index) {
    for (;;) {
      ensureCurrent(session);
      const result = await requestStatus(session, index);
      ensureCurrent(session);
      if (result.done) return null;
      if (result.chunk)
        return { ...result.chunk, pause: result.pause, audio: await getAudio(session, result.chunk) };
      await delay(index === session.index && !session.paused ? 80 : 250);
    }
  }
  function waitForPlay(session) {
    if (!session.paused) return;
    return new Promise((resolve, reject) => {
      const signal = session.abort.signal;
      const aborted = () => { session.resume = undefined; reject(stopSignal); };
      signal.addEventListener("abort", aborted, { once: true });
      session.resume = () => {
        signal.removeEventListener("abort", aborted);
        session.resume = undefined;
        resolve();
      };
    });
  }
  async function play(session, chunk) {
    ensureCurrent(session);
    if (session.paused) await waitForPlay(session);
    ensureCurrent(session);
    loadAudio(chunk.audio);
    audio.playbackRate = playbackSpeed;
    session.chunk = chunk;
    try {
      await audio.play();
    } catch (error) {
      ensureCurrent(session);
      if (error.name !== "AbortError") throw error;
    }
    ensureCurrent(session);
    if (session.paused) audio.pause();
    else {
      showStatus(session.truncated ? "Reading the first 16,000 characters." : "Reading…");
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
      audio.addEventListener("error", () => finish(new Error("Alder audio could not play.")), options);
      session.abort.signal.addEventListener("abort", () => finish(stopSignal), options);
      if (session.abort.signal.aborted) finish(stopSignal);
      else if (audio.ended) finish();
    });
    clearTimeout(tick);
    view.message({ type: "clear" });
    session.chunk = undefined;
  }
  async function readText({ text, truncated, passage }) {
    endReading(true);
    const session = {
      abort: new AbortController(), index: 0, paused: false, truncated, passage,
    };
    reading = session;
    view.update({ button: "Pause", status: "Preparing the voice and buffering audio…" });
    try {
      const { voices } = await connect();
      ensureCurrent(session);
      const voiceId = voices.find(item => item.id === voice)?.id || voices[0]?.id;
      if (!voiceId) throw new Error("Alder has no available speech voices.");
      const client = native;
      const result = await client.send("start", { text, voiceId });
      if (reading !== session) {
        void client.send("stop", { reading: result.reading }).catch(() => {});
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
      let chunk = await getChunk(session, 0);
      while (chunk) {
        // Pull one extra chunk while audio is playing so playback can cross the
        // section boundary without waiting on a fresh native message.
        const next = getChunk(session, session.index + 1)
          .then(chunk => ({ chunk }), error => ({ error }));
        await play(session, chunk);
        session.index++;
        showStatus(session.paused ? "Paused." : "Buffering the next passage…");
        const nextChunk = await next;
        ensureCurrent(session);
        if (nextChunk.error) throw nextChunk.error;
        if (nextChunk.chunk && chunk.pause) await delay(chunk.pause * 1000 / playbackSpeed);
        chunk = nextChunk.chunk;
      }
      if (reading === session) stop(truncated ? "End of this passage. Click farther down to continue." : "");
    } catch (error) {
      if (reading === session) stop(error.message);
    }
  }
  async function togglePlayback() {
    const session = reading;
    if (!session) return;
    session.paused = !session.paused;
    view.update({ button: session.paused ? "Play" : "Pause" });
    if (session.id) void requestStatus(session, session.index).catch(() => {});
    if (session.paused) {
      audio.pause();
      clearTimeout(tick);
      showStatus("Paused.");
    } else if (session.chunk && !audio.ended) {
      try {
        await audio.play();
        if (reading === session && !session.paused) {
          showStatus("Reading…");
          highlight(session, session.chunk);
        } else if (reading === session) audio.pause();
      } catch (error) {
        if (reading === session && error.name !== "AbortError") stop(error.message);
      }
    } else {
      session.resume?.();
      showStatus("Buffering audio…");
    }
  }

  return { readText, setPreferences, stop, togglePlayback };
}
