import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { ToolExecutor } from "./tool-executor.ts";
import { ActionTracker } from "./action-tracker.ts";
import { createAgentTools, createReadOnlyTools } from "./agent-tools.ts";
import { groupPending } from "./review-groups.ts";
import { defaultAgentConfig, type AgentConfig } from "./types.ts";

let ws: string;

beforeEach(() => {
  ws = fs.mkdtempSync(path.join(tmpdir(), "codefang-edit-"));
});

afterEach(() => {
  fs.rmSync(ws, { recursive: true, force: true });
});

function setup(extra: Partial<AgentConfig> = {}) {
  const config = { ...defaultAgentConfig(), codebasePath: ws, ...extra };
  const tracker = new ActionTracker();
  return { tracker, executor: new ToolExecutor(tracker, config) };
}

const write = (rel: string, content: string) =>
  fs.writeFileSync(path.join(ws, rel), content, "utf8");
const read = (rel: string) => fs.readFileSync(path.join(ws, rel), "utf8");

const approveAll = (tracker: ActionTracker) => {
  for (const a of tracker.getPendingMutations())
    tracker.updateStatus(a.id, "approved", true);
};

describe("edit_file staging", () => {
  test("stages a replacement and leaves disk alone until approval", () => {
    write("a.ts", "const a = 1;\nconst b = 2;\n");
    const { executor, tracker } = setup();

    executor.editFile("a.ts", "a = 1", "a = 10");

    expect(read("a.ts")).toBe("const a = 1;\nconst b = 2;\n");
    expect(executor.readFile("a.ts")).toBe("const a = 10;\nconst b = 2;\n");
    const [group] = groupPending(tracker.getPendingMutations());
    expect(group!.patch).toContain("-const a = 1;");
    expect(group!.patch).toContain("+const a = 10;");

    approveAll(tracker);
    expect(executor.applyApprovedFromTracker().errors).toEqual([]);
    expect(read("a.ts")).toBe("const a = 10;\nconst b = 2;\n");
  });

  test("edits stack, and the diff runs from the disk version to the last edit", () => {
    write("a.ts", "one\ntwo\n");
    const { executor, tracker } = setup();

    executor.editFile("a.ts", "one", "ONE");
    executor.editFile("a.ts", "ONE\ntwo", "ONE\nTWO");

    const groups = groupPending(tracker.getPendingMutations());
    expect(groups).toHaveLength(1);
    expect(groups[0]!.patch).toContain("-one");
    expect(groups[0]!.patch).toContain("+TWO");
    approveAll(tracker);
    executor.applyApprovedFromTracker();
    expect(read("a.ts")).toBe("ONE\nTWO\n");
  });

  test("edits a file that was only staged", () => {
    const { executor, tracker } = setup();
    executor.createFile("new.ts", "hello\n");
    executor.editFile("new.ts", "hello", "bye");
    expect(fs.existsSync(path.join(ws, "new.ts"))).toBe(false);
    approveAll(tracker);
    executor.applyApprovedFromTracker();
    expect(read("new.ts")).toBe("bye\n");
  });

  test("replace_all replaces every match", () => {
    write("a.ts", "x x x\n");
    const { executor } = setup();
    expect(executor.editFile("a.ts", "x", "y", true)).toContain("3 replacements");
    expect(executor.readFile("a.ts")).toBe("y y y\n");
  });

  test("new_string is inserted literally, including $ patterns", () => {
    write("a.ts", "value\n");
    const { executor } = setup();
    executor.editFile("a.ts", "value", "$& $1 $$");
    expect(executor.readFile("a.ts")).toBe("$& $1 $$\n");
  });
});

describe("edit_file line endings", () => {
  for (const [name, eol] of [["LF", "\n"], ["CRLF", "\r\n"]] as const) {
    test(`matches a CRLF file when the model sends ${name}, and keeps CRLF`, () => {
      write("w.ts", "a\r\nb\r\nc\r\n");
      const { executor } = setup();
      executor.editFile("w.ts", `a${eol}b`, `a${eol}B${eol}B2`);
      expect(executor.readFile("w.ts")).toBe("a\r\nB\r\nB2\r\nc\r\n");
    });
  }

  test("an LF file stays LF when the model sends CRLF", () => {
    write("u.ts", "a\nb\n");
    const { executor } = setup();
    executor.editFile("u.ts", "a\r\nb", "a\r\nc");
    expect(executor.readFile("u.ts")).toBe("a\nc\n");
  });

  test("a new line added to a single CRLF line uses CRLF", () => {
    write("w.ts", "a\r\nb\r\n");
    const { executor } = setup();
    executor.editFile("w.ts", "b", "b\nc");
    expect(executor.readFile("w.ts")).toBe("a\r\nb\r\nc\r\n");
  });

  test("old_string that starts with a newline is one match in a CRLF file", () => {
    write("w.ts", "a\r\nfoo\r\n");
    const { executor } = setup();
    executor.editFile("w.ts", "\nfoo", "\nbar");
    expect(executor.readFile("w.ts")).toBe("a\r\nbar\r\n");
  });

  test("mixed endings outside the edit are left as they were", () => {
    write("m.ts", "a\r\nb\nc\r\n");
    const { executor } = setup();
    executor.editFile("m.ts", "c", "C");
    expect(executor.readFile("m.ts")).toBe("a\r\nb\nC\r\n");
  });
});

describe("edit_file errors the model can act on", () => {
  const cases: Array<[string, (e: ToolExecutor) => unknown, RegExp]> = [
    ["missing file", (e) => e.editFile("nope.ts", "a", "b"), /file not found: nope\.ts.*create_file/],
    ["text not found", (e) => e.editFile("a.ts", "zzz", "b"), /not found in a\.ts.*read_file/],
    ["several matches", (e) => e.editFile("a.ts", "dup", "b"), /2 places.*lines 1, 2.*replace_all/],
    ["overlapping matches", (e) => e.editFile("o.ts", "aa", "b"), /2 places/],
    ["empty old_string", (e) => e.editFile("a.ts", "", "b"), /old_string is empty/],
    ["identical strings", (e) => e.editFile("a.ts", "dup", "dup"), /identical/],
    ["identical but for line endings", (e) => e.editFile("a.ts", "dup\n", "dup\r\n"), /identical/],
    ["excluded path", (e) => e.editFile(".env", "a", "b"), /excluded/],
    ["path escape", (e) => e.editFile("../x.ts", "a", "b"), /escapes workspace/],
    ["non UTF-8 file", (e) => e.editFile("bin.ts", "ok", "no"), /not valid UTF-8/],
  ];
  for (const [name, run, message] of cases) {
    test(name, () => {
      write("a.ts", "dup\ndup\n");
      write("o.ts", "aaa\n");
      write(".env", "a");
      fs.writeFileSync(path.join(ws, "bin.ts"), Buffer.from([0x6f, 0x6b, 0xff]));
      const { executor, tracker } = setup();
      expect(() => run(executor)).toThrow(message);
      expect(tracker.getPendingMutations()).toEqual([]);
    });
  }

  test("file staged for deletion", () => {
    write("a.ts", "a\n");
    const { executor } = setup();
    executor.deleteFile("a.ts");
    expect(() => executor.editFile("a.ts", "a", "b")).toThrow(/staged for deletion/);
  });

  test("respects the modification switch and the size caps", () => {
    write("a.ts", "abc\n");
    const off = defaultAgentConfig().tools;
    off.allowFileModification = false;
    expect(() => setup({ tools: off }).executor.editFile("a.ts", "a", "b")).toThrow(/disabled/);
    expect(() => setup({ maxWriteBytes: 5 }).executor.editFile("a.ts", "abc", "abcdefgh")).toThrow(/too large/);
    expect(() => setup({ maxFileSizeToRead: 2 }).executor.editFile("a.ts", "a", "b")).toThrow(/too large/);
  });
});

describe("edit_file tool", () => {
  test("is offered with the write tools only", () => {
    const { executor } = setup();
    expect(Object.keys(createAgentTools(executor))).toContain("edit_file");
    expect(Object.keys(createReadOnlyTools(executor))).not.toContain("edit_file");
  });
});

describe("exclusions ignore letter case", () => {
  test("read_file and edit_file refuse other spellings of excluded paths", () => {
    write(".env", "KEY=abc\n");
    const { executor } = setup();
    for (const p of [".ENV", ".Env.local", "Node_Modules/x.ts", ".GIT/config", "debug.LOG"]) {
      expect(() => executor.readFile(p)).toThrow(/excluded/);
    }
    expect(() => executor.editFile(".ENV", "KEY=a", "KEY=z")).toThrow(/excluded/);
  });
});

describe("edit_file checks the size before building the result", () => {
  test("refuses a replace_all far larger than a string can be", () => {
    write("a.ts", "e".repeat(3000));
    const { executor } = setup({ maxWriteBytes: 200 * 1024 });
    expect(() => executor.editFile("a.ts", "e", "z".repeat(1_000_000), true)).toThrow(
      "Write too large: a.ts (3000000000 bytes)",
    );
  });

  test("counts bytes and CRLF exactly at the limit", () => {
    write("w.ts", "a\r\na\r\n");
    const result = "é\r\nb\r\né\r\nb\r\n";
    const bytes = Buffer.byteLength(result);
    expect(() => setup({ maxWriteBytes: bytes - 1 }).executor.editFile("w.ts", "a", "é\nb", true)).toThrow(`(${bytes} bytes)`);
    const { executor } = setup({ maxWriteBytes: bytes, maxOverlayBytes: bytes });
    executor.editFile("w.ts", "a", "é\nb", true);
    expect(executor.readFile("w.ts")).toBe(result);
  });
});
