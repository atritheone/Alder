import { desktopExecutable } from "./desktop-paths.mjs";
import { closeTestDesktop } from "./close-test-desktop.mjs";
import { _electron as electron, expect } from "@playwright/test";
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Exercise the production plugin in Chromium, including real layout/zoom/WAAPI.
const fixture = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      import { Schema } from 'prosemirror-model';
      import { EditorState } from 'prosemirror-state';
      import { EditorView } from 'prosemirror-view';
      import { readingHighlight } from './frontend/src/readingHighlight';
      import { equationSpec, compileEquation } from './frontend/src/equations';
      const schema = new Schema({nodes: {
        doc: {content: 'paragraph+'},
        paragraph: {content: 'inline*', toDOM: () => ['p', 0]},
        text: {group:'inline'},
        equation: equationSpec,
      }, marks: {strong: {toDOM: () => ['strong', 0]}}});
      const root = document.createElement('div');
      root.className = 'alder-app';
      root.style.cssText = 'position:fixed;inset:0;z-index:9999;background:white;display:block';
      root.innerHTML = '<div class="book-workspace"><div class="editor-scroll" style="height:650px;width:800px"><div class="test-editor-host"></div></div></div>';
      document.body.append(root);
      const host = root.querySelector('.test-editor-host');
      let reading = null, visible = true;
      const view = new EditorView(host, {state: EditorState.create({
        schema,
        plugins: [readingHighlight(() => reading, () => visible)],
      })});
      window.highlightTest = {
        view, root, host,
        async equation() {
          const value=await compileEquation('x^2');
          const formula=schema.nodes.equation.create(value,schema.text('x squared'));
          view.updateState(EditorState.create({schema,doc:schema.node('doc',null,[schema.node('paragraph',null,[schema.text('Before '),formula,schema.text(' after.')])]),plugins:view.state.plugins}));
          return {start:7,end:16};
        },
        load(paragraphs, marked = false) {
          reading = null;
          const content = paragraphs.map((text, i) => schema.node('paragraph', null,
            marked && i === 0 ? [schema.text(text.slice(0, 2)), schema.text(text.slice(2), [schema.marks.strong.create()])] : schema.text(text)));
          view.updateState(EditorState.create({schema, doc: schema.node('doc', null, content), plugins: view.state.plugins}));
        },
        word(start, end) {
          reading = start === null ? null : { start, end };
          view.updateState(view.state);
          return [...view.dom.querySelectorAll('.reading-word')].map(n => n.textContent).join('');
        },
        visible(value) { visible = value; view.updateState(view.state); },
        destroy() { view.destroy(); root.remove(); },
      };
    `,
  },
  bundle: true,
  format: "iife",
  write: false,
});
const data = fs.mkdtempSync(path.join(os.tmpdir(), "alder-highlight-"));
const fixtureDataDirectory = `${data}/data`;
let app;
try {
  app = await electron.launch({
    executablePath: desktopExecutable(),
    args: [".", "--headless-test", `--user-data-dir=${data}/profile`],
    env: { ...process.env, ALDER_DATA_DIR: fixtureDataDirectory },
    timeout: 60000,
  });
  const page = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.setSize(1280, 900);
  });
  // Open a fixture document to load the paginated editor's stylesheet.
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("button", { name: "Word Document" }).click();
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("textbox", { name: "Chapter text editor" }).waitFor();
  await page.evaluate(fixture.outputFiles[0].text);

  for (const { text, width, wraps } of [
    { text: "Alpha bravo charlie delta", width: "13ch", wraps: true },
    { text: "Alpha bravo: charlie delta", width: "30ch", wraps: false },
  ]) {
    const highlight = await page.evaluate(
      ({ text, width }) => {
        const h = highlightTest;
        h.host.classList.add("page-flow");
        h.view.dom.style.cssText = `width:${width};min-height:0;font:16px/24px monospace;white-space:normal`;
        h.load([text]);
        h.word(6, 11);
        const previousTop = h.host.querySelector(".reading-word").getBoundingClientRect().top;
        const start = text.indexOf("charlie");
        h.word(start, start + "charlie".length);
        const word = h.host.querySelector(".reading-word");
        const ink = h.host.querySelector(".reading-ink");
        const animatedColor = getComputedStyle(ink).backgroundColor;
        const initialInkOpacity = getComputedStyle(ink).opacity;
        // Deliver the scroll event while the same word is still being read.
        h.host.closest(".editor-scroll").dispatchEvent(new Event("scroll"));
        const result = {
          wraps: word.getBoundingClientRect().top > previousTop + 1,
          word: word.textContent,
          initialInkOpacity,
          inkOpacity: getComputedStyle(ink).opacity,
          animatedColor,
          fallbackColor: getComputedStyle(word).backgroundColor,
        };
        h.host.classList.remove("page-flow");
        h.view.dom.removeAttribute("style");
        return result;
      },
      { text, width },
    );
    expect(highlight).toMatchObject({
      wraps,
      word: "charlie",
      initialInkOpacity: "1",
      inkOpacity: "0",
      fallbackColor: highlight.animatedColor,
    });
  }

  await page.evaluate(() =>
    highlightTest.load(["Alpha bravo charlie delta echo."]),
  );
  await page.waitForTimeout(100); // Initial ResizeObserver delivery.
  const handover = await page.evaluate(() => {
    const h = highlightTest;
    h.word(0, 5);
    const text = h.word(6, 11);
    const word = h.host.querySelector(".reading-word");
    const ink = h.host.querySelector(".reading-ink");
    const animation = ink.getAnimations()[0];
    animation.pause();
    const target = word.getBoundingClientRect();
    const samples = [0, 0.25, 0.5, 0.75, 1].map((progress) => {
      animation.currentTime =
        Number(animation.effect.getTiming().duration) * progress;
      const bounds = ink.getBoundingClientRect();
      return {
        left: bounds.left,
        right: bounds.right,
        top: bounds.top,
        bottom: bounds.bottom,
      };
    });
    animation.currentTime = Number(animation.effect.getTiming().duration) / 2;
    h.word(6, 11); // Repeated status updates must not restart motion.
    const same = ink.getAnimations()[0] === animation;
    animation.finish();
    return {
      text,
      same,
      samples,
      target: {
        left: target.left,
        right: target.right,
        top: target.top,
        bottom: target.bottom,
      },
      color: getComputedStyle(ink).backgroundColor,
      shadow: getComputedStyle(word).boxShadow,
      insideDocument: h.view.dom.contains(ink),
      doc: h.view.state.doc.textContent,
    };
  });
  expect(handover).toMatchObject({
    text: "bravo",
    same: true,
    color: "rgb(229, 197, 154)",
    shadow: "none",
    insideDocument: false,
    doc: "Alpha bravo charlie delta echo.",
  });
  // The current word is fully highlighted at every frame, including time zero.
  for (const sample of handover.samples) {
    expect(sample.left).toBeLessThanOrEqual(handover.target.left + 0.1);
    expect(sample.right).toBeGreaterThanOrEqual(handover.target.right - 0.1);
    expect(sample.top).toBeLessThanOrEqual(handover.target.top + 0.1);
    expect(sample.bottom).toBeGreaterThanOrEqual(handover.target.bottom - 0.1);
  }
  expect(handover.samples[2].left).toBeGreaterThan(handover.samples[0].left);
  expect(handover.samples[2].left).toBeLessThan(handover.samples[4].left);
  expect(
    Math.abs(handover.samples[4].left - handover.target.left),
  ).toBeLessThan(0.1);
  await page.screenshot({ path: "work/reading-highlight.png" });

  for (const zoom of [0.5, 0.85, 1.25, 1.5]) {
    await page.evaluate((zoom) => {
      highlightTest.host.style.zoom = zoom;
      highlightTest.word(null);
    }, zoom);
    await page.waitForTimeout(50);
    const error = await page.evaluate(() => {
      const h = highlightTest;
      h.word(0, 5);
      h.word(6, 11);
      const focus = h.host.querySelector(".reading-ink");
      const a = focus.getAnimations()[0];
      a.pause();
      a.finish();
      return Math.abs(
        focus.getBoundingClientRect().left -
          h.host.querySelector(".reading-word").getBoundingClientRect().left,
      );
    });
    expect(error).toBeLessThan(0.15);
  }
  await page.evaluate(() => {
    highlightTest.host.style.zoom = "1";
    highlightTest.load(["Alpha bravo", "charlie delta"]);
  });
  await page.waitForTimeout(50);
  const wrap = await page.evaluate(() => {
    const h = highlightTest;
    h.word(6, 11);
    h.word(12, 19);
    const frames = h.host
      .querySelector(".reading-ink")
      .getAnimations()[0]
      .effect.getKeyframes();
    return frames.map((f) => f.transform);
  });
  expect(wrap).toEqual(["scale(1.025, 1.12)", "scale(1, 1)"]); // No sweep across unrelated text.
  await page.evaluate(() => {
    const h = highlightTest;
    h.word(0, 5); // Backward seek.
  });
  expect(
    await page
      .locator(".test-editor-host .reading-ink")
      .evaluate((e) => e.getAnimations().length),
  ).toBe(0);

  await page.evaluate(() => highlightTest.load(["Alpha bravo charlie"], true));
  await page.waitForTimeout(50);
  expect(await page.evaluate(() => highlightTest.word(0, 5))).toBe("Alpha");
  expect(await page.locator(".test-editor-host .reading-word").count()).toBe(2);
  await page.evaluate(() => {
    highlightTest.word(6, 11);
    highlightTest.word(null);
  });
  await expect(page.locator(".test-editor-host .reading-word")).toHaveCount(0);
  expect(
    await page
      .locator(".test-editor-host .reading-ink")
      .evaluate((e) => e.getAnimations().length),
  ).toBe(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => {
    highlightTest.word(0, 5);
    highlightTest.word(6, 11);
  });
  expect(
    await page
      .locator(".test-editor-host .reading-ink")
      .evaluate((e) => e.getAnimations().length),
  ).toBe(0);
  expect(await page.evaluate(() => highlightTest.word(12, 19))).toBe("charlie");
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // Follow four real text lines, including the page gap and fractional zoom.
  for (const zoom of [0.75, 1, 1.25]) {
    await page.evaluate((zoom) => {
      const h = highlightTest;
      h.root.style.zoom = String(zoom);
      h.host.style.zoom = "1.1";
      h.load(
        Array.from({ length: 40 }, (_, i) => `Line ${i} has spoken words.`),
      );
      const viewport = h.host.closest(".editor-scroll");
      viewport.style.height = "400px";
      viewport.style.overflow = "auto";
      h.view.dom.querySelectorAll("p").forEach((p, i) => {
        p.style.cssText = "margin:0;line-height:24px;font-size:16px";
        if (i === 10) p.style.marginTop = "160px";
      });
      viewport.scrollTop = 0;
    }, zoom);
    await page.waitForTimeout(50);
    const followed = await page.evaluate(async () => {
      const h = highlightTest;
      const paragraphs = [...h.view.dom.querySelectorAll("p")];
      const start = paragraphs
        .slice(0, 9)
        .reduce((n, p) => n + p.textContent.length + 1, 0);
      h.word(start, start + 4);
      const initialScroll = h.host.closest(".editor-scroll").scrollTop;
      await new Promise((resolve) => setTimeout(resolve, 750));
      const viewport = h.host.closest(".editor-scroll");
      const bounds = viewport.getBoundingClientRect();
      const textBox = (index) => {
        const range = document.createRange();
        range.selectNodeContents(paragraphs[index]);
        return range.getBoundingClientRect();
      };
      return {
        initialScroll,
        scrolled: viewport.scrollTop,
        currentVisible: textBox(9).top >= bounds.top - 1,
        fourthVisible: textBox(13).bottom <= bounds.bottom + 1,
        text: h.host.querySelector(".reading-word").textContent,
      };
    });
    expect(followed.initialScroll).toBe(0);
    expect(followed.scrolled).toBeGreaterThan(0);
    expect(followed.currentVisible).toBe(true);
    expect(followed.fourthVisible).toBe(true);
    expect(followed.text).toBe("Line");
  }
  const smallViewport = await page.evaluate(async () => {
    const h = highlightTest;
    const viewport = h.host.closest(".editor-scroll");
    viewport.style.height = "100px";
    viewport.scrollTop = 0;
    h.word(null);
    const paragraphs = [...h.view.dom.querySelectorAll("p")];
    const start = paragraphs
      .slice(0, 9)
      .reduce((n, p) => n + p.textContent.length + 1, 0);
    h.word(start, start + 4);
    await new Promise((resolve) => setTimeout(resolve, 750));
    const word = h.host.querySelector(".reading-word").getBoundingClientRect();
    const bounds = viewport.getBoundingClientRect();
    return word.top >= bounds.top - 1 && word.bottom <= bounds.bottom + 1;
  });
  expect(smallViewport).toBe(true);
  const ending = await page.evaluate(async () => {
    const h = highlightTest;
    const paragraphs = [...h.view.dom.querySelectorAll("p")];
    const start = paragraphs
      .slice(0, -1)
      .reduce((n, p) => n + p.textContent.length + 1, 0);
    h.word(start, start + 4);
    await new Promise((resolve) => setTimeout(resolve, 750));
    const viewport = h.host.closest(".editor-scroll");
    const word = h.host.querySelector(".reading-word").getBoundingClientRect();
    const bounds = viewport.getBoundingClientRect();
    return word.top >= bounds.top - 1 && word.bottom <= bounds.bottom + 1;
  });
  expect(ending).toBe(true);
  await page.evaluate(() => {
    highlightTest.root.style.zoom = "1";
    highlightTest.host.style.zoom = "1";
  });

  await page.evaluate(() =>
    highlightTest.load(Array(1000).fill("Alpha bravo charlie delta echo.")),
  );
  await page.waitForTimeout(100);
  const stress = await page.evaluate(() => {
    const h = highlightTest,
      original = h.view.state.doc,
      selection = h.view.state.selection;
    const started = performance.now();
    let maximum = 0;
    for (let i = 0; i < 500; i++) {
      h.word(0, 5);
      h.word(6, 11);
      maximum = Math.max(
        maximum,
        h.host.getAnimations({ subtree: true }).length,
      );
    }
    return {
      ms: performance.now() - started,
      maximum,
      nodes: h.host.querySelectorAll(".reading-ink, .reading-ink-release")
        .length,
      sameDoc: h.view.state.doc === original,
      sameSelection: h.view.state.selection === selection,
    };
  });
  expect(stress.maximum).toBeLessThanOrEqual(2);
  expect(stress.nodes).toBe(2);
  expect(stress.sameDoc && stress.sameSelection).toBe(true);
  expect(stress.ms / 1000).toBeLessThan(16);
  const equationRange=await page.evaluate(()=>highlightTest.equation());
  await page.evaluate(({start,end})=>highlightTest.word(start,end),equationRange);
  await page.waitForTimeout(180);
  const equationInk=await page.evaluate(()=>{
    const root=highlightTest.host,math=root.querySelector('[data-equation]').getBoundingClientRect(),ink=root.querySelector('.reading-ink').getBoundingClientRect();
    return {width:math.width,inkWidth:ink.width,top:math.top,inkTop:ink.top};
  });
  expect(equationInk.width).toBeGreaterThan(10);
  expect(Math.abs(equationInk.width-equationInk.inkWidth)).toBeLessThan(6);
  expect(Math.abs(equationInk.top-equationInk.inkTop)).toBeLessThan(6);
  await page.evaluate(() => highlightTest.visible(false));
  expect(
    await page
      .locator(".test-editor-host .reading-ink")
      .evaluate((e) => e.getAnimations().length),
  ).toBe(0);
  await page.evaluate(() => highlightTest.destroy());
  await expect(page.locator(".test-editor-host")).toHaveCount(0);
  fs.writeFileSync(
    "work/reading-highlight-report.json",
    JSON.stringify({
      status: "passed",
      stress,
      equationInk,
      lookaheadZooms: [0.75, 1, 1.25],
    }),
  );
  console.log("Reading highlight desktop checks passed.", stress);
} catch (error) {
  fs.writeFileSync(
    "work/reading-highlight-report.json",
    JSON.stringify({ status: "failed", error: error.stack }),
  );
  throw error;
} finally {
  await closeTestDesktop(app, fixtureDataDirectory);
}
