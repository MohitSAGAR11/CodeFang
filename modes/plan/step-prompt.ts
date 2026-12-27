import type { ActionTracker } from "../agent/action-tracker.ts";
import type { Plan, PlanStep } from "./types.ts";

// Each step is a fresh agent; these caps keep what it inherits small.
const MAX_SUMMARY_CHARS = 1500;
const MAX_HINTS = 5;
const MAX_HINT_CHARS = 200;
const MAX_FILES = 30;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** Files with staged changes, in the order they were first touched. */
function changedFiles(tracker: ActionTracker): string[] {
  const latest = new Map<string, string>();
  for (const a of tracker.getPendingMutations()) {
    if (a.type === "folder_create" || a.type === "tool_execute") continue;
    latest.set(a.path, a.type === "file_delete" ? `${a.path} (deleted)` : a.path);
  }
  return [...latest.values()];
}

export function stepPrompt(plan: Plan, step: PlanStep, tracker: ActionTracker): string {
  const out = [`Goal: ${plan.goal}`];
  if (plan.researchSummary) out.push(`Research: ${clip(plan.researchSummary, MAX_SUMMARY_CHARS)}`);
  out.push(`Step: ${step.title}`, step.description);
  if (step.hints?.length) {
    out.push("Hints:", ...step.hints.slice(0, MAX_HINTS).map((h) => `- ${clip(h, MAX_HINT_CHARS)}`));
  }
  const files = changedFiles(tracker);
  if (files.length) {
    const extra = files.length - MAX_FILES;
    const list = files.slice(0, MAX_FILES).join(", ") + (extra > 0 ? ` and ${extra} more` : "");
    out.push(`Already changed by earlier steps (staged; read before editing): ${list}`);
  }
  return out.join("\n");
}
