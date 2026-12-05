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
const articleTintCount = 5;
const article = `<section>
  <h2 id="listing-heading">A long headline that would otherwise meet the minimum length required for a paragraph</h2>
  <div role="heading">Latest stories</div>
  <div id="short-line">Short label</div>
</section>
<article style="margin-top:36px;min-height:150vh">
  <p>Read this carefully and follow the details in the first paragraph before turning the page:<store-link href="/linked">Controlmarker</store-link></p>
  <aside>Skipmarker</aside>
  <div id="article-quote">“Proceed carefully,” she said.</div>
  <h2 id="article-heading">Next section</h2>
  <p id="paragraph"><strong>Al</strong>der reads these words aloud. Every sentence stays visible as the voice continues reading the rest of the passage.</p>
  <a href="/linked">Follow this link</a>
</article>`;
const controlPage = `<header>
  <div role="toolbar"><span>Page controls use descriptive text that can be longer than some short article passages.</span></div>
</header>
<div id="custom-controls">
  <store-link id="custom-library" href="/linked">Library and listening history</store-link>
  <store-link href="/linked">View the items on your wish list</store-link>
  <menu-trigger aria-haspopup="menu">Help and account settings</menu-trigger>
</div>
<div>
  <span style="display:block">Save on your annual plan today.</span>
  <span style="display:block">Twelve credits are available for less.</span>
</div>
<div>
  <copy-line>A promotion has its own short headline.</copy-line>
  <copy-line>The next independent line describes the offer.</copy-line>
</div>
<action-surface id="shadow-control">This long slotted caption belongs to a custom button and should continue to act like one.</action-surface>
<script>
  document.querySelector("#custom-library").addEventListener("click", () => location.assign("/linked"));
  const root = document.querySelector("#shadow-control").attachShadow({mode: "open"});
  const button = document.createElement("button");
  button.append(document.createElement("slot"));
  button.addEventListener("click", () => { button.dataset.activated = "yes"; });
  root.append(button);
</script>`;
const server = createServer((req, res) => res
  .writeHead(200, { "Content-Type": "text/html", "Content-Security-Policy": "media-src 'none'" })
  .end(req.url === "/controls" ? controlPage : article));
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
    .replace(/(?:const|var) WARM_IDLE_MS = [^;]+;/u, "var WARM_IDLE_MS = 300;")
    .replace("void chrome.sidePanel.open({ tabId: tab.id }).catch(console.error);", ""));
  const audioPath = path.join(browserExtension, "audio.js");
  const audioScript = await fs.readFile(audioPath, "utf8");
  expect(audioScript).toContain("const audio = new Audio();");
  await fs.writeFile(audioPath, audioScript.replace("const audio = new Audio();", "const audio = globalThis.testAudio = new Audio();")
    + "\n(" + testAudioMessages.toString() + ")();\n");
  const browserOptions = {
    channel: "chromium", headless: true, chromiumSandbox: true,
    env: { ...process.env, TMPDIR: nativeTemp, TMP: nativeTemp, TEMP: nativeTemp },
    args: [
      `--disable-extensions-except=${browserExtension}`, `--load-extension=${browserExtension}`,
      "--enable-unsafe-extension-debugging", "--no-proxy-server",
      "--host-resolver-rules=MAP blocked.test 127.0.0.1, MAP *.blocked.test 127.0.0.1, MAP notblocked.test 127.0.0.1",
    ],
  };
  chrome = await chromium.launchPersistentContext(profile, browserOptions);
  const isReader = worker => new URL(worker.url()).pathname === "/worker.js";
  const worker = chrome.serviceWorkers().find(isReader) ||
    await chrome.waitForEvent("serviceworker", { timeout: 10000, predicate: isReader });
  const idleNativeFiles = async () => (await fs.readdir(nativeTemp)).filter(name => name.startsWith("alder-"));
  const web = await chrome.newPage();
  await web.goto(webpage);
  const tinted = () => web.evaluate(() => CSS.highlights.get("alder-readable-text")?.size);
  await expect.poll(tinted).toBe(articleTintCount);
  expect(await idleNativeFiles()).toEqual([]);
  expect(await web.evaluate(() => {
    const ranges = [...CSS.highlights.get("alder-readable-text")];
    return ["article-quote", "article-heading", "listing-heading", "short-line"].map(id =>
      ranges.some(range => document.getElementById(id).contains(range.startContainer)));
  })).toEqual([true, true, false, false]);
  await expect(web.locator("#listing-heading")).not.toHaveCSS("cursor", "pointer");
  await web.locator("#short-line").click({ position: { x: 8, y: 7 } });
  await expect(web.getByRole("group", { name: "Read with Alder" })).toHaveCount(0);
  await web.evaluate(() => {
    const added = document.createElement("div");
    added.id = "loaded-later";
    added.textContent = "Short update.";
    document.body.append(added);
  });
  await expect.poll(tinted).toBe(articleTintCount);
  await web.locator("#loaded-later").evaluate(node => {
    node.textContent = "This block arrived after the page loaded. ";
    const tail = document.createElement("strong");
    tail.textContent = "Its combined text is long enough to read.";
    node.append(tail);
  });
  await expect.poll(tinted).toBe(articleTintCount + 2);
  await web.locator("#loaded-later").evaluate(node => { node.textContent = "Short again."; });
  await expect.poll(tinted).toBe(articleTintCount);
  await web.locator("#loaded-later").evaluate(node => node.remove());
  await expect.poll(tinted).toBe(articleTintCount);
  await web.evaluate(() => {
    const extra = document.createElement("article");
    extra.id = "short-article";
    const heading = document.createElement("h2");
    heading.textContent = "A short report";
    extra.append(heading);
    document.body.append(extra);
  });
  await expect.poll(tinted).toBe(articleTintCount);
  await web.locator("#short-article").evaluate(extra => {
    for (const line of [
      "The first paragraph makes one point.",
      "The next paragraph adds another point.",
      "A third paragraph makes the report clearer.",
      "The last paragraph sums up the report.",
    ]) {
      const paragraph = document.createElement("p");
      paragraph.textContent = line;
      extra.append(paragraph);
    }
  });
  await expect.poll(tinted).toBe(articleTintCount + 5);
  await web.locator("#short-article").evaluate(node => node.remove());
  await expect.poll(tinted).toBe(articleTintCount);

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
    window.readerBlocks = [];
    window.readerAnimated = false;
    window.setInterval(() => {
      const highlight = CSS.highlights.get("alder-current-word");
      const range = highlight && [...highlight][0];
      const text = range?.toString();
      if (text && window.readerWords.at(-1) !== text) window.readerWords.push(text);
      const block = range?.startContainer.parentElement.closest("[id]")?.id;
      if (block && window.readerBlocks.at(-1) !== block) window.readerBlocks.push(block);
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
  expect(await tinted()).toBe(articleTintCount);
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
  const wordsRead = await web.evaluate(() => window.readerWords);
  expect(wordsRead).not.toContain("Skipmarker");
  expect(wordsRead).not.toContain("Controlmarker");
  expect(await web.evaluate(() => window.readerBlocks)).toEqual(["article-quote", "article-heading", "paragraph"]);
  await expect.poll(() => web.evaluate(() => window.readerAnimated)).toBe(true);
  expect(await controls.boundingBox()).toEqual(initialControls);
  expect(await web.evaluate(() => {
    const paragraph = document.getElementById("paragraph");
    const spoken = getComputedStyle(paragraph, "::highlight(alder-current-word)");
    const readable = getComputedStyle(paragraph, "::highlight(alder-readable-text)");
    return [spoken.backgroundColor, spoken.color, readable.backgroundColor];
  })).toEqual(["rgb(229, 197, 154)", "rgb(31, 31, 31)", "rgba(102, 148, 184, 0.16)"]);
  console.log("Playback followed the short quote and heading in article order, with pause and resume intact.");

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
  await expect.poll(tinted).toBe(articleTintCount);
  await expect(web.getByRole("link")).toHaveCSS("cursor", "pointer");
  await web.getByRole("link").click();
  await expect(web).toHaveURL(new URL("linked", secondSite).href);
  await expect.poll(tinted).toBe(articleTintCount);
  await expect(controls).toHaveCount(0);
  console.log("Reader tint followed cross-site navigation and links remained usable before opening the panel.");

  const store = await chrome.newPage();
  await store.goto(new URL("controls", webpage).href);
  await expect.poll(() => store.evaluate(() => CSS.highlights.get("alder-readable-text")?.size)).toBe(0);
  const slotted = store.getByRole("button", { name: /long slotted caption/ });
  await slotted.click();
  await expect(slotted).toHaveAttribute("data-activated", "yes");
  await expect(store.getByRole("group", { name: "Read with Alder" })).toHaveCount(0);
  await store.locator("#custom-library").click();
  await expect(store).toHaveURL(new URL("linked", webpage).href);
  await store.close();
  console.log("Custom links, slotted buttons, and independent short labels stayed untinted.");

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

  const address = host => webpage.replace("127.0.0.1", host);
  const highlightCount = page => page.evaluate(() => CSS.highlights.get("alder-readable-text")?.size ?? 0);
  const openSite = async host => {
    const page = await chrome.newPage();
    await page.goto(address(host));
    await expect(page.locator("#paragraph")).toBeVisible();
    return page;
  };
  const blockedSite = await openSite("blocked.test");
  const subdomain = await openSite("article.news.blocked.test");
  const other = await openSite("notblocked.test");
  for (const page of [blockedSite, subdomain, other])
    await expect.poll(() => highlightCount(page)).toBe(articleTintCount);
  const subdomainControls = subdomain.getByRole("group", { name: "Read with Alder" });
  await subdomain.locator("p").first().click({ position: { x: 8, y: 7 } });
  await expect(subdomainControls.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect.poll(() => subdomain.evaluate(() => CSS.highlights.has("alder-current-word")), { timeout: 120000 }).toBe(true);

  await panel.getByText("Site settings", { exact: true }).click();
  const automatic = panel.getByRole("checkbox", { name: "Enable reading before opening Alder" });
  await expect(automatic).toBeChecked();
  const domains = panel.getByRole("textbox", { name: "Blocked domains" });
  const save = panel.getByRole("button", { name: "Save domains" });
  await domains.fill("https://");
  await save.click();
  await expect(domains).toHaveAttribute("aria-invalid", "true");
  expect(await highlightCount(blockedSite)).toBe(articleTintCount);
  await domains.fill("HTTPS://Blocked.Test./articles\n*.blocked.test");
  await save.click();
  await expect(domains).toHaveValue("blocked.test");
  for (const page of [blockedSite, subdomain])
    await expect.poll(() => highlightCount(page)).toBe(0);
  await expect(subdomainControls).toHaveCount(0);
  await expect.poll(() => subdomain.evaluate(() => CSS.highlights.has("alder-current-word"))).toBe(false);
  await expect.poll(audioContexts).toEqual([]);
  expect(await highlightCount(other)).toBe(articleTintCount);

  await automatic.uncheck();
  await expect.poll(() => highlightCount(other)).toBe(0);
  await other.locator("p").first().click({ position: { x: 8, y: 7 } });
  await expect(other.getByRole("group", { name: "Read with Alder" })).toHaveCount(0);
  const cdp = await chrome.browser().newBrowserCDPSession();
  async function openAlderFor(page) {
    await page.bringToFront();
    const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] });
    const target = targetInfos.find(info => info.url === page.url());
    expect(target).toBeDefined();
    await cdp.send("Extensions.triggerAction", { id: new URL(worker.url()).hostname, targetId: target.targetId });
  }
  await openAlderFor(other);
  await expect.poll(() => highlightCount(other)).toBe(articleTintCount);
  await other.reload();
  await expect.poll(() => highlightCount(other)).toBe(articleTintCount);
  const unopened = await openSite("notblocked.test");
  expect(await highlightCount(unopened)).toBe(0);
  await openAlderFor(blockedSite);
  await cdp.detach();
  expect(await highlightCount(blockedSite)).toBe(0);
  await panel.bringToFront();
  await panel.reload();
  await expect(panel.locator("#status")).toHaveText("Reading is turned off for this domain.");
  await expect(panel.getByRole("button", { name: "Read selection" })).toBeDisabled();
  console.log("Site settings stopped speech on a blocked subdomain and kept manual activation local to its tab.");

  const panelUrl = panel.url();
  await panel.close();
  await expect.poll(idleNativeFiles, { timeout: 15000 }).toEqual([]);
  await chrome.close();

  chrome = await chromium.launchPersistentContext(profile, browserOptions);
  const newPage = await chrome.newPage();
  await newPage.goto(webpage);
  expect(await highlightCount(newPage)).toBe(0);
  const reopened = await chrome.newPage();
  await reopened.goto(panelUrl);
  await expect(reopened.locator("#connection")).toHaveText(`Alder connected · ${platform}`, { timeout: 15000 });
  await expect(reopened.locator("#voice")).toHaveValue(savedVoice);
  await expect(reopened.getByRole("spinbutton", { name: "Speed" })).toHaveValue("1.137");
  await reopened.getByText("Site settings", { exact: true }).click();
  await expect(reopened.getByRole("textbox", { name: "Blocked domains" })).toHaveValue("blocked.test");
  const savedAutomatic = reopened.getByRole("checkbox", { name: "Enable reading before opening Alder" });
  await expect(savedAutomatic).not.toBeChecked();
  await savedAutomatic.check();
  await expect.poll(() => highlightCount(newPage)).toBe(articleTintCount);
  const again = await openSite("article.news.blocked.test");
  expect(await highlightCount(again)).toBe(0);
  console.log("Voice, speed, and site preferences survived a full Chrome restart.");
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
