import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { ToolExecutor } from "./tool-executor.ts";
import { ActionTracker } from "./action-tracker.ts";
import { groupPending } from "./review-groups.ts";
import { defaultAgentConfig } from "./types.ts";
import { MemoryFS } from "../../web-demo/server/memory-fs.ts";

/** Whether the temp disk treats "A" and "a" as the same file (Windows, default macOS). */
const insensitive = (() => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), "codefang-probe-"));
  fs.writeFileSync(path.join(dir, "probe"), "");
  const same = fs.existsSync(path.join(dir, "PROBE"));
  fs.rmSync(dir, { recursive: true, force: true });
  return same;
})();

let ws: string;

beforeEach(() => {
  ws = fs.mkdtempSync(path.join(tmpdir(), "codefang-case-"));
});

afterEach(() => {
  fs.rmSync(ws, { recursive: true, force: true });
});

function setup() {
  const tracker = new ActionTracker();
  const config = { ...defaultAgentConfig(), codebasePath: ws };
  return { tracker, executor: new ToolExecutor(tracker, config) };
}

const read = (rel: string) => fs.readFileSync(path.join(ws, rel), "utf8");

function approveAndApply(tracker: ActionTracker, executor: ToolExecutor) {
  for (const a of tracker.getPendingMutations()) tracker.updateStatus(a.id, "approved", true);
  expect(executor.applyApprovedFromTracker().errors).toEqual([]);
}

const paths = (tracker: ActionTracker) =>
  groupPending(tracker.getPendingMutations()).map((g) => g.label.split(" ")[0]);

describe.if(insensitive)("two spellings of one path on a case-insensitive disk", () => {
  test("edits to an existing file share one diff, and both reach the disk", () => {
    fs.mkdirSync(path.join(ws, "Src"));
    fs.writeFileSync(path.join(ws, "Src", "app.ts"), "one\ntwo\n");
    const { executor, tracker } = setup();

    executor.editFile("src/App.ts", "one", "ONE");
    executor.editFile("SRC/APP.TS", "two", "TWO");

    expect(paths(tracker)).toEqual(["Src/app.ts"]);
    approveAndApply(tracker, executor);
    expect(read("Src/app.ts")).toBe("ONE\nTWO\n");
  });

  test("a staged file and its folder are found under any spelling", () => {
    const { executor, tracker } = setup();
    executor.createFile("Lib/New.ts", "needle\n");
    executor.editFile("lib/new.ts", "needle", "needle 2");
    executor.createFile("LIB/other.ts", "x\n");

    expect(executor.readFile("lib/NEW.ts")).toBe("needle 2\n");
    expect(executor.searchFiles("lib", "*", "needle")).toBe("Lib/New.ts:1: needle 2");
    expect(paths(tracker)).toEqual(["Lib/New.ts", "Lib/other.ts"]);
  });

  test("a file staged for deletion is gone under any spelling", () => {
    fs.writeFileSync(path.join(ws, "old.ts"), "a\n");
    const { executor } = setup();
    executor.deleteFile("OLD.ts");
    expect(() => executor.readFile("Old.ts")).toThrow(/not found/);
    executor.createFile("Old.ts", "b\n");
    expect(executor.readFile("old.TS")).toBe("b\n");
  });
});

describe("a case-sensitive workspace", () => {
  test("the web demo's virtual repo keeps spellings apart", () => {
    const repo = new MemoryFS("demo", [["app.ts", "one\n"]]);
    const executor = new ToolExecutor(new ActionTracker(), defaultAgentConfig(), repo);
    executor.createFile("App.ts", "two\n");
    expect(executor.readFile("app.ts")).toBe("one\n");
    expect(executor.readFile("App.ts")).toBe("two\n");
  });
});
