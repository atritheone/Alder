import { describe, expect, it } from "vitest";
import {
  usesPageWorkspace,
  toolbarSupports,
  formatActionSupported,
} from "./documentCapabilities";
import type { Project } from "./types";

function project(settings: Record<string, unknown>) {
  return { settings, clips: [] } as unknown as Project;
}

describe("document pagination", () => {
  it.each(["md", "markdown", "html", "htm", "epub"])(
    "keeps %s imports continuous even when saved as Word or Alder",
    (sourceFormat) => {
      expect(
        usesPageWorkspace(
          project({
            documentKind: "book",
            preferredFormat: "alder",
            sourceFormat,
          }),
        ),
      ).toBe(false);
    },
  );

  it.each(["docx", "odt", "rtf", "pdf"])("retains %s pages", (sourceFormat) => {
    expect(
      usesPageWorkspace(project({ documentKind: "docx", sourceFormat })),
    ).toBe(true);
  });

  it("keeps native books and Word documents paged and leaves the TXT workspace alone", () => {
    expect(
      usesPageWorkspace(
        project({ documentKind: "book", preferredFormat: "pdf" }),
      ),
    ).toBe(true);
    expect(usesPageWorkspace(project({ documentKind: "docx" }))).toBe(true);
    expect(usesPageWorkspace(project({ documentKind: "txt" }))).toBe(true);
  });

  it("recognizes a previously opened Markdown file from its save format", () => {
    expect(
      usesPageWorkspace(
        project({ documentKind: "docx", preferredFormat: "md" }),
      ),
    ).toBe(false);
  });

  it.each(["HTML", "htm", "epub"])(
    "recognizes a legacy %s open but preserves pages when added to a document",
    (suffix) => {
      const original = { id: "original", createdAt: "2026-10-01T12:00:00Z" };
      const imported = { id: "imported", createdAt: original.createdAt };
      const saved = {
        settings: { documentKind: "docx", preferredFormat: "docx" },
        lastImport: { name: `source.${suffix}`, clipId: imported.id },
        clips: [original, imported],
      } as unknown as Project;
      expect(usesPageWorkspace(saved)).toBe(false);
      imported.createdAt = "2026-10-02T12:00:00Z";
      expect(usesPageWorkspace(saved)).toBe(true);
    },
  );
});

it("scopes text tools to TXT and rich tools to formats that retain them", () => {
  expect(toolbarSupports("txt", "txt-tools")).toBe(true);
  for (const type of [
    "docx",
    "book",
    "odt",
    "rtf",
    "md",
    "html",
    "alder",
  ] as const)
    expect(toolbarSupports(type, "txt-tools")).toBe(false);
  expect(toolbarSupports("txt", "emphasis")).toBe(false);
  expect(toolbarSupports("docx", "emphasis")).toBe(true);
  expect(toolbarSupports("md", "emphasis")).toBe(true);
  for (const feature of [
    "images",
    "tables",
    "font-format",
    "underline",
    "review",
  ] as const)
    expect(toolbarSupports("md", feature)).toBe(false);
  expect(toolbarSupports("rtf", "review")).toBe(false);
  expect(toolbarSupports("odt", "review")).toBe(false);
  expect(toolbarSupports("book", "review")).toBe(true);
});
it("hides unsupported metadata commands in the formatting overflow menu", () => {
  for (const type of ["odt", "rtf", "html", "md"] as const) {
    for (const label of [
      "Review changes…",
      "Comments…",
      "Insert form field…",
      "Index entries…",
    ])
      expect(formatActionSupported(type, label)).toBe(false);
    expect(formatActionSupported(type, "Insert link…")).toBe(true);
  }
  expect(formatActionSupported("docx", "Review changes…")).toBe(true);
  expect(formatActionSupported("book", "Insert form field…")).toBe(true);
});
