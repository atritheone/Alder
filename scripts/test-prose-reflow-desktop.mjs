// Incremental prose must equal a fresh layout after growth, shrinkage and undo.
import { _electron as electron, expect } from "@playwright/test";
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { captureTestDesktop } from "./capture-test-desktop.mjs";
import { closeTestDesktop } from "./close-test-desktop.mjs";
import { desktopExecutable } from "./desktop-paths.mjs";
const directory = path.resolve("work/prose-reflow"),
  profile = fs.mkdtempSync(path.join(os.tmpdir(), "alder-prose-reflow-")),
  data = path.join(profile, "data");
fs.mkdirSync(directory, { recursive: true });
fs.mkdirSync(data);
await build({
  entryPoints: ["scripts/layout-prototype.tsx"],
  bundle: true,
  outfile: path.join(directory, "probe.js"),
  format: "iife",
  platform: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
});
const report = { status: "running", checks: [], errors: [] };
let app, page;
try {
  app = await electron.launch({
    executablePath: desktopExecutable(),
    chromiumSandbox: true,
    args: [".", "--headless-test", `--user-data-dir=${profile}/profile`],
    env: { ...process.env, ALDER_DATA_DIR: data },
  });
  page = await app.firstWindow();
  page.on("pageerror", (error) => report.errors.push(error.message));
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setSize(1400, 1000);
  });
  await expect(
    page.getByRole("button", { name: "New", exact: true }),
  ).toBeVisible();
  await page.evaluate(
    fs.readFileSync(path.join(directory, "probe.js"), "utf8"),
  );
  await page.addStyleTag({path:'frontend/src/book-workspace.css'});
  const editor = page.getByRole("textbox", {
    name: "Text editor",
    exact: true,
  });
  await expect(editor).toBeVisible();
  const settle = async (label) => {
    // Hidden Chromium windows can deliver one frame per second. A long edit
    // still needs every scheduled pagination slice to complete.
    await expect.poll(
      () => page.evaluate(() => window.__layoutProbe.ready()),
      { message: `Layout ready after ${label}`, timeout: 90000 },
    ).toBe(true);
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    await expect
      .poll(async () => {
        try {
          return await page.evaluate(() => window.__layoutProbe.pages().length);
        } catch {
          return 0;
        }
      })
      .toBeGreaterThan(0);
    return page.evaluate(() =>
      window.__layoutProbe
        .pages()
        .map((p) => ({ from: p.from, to: p.to, text: p.text, frame: p.frame })),
    );
  };
  await page.evaluate(() => {
    const p = window.__layoutProbe;
    p.pageSize({ width: 500, height: 600, margin: 40 });
    p.document({
      type: "doc",
      content: Array.from({ length: 240 }, (_, i) => ({
        type: "paragraph",
        attrs: {
          blockId: `p${i}`,
          hyphenation: true,
          spaceAfter: 0,
          spaceBefore: 0,
          lineSpacingMode: "exact",
          lineSpacing: 18,
        },
        content: [
          {
            type: "text",
            text:
              `PAR${i} ` +
              "Extraordinary paragraphs retain their identities and exact wording. ".repeat(
                7,
              ),
            ...(i % 3 ? {} : { marks: [{ type: "em" }] }),
          },
          ...(i % 7
            ? []
            : [
                { type: "hard_break" },
                { type: "text", text: "A final line." },
              ]),
        ],
      })),
    });
  });
  await settle("loading the prose fixture");
  const sameAsFresh = async (label) => {
    const incremental = await settle(label);
    await page.evaluate(() => window.__layoutProbe.fullLayout());
    const fresh = await settle(`full layout for ${label}`);
    expect(incremental).toEqual(fresh);
    report.checks.push({ label, pages: fresh.length });
  };
  await page.evaluate(() => {
    window.__retainedPageWidgets = [
      ...document.querySelectorAll(".pagination-spacer"),
    ].slice(-25);
    window.__layoutProbe.edit(4, 4, "x");
  });
  await settle("the single-character edit");
  report.retainedTail = await page.evaluate(
    () =>
      window.__retainedPageWidgets.filter((node) => node.isConnected).length,
  );
  expect(report.retainedTail).toBe(25);
  await sameAsFresh("Single-character edit retains distant page widgets");
  for (const [label, start, length, insert] of [
    [
      "Growing first paragraph",
      0,
      0,
      "A long addition with more lines. ".repeat(100),
    ],
    ["Deleting across paragraphs", 0.35, 0.15, "Short replacement. "],
    [
      "Growing near the end",
      0.9,
      0,
      "More text for a continuing paragraph. ".repeat(60),
    ],
    ["Paragraph split", 0.55, 0, "\n"],
  ]) {
    const before = await page.evaluate(() => window.__layoutProbe.text());
    const beforeMap = await settle(`preparing ${label}`);
    if (insert === "\n") {
      await page.evaluate((start) => {
        const p = window.__layoutProbe,
          at = Math.floor(p.text().length * start);
        p.select(at, at);
      }, start);
      await editor.press("Enter");
    } else
      await page.evaluate(
        ({ start, length, insert }) => {
          const p = window.__layoutProbe,
            n = p.text().length,
            at = Math.floor(n * start);
          p.edit(at, Math.min(n, at + Math.floor(n * length)), insert);
        },
        { start, length, insert },
      );
    const changed = await settle(label);
    await editor.press("ControlOrMeta+z");
    const undone = await settle(`undoing ${label}`);
    expect(await page.evaluate(() => window.__layoutProbe.text())).toBe(before);
    expect(undone).toEqual(beforeMap);
    await editor.press("ControlOrMeta+Shift+z");
    expect(await settle(`redoing ${label}`)).toEqual(changed);
    await sameAsFresh(label + " with undo/redo");
  }
  // Styled headings and keep chains must retain exact fresh-layout geometry
  // while a live reflow can be abandoned by a newer edit between frames.
  await page.evaluate(()=>{
    globalThis.__alderOperationTimings={enabled:true,events:[]};
    const content=[{type:'heading',attrs:{level:1,keepWithNext:true,spaceAfter:8},content:[{type:'text',text:'A heading approaches its next line'}]},
      ...Array.from({length:240},(_,i)=>({type:'paragraph',attrs:{keepWithNext:i%9===0,spaceAfter:5,lineSpacingMode:'exact',lineSpacing:18},content:[{type:'text',text:`STYLED${i} `+'A styled paragraph preserves exact page geometry. '.repeat(7)}]}))];
    window.__layoutProbe.document({type:'doc',content});
  });
  await settle("loading the styled fixture");
  await page.evaluate(()=>{
    const p=window.__layoutProbe;p.edit(0,0,'The heading grows to require several extra lines. '.repeat(5));
  });
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
  await page.evaluate(()=>window.__layoutProbe.edit(0,0,'Superseding edit. '));
  await sameAsFresh('Styled keep chains and superseded sliced reflow');
  await page.evaluate(()=>window.__layoutProbe.font('monospace'));
  await sameAsFresh('Font metrics invalidate the complete page map');
  expect(await page.evaluate(()=>globalThis.__alderOperationTimings.events.some(event=>event.event==='layout.slice'))).toBe(true);
  await captureTestDesktop(app, path.join(directory, "prose.png"));
  expect(report.errors).toEqual([]);
  report.status = "passed";
} catch (error) {
  report.status = "failed";
  report.error = error.stack;
  await captureTestDesktop(app, path.join(directory, "failure.png"))
    .catch(() => {});
  throw error;
} finally {
  await closeTestDesktop(app, data);
  fs.writeFileSync(
    path.join(directory, "report.json"),
    JSON.stringify(report, null, 2),
  );
}
