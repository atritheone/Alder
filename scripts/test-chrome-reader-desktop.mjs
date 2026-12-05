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
const article = "<article style='margin-top:80px'><p>Read this:</p><p id='paragraph'><strong>Al</strong>der reads these words aloud. Every sentence stays visible as the voice continues reading the rest of the passage.</p></article>";
const server = createServer((_req, res) => res.writeHead(200, { "Content-Type": "text/html" }).end(article));
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const webpage = `http://127.0.0.1:${server.address().port}/`;
const port = process.platform === "win32" ? "reader.cmd" : "reader";
const platform = { win32: "Windows", darwin: "macOS", linux: "Linux" }[process.platform];
const run = promisify(execFile);
const profile = path.join(fixture, "browser");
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
  const descriptor = JSON.parse(await fs.readFile(path.join(path.dirname(extension), "connection.json"), "utf8"));
  const url = `http://127.0.0.1:${descriptor.port}/reader`;
  expect((await fetch(url, { method: "POST", body: "{}" })).status).toBe(403);
  expect((await fetch(url, { method: "POST", headers: { Authorization: descriptor.token, Origin: webpage }, body: "{}" })).status).toBe(403);

  // The fixture opens the panel as a tab because headless Chrome does not draw
  // the side-panel UI. Grant access to the fixture page only and target it from
  // this tab. The shipped extension uses activeTab in the real side panel.
  const browserExtension = path.join(fixture, "extension");
  await fs.cp(extension, browserExtension, { recursive: true });
  const manifestPath = path.join(browserExtension, "manifest.json");
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  expect(manifest.name).toBe("Alder");
  expect(await fs.readFile(path.join(browserExtension, manifest.action.default_icon))).toEqual(
    await fs.readFile("frontend/public/branding/alder-icon.png"),
  );
  manifest.host_permissions = ["http://127.0.0.1/*"];
  await fs.writeFile(manifestPath, JSON.stringify(manifest));
  const panelPath = path.join(browserExtension, "panel.js");
  const script = await fs.readFile(panelPath, "utf8");
  expect(script).toContain('"org.alder.reader"');
  expect(script).toContain('chrome.tabs.query({ active: true, currentWindow: true })');
  await fs.writeFile(panelPath, script.replace('"org.alder.reader"', JSON.stringify(hostName))
    .replace('chrome.tabs.query({ active: true, currentWindow: true })', `chrome.tabs.query({ url: ${JSON.stringify(webpage)} })`));
  chrome = await chromium.launchPersistentContext(profile, {
    channel: "chromium", headless: true, chromiumSandbox: true,
    args: [`--disable-extensions-except=${browserExtension}`, `--load-extension=${browserExtension}`, "--enable-logging", `--log-file=${path.join(fixture, "chrome.log")}`],
  });
  const worker = chrome.serviceWorkers()[0] || await chrome.waitForEvent("serviceworker");
  const web = await chrome.newPage();
  await web.goto(webpage);
  const panel = await chrome.newPage();
  panel.on("pageerror", error => console.error(error));
  await panel.goto(new URL("panel.html", worker.url()).href);
  await expect(panel).toHaveTitle("Alder");
  await expect(panel.locator(".titlebar")).toHaveCSS("background-color", "rgb(41, 41, 41)");
  expect(await panel.locator(".titlebar img").evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  try {
    await expect(panel.locator("#connection")).toHaveText(`Alder connected · ${platform}`, { timeout: 5500 });
  } catch (error) {
    console.error(await panel.locator("#status").textContent());
    console.error((await fs.readFile(path.join(fixture, "chrome.log"), "utf8").catch(() => "")).split("\n").filter(line => /native.messaging|registration/i.test(line)).join("\n"));
    throw error;
  }
  await expect.poll(() => web.evaluate(() => CSS.highlights.get("alder-readable-text")?.size)).toBe(3);
  const opener = await web.evaluate(() => {
    const range = document.createRange();
    range.setStart(document.querySelector("p").firstChild, 0);
    range.setEnd(document.querySelector("p").firstChild, 4);
    const rect = range.getBoundingClientRect();
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  });
  await web.mouse.move(opener.x + opener.width / 2, opener.y + opener.height / 2);
  await expect(web.locator("p").first()).toHaveCSS("cursor", "pointer");
  await web.mouse.move(opener.x + opener.width + 300, opener.y + opener.height / 2);
  await expect(web.locator("p").first()).not.toHaveCSS("cursor", "pointer");
  await web.evaluate(() => {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(document.querySelector("article"));
    selection.removeAllRanges();
    selection.addRange(range);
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
  const voiceId = process.env.ALDER_TEST_READER_VOICE || "default";
  await panel.locator("#voice").selectOption(voiceId);
  await panel.locator("#speed").selectOption(".75");
  await panel.getByRole("button", { name: "Read selection" }).click();
  await expect(panel.locator("#status")).toHaveText(/Reading…|Press Play/, { timeout: 120000 });
  if (await panel.getByRole("button", { name: "Play", exact: true }).isVisible())
    await panel.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => web.evaluate(() => window.readerWords), { timeout: 20000 }).toContain("Read");
  const controls = web.getByRole("group", { name: "Read with Alder" });
  const initialControls = await controls.boundingBox();
  expect(Math.abs(initialControls.x - opener.x)).toBeLessThan(2);
  expect(opener.y - (initialControls.y + initialControls.height)).toBeGreaterThan(0);
  expect(opener.y - (initialControls.y + initialControls.height)).toBeLessThan(8);
  await controls.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(panel.locator("#status")).toHaveText("Paused.");
  expect(await web.evaluate(() => CSS.highlights.get("alder-readable-text").size)).toBe(3);
  try {
    await controls.getByRole("button", { name: "Play", exact: true }).click({ timeout: 5000 });
  } catch (error) {
    console.error(await panel.locator("#status").textContent());
    throw error;
  }
  await expect.poll(() => web.evaluate(() => window.readerWords), { timeout: 20000 }).toContain("Alder");
  await expect.poll(() => web.evaluate(() => window.readerAnimated)).toBe(true);
  expect(await controls.boundingBox()).toEqual(initialControls);
  expect(await web.evaluate(() => {
    const paragraph = document.getElementById("paragraph");
    const spoken = getComputedStyle(paragraph, "::highlight(alder-current-word)");
    const readable = getComputedStyle(paragraph, "::highlight(alder-readable-text)");
    return [spoken.backgroundColor, spoken.color, readable.backgroundColor];
  })).toEqual(["rgb(229, 197, 154)", "rgb(31, 31, 31)", "rgba(102, 148, 184, 0.16)"]);
  console.log("Alder playback and word highlight after a colon and paragraph break passed.");

  await web.evaluate(() => { window.readerWords.length = 0; window.getSelection().removeAllRanges(); });
  const position = await web.evaluate(() => {
    const range = document.createRange();
    const node = document.getElementById("paragraph").lastChild;
    const offset = node.data.indexOf("Every");
    range.setStart(node, offset + 1);
    range.setEnd(node, offset + 2);
    const rect = range.getBoundingClientRect();
    return [rect.x + rect.width / 2, rect.y + rect.height / 2];
  });
  await expect(controls.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await web.mouse.click(...position);
  await expect(panel.locator("#status")).toHaveText("Preparing the voice and buffering audio…");
  await web.evaluate(() => { window.readerWords.length = 0; });
  await expect(panel.locator("#status")).toHaveText(/Reading…|Press Play/, { timeout: 120000 });
  if (await panel.getByRole("button", { name: "Play", exact: true }).isVisible())
    await panel.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => web.evaluate(() => window.readerWords[0])).toBe("Every");
  expect((await controls.boundingBox()).x).toBeGreaterThan(initialControls.x + 10);
  await controls.getByRole("button", { name: "Stop", exact: true }).click();
  await expect.poll(() => web.evaluate(() => CSS.highlights.has("alder-current-word"))).toBe(false);
  console.log("Jumping to tinted text during playback and Stop passed through Chrome’s native connector.");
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
