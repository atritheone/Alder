import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { _electron as electron, expect } from "@playwright/test";
import { closeTestDesktop } from "./close-test-desktop.mjs";
import { desktopExecutable } from "./desktop-paths.mjs";

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "alder-justification-"));
const data = path.join(fixture, "data");
fs.mkdirSync(data);
let app;
try {
  app = await electron.launch({
    executablePath: desktopExecutable(),
    args: [
      ".",
      "--headless-test",
      `--user-data-dir=${path.join(fixture, "profile")}`,
    ],
    env: { ...process.env, ALDER_DATA_DIR: data },
    timeout: 60000,
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1280, 900),
  );
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page
    .getByRole("button", { name: "Word Document", exact: false })
    .click();
  await page.getByLabel("Name", { exact: true }).fill("Justification fixture");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const editor = page.getByRole("textbox", {
    name: "Chapter text editor",
    exact: true,
  });
  const justify = page.getByRole("button", { name: "Justify", exact: true });
  const paragraph = editor.locator("p").first();
  const sample =
    "At noon the reading room was almost empty. Sunlight crossed the oak tables and brought out the grain in the wood. A reader by the window turned a page, then held it flat with the side of her hand. Outside, the street was bright and restless. Inside, the only sound was the occasional scrape of a chair. The book had wide margins and a quiet, even texture. She could follow the lines without noticing how the words had been fitted to them.";
  const openMethods = () => justify.click({ button: "right" });
  const mode = (name) => page.getByRole("menuitemradio", { name, exact: true });
  const assertFit = async () => {
    const errors = await paragraph.evaluate((element) => {
      const right = element.getBoundingClientRect().right;
      const markers = [...element.querySelectorAll(".justification-break")];
      return markers.map((marker) => {
        const gap = marker.previousElementSibling;
        return right - gap.getBoundingClientRect().left;
      });
    });
    expect(errors.length).toBeGreaterThan(1);
    for (const error of errors)
      expect(Math.abs(error), JSON.stringify(errors)).toBeLessThan(2);
  };

  await editor.fill(sample);
  await justify.click();
  await expect(paragraph).toHaveAttribute(
    "data-composed-justification",
    "perceptual",
  );
  await expect(paragraph.locator(".justification-word").first()).toBeVisible();
  await assertFit();

  await openMethods();
  await expect(mode("Perceptual")).toHaveAttribute("aria-checked", "true");
  await mode("Word spacing").click();
  await expect(paragraph).toHaveCSS("text-align", "justify");
  await expect(paragraph).toHaveAttribute(
    "data-justification-mode",
    "wordSpacing",
  );
  await expect(paragraph.locator(".justification-gap")).toHaveCount(0);

  await justify.focus();
  await justify.press("Shift+F10");
  await expect(mode("Word spacing")).toHaveAttribute("aria-checked", "true");
  await mode("Tracking").click();
  await expect(paragraph).toHaveAttribute(
    "data-composed-justification",
    "tracking",
  );
  await assertFit();
  await openMethods();
  await mode("Balanced word spacing").click();
  await expect(paragraph).toHaveAttribute(
    "data-composed-justification",
    "balancedWordSpacing",
  );
  await expect(paragraph.locator(".justification-word")).toHaveCount(0);
  await assertFit();
  await editor.press("ControlOrMeta+z");
  await expect(paragraph).toHaveAttribute(
    "data-justification-mode",
    "tracking",
  );
  await expect(page.locator(".save-status")).toHaveText("Saved");
  await page.reload();
  await page.getByRole("button", { name: "Open", exact: true }).click();
  await page
    .locator(".start-open")
    .getByRole("button", { name: "Justification fixture", exact: true })
    .click();
  await expect(paragraph).toHaveAttribute(
    "data-composed-justification",
    "tracking",
  );
  await expect(paragraph).toHaveText(sample);

  await editor.press("ControlOrMeta+Home");
  for (let i = 0; i < 13; i++) await editor.press("ArrowRight");
  for (let i = 0; i < 4; i++) await editor.press("Shift+ArrowRight");
  await editor.press("ControlOrMeta+b");
  await openMethods();
  await mode("Perceptual").click();
  await expect(paragraph).toHaveAttribute(
    "data-composed-justification",
    "perceptual",
  );
  await expect(paragraph.locator("strong")).toHaveText("eadi");
  await assertFit();
  await editor.press("ControlOrMeta+End");
  await page.keyboard.insertText(" " + Array(17).fill(sample).join(" "));
  await expect(paragraph).toHaveAttribute("data-composed-justification", "perceptual");
  await expect(page.locator(".book-editor .page-sheet").nth(1)).toBeAttached();
  await expect(paragraph.locator(".pagination-spacer").first()).toBeAttached();
  await assertFit();
  await expect(paragraph).toHaveText(Array(18).fill(sample).join(" "));
  await expect(page.locator(".save-status")).toHaveText("Saved");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByRole("region", { name: "Publication preview" });
  await expect(preview.locator("canvas").first()).toBeVisible({ timeout: 30000 });

  expect(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((window) => window.isVisible()),
    ),
  ).toBe(false);
  expect(errors).toEqual([]);
  console.log(
    "Justification modes, margins, keyboard menu, undo, saved setting, and paginated preview passed.",
  );
} finally {
  await closeTestDesktop(app, data);
}
