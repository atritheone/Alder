// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { api } from "./api";
import type { Project } from "./types";
import { useProofreading } from "./useProofreading";

vi.mock("./api", () => ({ api: vi.fn() }));

it("reports pending sentence review and keeps a spelling-only recheck fast", async () => {
  const project = {
    id: "book",
    language: "en-GB",
    settings: {},
    dictionary: [],
    ideas: [],
    styles: [],
  } as unknown as Project;
  const jobs = new Map<
    string,
    { id: string; revision: boolean; targetId: string }
  >();
  const cancellations: string[] = [];
  vi.mocked(api).mockImplementation(async (path, method, payload) => {
    if (path === "/api/proofreading/capabilities") {
      return {
        engines: { model: { available: true }, rules: { available: true } },
      };
    }
    if (method === "DELETE") {
      cancellations.push(path);
      return {};
    }
    if (method === "POST") {
      const { revision, targetId } = payload as {
        revision?: boolean;
        targetId: string;
      };
      const job = { id: String(jobs.size + 1), revision: !!revision, targetId };
      jobs.set(job.id, job);
      return {
        ...job,
        annotations: [],
        warnings: [],
        sequence: 0,
        status: "queued",
      };
    }
    const job = jobs.get(path.split("/").at(-1)!)!;
    return {
      ...job,
      annotations: [],
      warnings: [],
      sequence: 1,
      status: job.revision ? "running" : "completed",
      message: job.revision
        ? "Reviewing grammar with the local model…"
        : "Check complete.",
    };
  });
  const root = createRoot(document.createElement("div"));
  const flush = async () => {};
  let review!: ReturnType<typeof useProofreading>;
  function Editor() {
    review = useProofreading("She walked home.", "chapter", project, flush);
    return null;
  }
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  try {
    await act(async () => root.render(createElement(Editor)));
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(review.result?.status).toBe("completed");
    expect(review.revisionBusy).toBe(true);
    expect(review.status).toBe("Reviewing sentence structure…");

    await act(async () => vi.advanceTimersByTimeAsync(700));
    expect(review.status).toBe("Reviewing grammar with the local model…");
    expect([...jobs.values()].map((job) => job.revision)).toEqual([false, true]);

    await act(async () => review.fastOnly());
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(cancellations).toContain("/api/proofreading/jobs/2");
    expect([...jobs.values()].map((job) => job.revision)).toEqual([
      false,
      true,
      false,
    ]);
    expect(review.revisionBusy).toBe(false);
    expect(review.status).toBe("Check complete.");

    await act(async () => review.improve(0, 16));
    await act(async () => vi.advanceTimersByTimeAsync(150));
    expect(jobs.get("4")?.revision).toBe(true);
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.mocked(api).mockReset();
  }
});
