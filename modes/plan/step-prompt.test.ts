import { describe, expect, test } from "bun:test";
import { ActionTracker } from "../agent/action-tracker.ts";
import { stepPrompt } from "./step-prompt.ts";
import type { Plan, PlanStep } from "./types.ts";

const step: PlanStep = { id: "step-2", title: "Add signal", description: "Support AbortSignal" };
const plan: Plan = { goal: "improve retry", steps: [step] };

const stage = (tracker: ActionTracker, type: "file_create" | "file_modify" | "file_delete" | "code_analysis", path: string) =>
  tracker.log({ type, path, details: {}, status: "pending" });

describe("stepPrompt", () => {
  test("is just goal and step when there is nothing else to pass on", () => {
    expect(stepPrompt(plan, step, new ActionTracker())).toBe(
      "Goal: improve retry\nStep: Add signal\nSupport AbortSignal",
    );
  });

  test("passes on the research summary, hints and earlier changes", () => {
    const tracker = new ActionTracker();
    stage(tracker, "file_modify", "src/retry.ts");
    stage(tracker, "file_modify", "src/retry.ts");
    stage(tracker, "file_create", "src/signal.ts");
    stage(tracker, "file_delete", "src/old.ts");
    stage(tracker, "code_analysis", "src/read-only.ts");

    const out = stepPrompt(
      { ...plan, researchSummary: "retry() cannot be cancelled" },
      { ...step, hints: ["see src/retry.ts"] },
      tracker,
    );

    expect(out).toContain("Research: retry() cannot be cancelled");
    expect(out).toContain("- see src/retry.ts");
    expect(out).toContain("src/retry.ts, src/signal.ts, src/old.ts (deleted)");
    expect(out).not.toContain("read-only.ts");
  });

  test("stays small", () => {
    const tracker = new ActionTracker();
    for (let i = 0; i < 500; i++) stage(tracker, "file_create", `f${i}.ts`);
    const out = stepPrompt(
      { ...plan, researchSummary: "r".repeat(50_000) },
      { ...step, hints: Array.from({ length: 100 }, () => "h".repeat(5_000)) },
      tracker,
    );
    expect(out).toContain("and 470 more");
    expect(out.length).toBeLessThan(4_000);
  });
});
