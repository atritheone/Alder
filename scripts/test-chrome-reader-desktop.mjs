import { _electron as electron, chromium, expect } from "@playwright/test";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { desktopExecutable } from "./desktop-paths.mjs";
import { closeTestDesktop } from "./close-test-desktop.mjs";

const fixture = await fs.mkdtemp(path.join(os.tmpdir(), "alder-chrome-reader-"));
const data = path.join(fixture, "data");
const hostName = `org.alder.reader.test${randomBytes(8).toString("hex")}`;
const article = "<article style='margin-top:80px;min-height:150vh'><p>Read this carefully before turning the page:</p><p id='paragraph'><strong>Al</strong>der reads these words aloud. Every sentence stays visible as the voice continues reading the rest of the passage.</p><a href='/linked'>Follow this link</a></article>";
const server = createServer((_req, res) => res.writeHead(200, { "Content-Type": "text/html", "Content-Security-Policy": "media-src 'none'" }).end(article));
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const webpage = `http://127.0.0.1:${server.address().port}/`;
const port = process.platform === "win32" ? "reader.cmd" : "reader";
const platform = { win32: "Windows", darwin: "macOS", linux: "Linux" }[process.platform];
const run = promisify(execFile);
const profile = path.join(fixture, "browser");
const nativeTemp = path.join(fixture, "native-temp");
const hostOptions = { windowsHide: true, env: { ...process.env, CHROME_USER_DATA_DIR: profile } };
let app, chrome, extension, host, python;

try {
  app = await electron.launch({
    executablePath: desktopExecutable(),
    args: [".", "--headless-test", `--user-data-dir=${path.join(fixture, "profile")}`],
    env: { ...process.env, ALDER_DATA_DIR: data },
  });
  const desktop = await app.firstWindow();
  await desktop.getByRole("button", { name: "Open", exact: true }).waitFor();
  expect(await desktop.evaluate(() => window.alder.version)).toBe("0.15.0");
  await app.evaluate(({ BrowserWindow, ipcMain }) => {
    // Capture the fixture's copy action without changing the user's clipboard.
    ipcMain.removeHandler("alder:clipboard-write-text");
    ipcMain.handle("alder:clipboard-write-text", (_event, value) => { globalThis.readerCopiedPath = value; });
    BrowserWindow.getAllWindows()[0].webContents.send("alder:command", "chrome-reader-setup");
  });
  const setup = desktop.getByRole("dialog", { name: "Set up Chrome Reader" });
  const folder = setup.getByRole("textbox", { name: "Extension folder" });
  await expect(folder).toHaveValue(path.join(data, "chrome-reader", "extension"));
  extension = await folder.inputValue();
  await folder.selectText();
  expect(await folder.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd))).toBe(extension);
  await setup.getByRole("button", { name: "Copy path" }).click();
  await expect(setup.getByRole("status")).toHaveText("Path copied.");
  expect(await app.evaluate(() => globalThis.readerCopiedPath)).toBe(extension);
  await setup.getByRole("button", { name: "Close" }).click();
  host = path.join(path.dirname(extension), "host.py");
  const launcher = await fs.readFile(path.join(path.dirname(extension), port), "utf8");
  python = process.env.ALDER_TEST_PYTHON || (process.platform === "win32" ? /^"([^"]+)" -I -B/m.exec(launcher)[1] : "python3");
  await run(python, ["-I", "-B", host, "--configure", "--name", hostName], hostOptions);
  await closeTestDesktop(app, data);
  app = undefined;
  await fs.mkdir(nativeTemp);

  const browserExtension = path.join(fixture, "extension");
  await fs.cp(extension, browserExtension, { recursive: true });
  const manifest = JSON.parse(await fs.readFile(path.join(browserExtension, "manifest.json"), "utf8"));
  expect(manifest.name).toBe("Alder");
  expect(Object.keys(manifest.action.default_icon)).toEqual(["16", "32"]);
  for (const [size, filename] of Object.entries(manifest.icons)) {
    const icon = await fs.readFile(path.join(browserExtension, filename));
    expect([icon.readUInt32BE(16), icon.readUInt32BE(20)]).toEqual([Number(size), Number(size)]);
  }
  expect(manifest.host_permissions).toEqual(["http://*/*", "https://*/*"]);
  expect(manifest.content_scripts[0].matches).toEqual(manifest.host_permissions);
  const workerPath = path.join(browserExtension, "worker.js");
  const workerScript = await fs.readFile(workerPath, "utf8");
  expect(workerScript).toContain('"org.alder.reader"');
  await fs.writeFile(workerPath, workerScript.replace('"org.alder.reader"', JSON.stringify(hostName))
    .replace("30_000", "300"));
  const audioPath = path.join(browserExtension, "audio.js");
  const audioScript = await fs.readFile(audioPath, "utf8");
  expect(audioScript).toContain("const audio = new Audio();");
  await fs.writeFile(audioPath, audioScript.replace("const audio = new Audio();", "const audio = globalThis.testAudio = new Audio();")
    + "\n(" + testAudioMessages.toString() + ")();\n");
  const browserOptions = {
    channel: "chromium", headless: true, chromiumSandbox: true,
    env: { ...process.env, TMPDIR: nativeTemp, TMP: nativeTemp, TEMP: nativeTemp },
    args: [`--disable-extensions-except=${browserExtension}`, `--load-extension=${browserExtension}`],
  };
  chrome = await chromium.launchPersistentContext(profile, browserOptions);
  const isReader = worker => new URL(worker.url()).pathname === "/worker.js";
  const worker = chrome.serviceWorkers().find(isReader) ||
    await chrome.waitForEvent("serviceworker", { timeout: 10000, predicate: isReader });
  const idleNativeFiles = async () => (await fs.readdir(nativeTemp)).filter(name => name.startsWith("alder-"));
  const web = await chrome.newPage();
  await web.goto(webpage);
  const tinted = () => web.evaluate(() => CSS.highlights.get("alder-readable-text")?.size);
  await expect.poll(tinted).toBe(3);
  expect(await idleNativeFiles()).toEqual([]);
  await web.evaluate(() => {
    const added = document.createElement("p");
    added.id = "loaded-later";
    added.textContent = "This text arrived after the page loaded.";
    document.querySelector("article").append(added);
  });
  await expect.poll(tinted).toBe(4);
  await web.locator("#loaded-later").evaluate(node => node.remove());
  await expect.poll(tinted).toBe(3);

  const opener = await web.evaluate(() => {
    const range = document.createRange();
    const node = document.querySelector("p").firstChild;
    range.setStart(node, 0);
    range.setEnd(node, 4);
    const rect = range.getBoundingClientRect();
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  });
  const start = [opener.x + opener.width / 2, opener.y + opener.height / 2];
  await web.mouse.move(...start);
  await expect(web.locator("p").first()).toHaveCSS("cursor", "pointer");
  await web.mouse.move(await web.evaluate(() => innerWidth - 12), opener.y + opener.height / 2);
  await expect(web.locator("p").first()).not.toHaveCSS("cursor", "pointer");
  await web.evaluate(() => {
    window.readerWords = [];
    window.readerAnimated = false;
    window.setInterval(() => {
      const highlight = CSS.highlights.get("alder-current-word");
      const text = highlight && [...highlight][0]?.toString();
      if (text && window.readerWords.at(-1) !== text) window.readerWords.push(text);
      if (document.querySelector("[data-alder-reader-ink]")?.getAnimations({ subtree: true }).length)
        window.readerAnimated = true;
    }, 20);
  });

  // Do not open the panel or invoke the extension toolbar action before the first playback.
  const controls = web.getByRole("group", { name: "Read with Alder" });
  const play = controls.getByRole("button", { name: "Play", exact: true });
  const pause = controls.getByRole("button", { name: "Pause", exact: true });
  const stop = controls.getByRole("button", { name: "Stop", exact: true });
  const firstRequestAt = performance.now();
  await web.mouse.click(...start);
  await expect(pause).toBeVisible();
  await expect.poll(() => web.evaluate(() => window.readerWords), {
    timeout: 120000, message: "A single webpage click starts the native voice under strict media CSP",
  }).toContain("Read");
  console.log(`First word without an Alder window or browser panel in ${Math.round(performance.now() - firstRequestAt)} ms.`);
  for (const [button, glyph] of [[pause, "pause"], [stop, "stop"]]) {
    await expect(button).toHaveText("");
    await expect(button).toHaveAttribute("data-glyph", glyph);
  }
  const initialControls = await controls.boundingBox();
  expect(Math.abs(initialControls.x - opener.x)).toBeLessThan(2);
  expect(opener.y - (initialControls.y + initialControls.height)).toBeGreaterThan(0);
  expect(opener.y - (initialControls.y + initialControls.height)).toBeLessThan(8);
  await pause.click();
  await expect(play).toHaveAttribute("data-glyph", "play");
  const pausedWords = await web.evaluate(() => [...window.readerWords]);
  expect(await tinted()).toBe(3);
  await worker.evaluate(() => chrome.storage.local.set({ speed: 1.25 }));
  const audioState = () => worker.evaluate(() => chrome.runtime.sendMessage({ type: "test-audio-state" }));
  await expect.poll(audioState).toMatchObject({ paused: true, pitch: true, rate: 1.25 });
  const savedPosition = (await audioState()).position;
  await expect.poll(() => web.evaluate(() => window.readerWords)).toEqual(pausedWords);
  expect((await audioState()).position).toBe(savedPosition);
  await play.click();
  await expect.poll(audioState).toMatchObject({ paused: false, pitch: true, rate: 1.25 });
  await worker.evaluate(() => chrome.storage.local.set({ speed: 1 }));
  await expect.poll(() => web.evaluate(() => window.readerWords), { timeout: 20000 }).toContain("Alder");
  await expect.poll(() => web.evaluate(() => window.readerAnimated)).toBe(true);
  expect(await controls.boundingBox()).toEqual(initialControls);
  expect(await web.evaluate(() => {
    const paragraph = document.getElementById("paragraph");
    const spoken = getComputedStyle(paragraph, "::highlight(alder-current-word)");
    const readable = getComputedStyle(paragraph, "::highlight(alder-readable-text)");
    return [spoken.backgroundColor, spoken.color, readable.backgroundColor];
  })).toEqual(["rgb(229, 197, 154)", "rgb(31, 31, 31)", "rgba(102, 148, 184, 0.16)"]);
  console.log("Pause, resume and animated highlighting across the colon and paragraph break passed.");

  const position = await web.evaluate(() => {
    const range = document.createRange();
    const node = document.getElementById("paragraph").lastChild;
    const offset = node.data.indexOf("Every");
    range.setStart(node, offset + 1);
    range.setEnd(node, offset + 2);
    const rect = range.getBoundingClientRect();
    window.readerWords.length = 0;
    return [rect.x + rect.width / 2, rect.y + rect.height / 2];
  });
  await web.mouse.click(...position);
  await expect.poll(() => web.evaluate(() => window.readerWords), { timeout: 120000 }).toContain("Every");
  expect((await controls.boundingBox()).x).toBeGreaterThan(initialControls.x + 10);
  await stop.click();
  await expect.poll(() => web.evaluate(() => CSS.highlights.has("alder-current-word"))).toBe(false);
  await expect.poll(idleNativeFiles, { timeout: 15000 }).toEqual([]);
  const audioContexts = () => worker.evaluate(() => chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] }));
  await expect.poll(audioContexts).toEqual([]);
  const measurements = await worker.evaluate(async () => {
    await chrome.offscreen.createDocument({
      url: "audio.html", reasons: ["AUDIO_PLAYBACK", "BLOBS"], justification: "Measure test audio output.",
    });
    try {
      return await chrome.runtime.sendMessage({ type: "test-audio-pitch" });
    } finally {
      await chrome.offscreen.closeDocument();
    }
  });
  expect(measurements.error).toBeUndefined();
  for (const sample of measurements) {
    expect(Math.abs(sample.frequency - 440)).toBeLessThan(12);
    expect(Math.abs(sample.measuredRate - sample.rate)).toBeLessThan(Math.max(0.06, sample.rate * 0.1));
  }
  console.log("Measured the same 440 Hz pitch at 0.25×, 0.75×, 1.5×, and 3×.");

  const secondSite = webpage.replace("127.0.0.1", "localhost");
  await web.goto(secondSite);
  await expect.poll(tinted).toBe(3);
  await expect(web.getByRole("link")).toHaveCSS("cursor", "pointer");
  await web.getByRole("link").click();
  await expect(web).toHaveURL(new URL("linked", secondSite).href);
  await expect.poll(tinted).toBe(3);
  await expect(controls).toHaveCount(0);
  console.log("Reader tint followed cross-site navigation and links remained usable before opening the panel.");

  const panel = await chrome.newPage();
  await panel.goto(new URL("panel.html", worker.url()).href);
  await expect(panel).toHaveTitle("Alder");
  await expect(panel.locator(".titlebar")).toHaveCSS("background-color", "rgb(41, 41, 41)");
  expect(await panel.locator(".titlebar img").evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(panel.locator("#connection")).toHaveText(`Alder connected · ${platform}`, { timeout: 15000 });
  const savedVoice = process.env.ALDER_TEST_READER_VOICE || await panel.locator("#voice").evaluate(select =>
    [...select.options].find(option => option.value !== select.value)?.value || select.value,
  );
  await panel.locator("#voice").selectOption(savedVoice);
  const speed = panel.getByRole("spinbutton", { name: "Speed" });
  await panel.getByRole("button", { name: "Increase speed by 0.05" }).click();
  await expect(speed).toHaveValue("1.05");
  await speed.press("ArrowDown");
  await expect(speed).toHaveValue("1");
  await speed.fill("1.137");
  await expect.poll(() => panel.evaluate(async () => chrome.storage.local.get(["speed", "voice"])))
    .toEqual({ speed: 1.137, voice: savedVoice });
  const panelUrl = panel.url();
  await panel.close();
  await expect.poll(idleNativeFiles, { timeout: 15000 }).toEqual([]);
  await chrome.close();

  chrome = await chromium.launchPersistentContext(profile, browserOptions);
  const newPage = await chrome.newPage();
  await newPage.goto(webpage);
  await expect.poll(() => newPage.evaluate(() => CSS.highlights.get("alder-readable-text")?.size)).toBe(3);
  const reopened = await chrome.newPage();
  await reopened.goto(panelUrl);
  await expect(reopened.locator("#connection")).toHaveText(`Alder connected · ${platform}`, { timeout: 15000 });
  await expect(reopened.locator("#voice")).toHaveValue(savedVoice);
  await expect(reopened.getByRole("spinbutton", { name: "Speed" })).toHaveValue("1.137");
  console.log("Automatic page tint and saved preferences survived a full Chrome restart.");
  await reopened.close();
  await expect.poll(idleNativeFiles, { timeout: 15000 }).toEqual([]);
} finally {
  server.close();
  try {
    await chrome?.close();
  } finally {
    try {
      if (python && host)
        await run(python, ["-I", "-B", host, "--disable", "--name", hostName], hostOptions);
    } finally {
      if (app) await closeTestDesktop(app, data);
    }
  }
}

// This runs only in the fixture's offscreen document, against the real player.
function testAudioMessages() {
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    const audio = globalThis.testAudio;
    if (message.type === "test-audio-state") {
      respond({ paused: audio.paused, pitch: audio.preservesPitch, rate: audio.playbackRate, position: audio.currentTime });
      return;
    }
    if (message.type !== "test-audio-pitch") return;
    async function measure() {
      const context = new AudioContext();
      const sampleRate = context.sampleRate;
      const samples = sampleRate * 3;
      const bytes = new DataView(new ArrayBuffer(44 + samples * 2));
      const tag = (offset, text) => Array.from(text).forEach((char, index) => bytes.setUint8(offset + index, char.charCodeAt(0)));
      tag(0, "RIFF");
      bytes.setUint32(4, 36 + samples * 2, true);
      tag(8, "WAVE");
      tag(12, "fmt ");
      bytes.setUint32(16, 16, true);
      bytes.setUint16(20, 1, true);
      bytes.setUint16(22, 1, true);
      bytes.setUint32(24, sampleRate, true);
      bytes.setUint32(28, sampleRate * 2, true);
      bytes.setUint16(32, 2, true);
      bytes.setUint16(34, 16, true);
      tag(36, "data");
      bytes.setUint32(40, samples * 2, true);
      for (let i = 0; i < samples; i++)
        bytes.setInt16(44 + i * 2, 13000 * Math.sin(2 * Math.PI * 440 * i / sampleRate), true);
      const url = URL.createObjectURL(new Blob([bytes.buffer], { type: "audio/wav" }));
      try {
        const analyser = context.createAnalyser();
        analyser.fftSize = 8192;
        analyser.smoothingTimeConstant = 0;
        context.createMediaElementSource(audio).connect(analyser).connect(context.destination);
        await context.resume();
        const bins = new Float32Array(analyser.frequencyBinCount);
        const results = [];
        for (const rate of [0.25, 0.75, 1.5, 3]) {
          audio.src = url;
          audio.playbackRate = rate;
          await audio.play();
          const start = performance.now();
          const position = audio.currentTime;
          await new Promise(resolve => setTimeout(resolve, 500));
          analyser.getFloatFrequencyData(bins);
          const measuredRate = (audio.currentTime - position) * 1000 / (performance.now() - start);
          const peak = bins.indexOf(Math.max(...bins));
          results.push({ rate, measuredRate, frequency: peak * sampleRate / analyser.fftSize });
          audio.pause();
        }
        return results;
      } finally {
        audio.removeAttribute("src");
        audio.load();
        URL.revokeObjectURL(url);
        await context.close();
      }
    }
    void measure().then(respond, error => respond({ error: error.message }));
    return true;
  });
}
