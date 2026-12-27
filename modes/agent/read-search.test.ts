import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { ToolExecutor } from "./tool-executor.ts";
import { ActionTracker } from "./action-tracker.ts";
import { defaultAgentConfig } from "./types.ts";

let ws: string;

beforeEach(() => {
  ws = fs.mkdtempSync(path.join(tmpdir(), "codefang-read-"));
});

afterEach(() => {
  fs.rmSync(ws, { recursive: true, force: true });
});

const setup = () => {
  const config = { ...defaultAgentConfig(), codebasePath: ws };
  return new ToolExecutor(new ActionTracker(), config);
};
const write = (rel: string, content: string) =>
  fs.writeFileSync(path.join(ws, rel), content, "utf8");
const numbered = (n: number, eol = "\n") =>
  Array.from({ length: n }, (_, i) => `line ${i + 1}`).join(eol) + eol;

describe("read_file ranges", () => {
  test("a small file reads exactly as it is", () => {
    write("s.txt", "a\r\nb");
    expect(setup().readFile("s.txt")).toBe("a\r\nb");
    write("e.txt", "");
    expect(setup().readFile("e.txt")).toBe("");
  });

  test("a long file returns its first part and says how to get the rest", () => {
    write("big.txt", numbered(2500));
    const out = setup().readFile("big.txt");
    expect(out).toStartWith("line 1\n");
    expect(out).toContain("line 1000\n");
    expect(out).not.toContain("line 1001\n");
    expect(out).toContain("lines 1-1000 of 2500");
    expect(out).toContain("offset=1001");
  });

  test("long lines cut the first part on a line boundary", () => {
    write("wide.txt", Array.from({ length: 100 }, () => "x".repeat(1000)).join("\n"));
    const out = setup().readFile("wide.txt");
    expect(out).toContain("lines 1-47 of 100");
    expect(out.length).toBeLessThan(49_000);
  });

  test("one huge line is returned whole", () => {
    const line = "y".repeat(60_000);
    write("min.js", line);
    expect(setup().readFile("min.js")).toBe(line);
  });

  test("offset and limit return those lines verbatim, CRLF included", () => {
    write("w.txt", numbered(10, "\r\n"));
    const out = setup().readFile("w.txt", 3, 2);
    expect(out).toStartWith("line 3\r\nline 4\r\n\n[read_file: lines 3-4 of 10");
  });

  test("what is shown can be used as old_string", () => {
    write("w.txt", numbered(2000, "\r\n"));
    const executor = setup();
    const shown = executor.readFile("w.txt", 1500, 2).split("\n[read_file:")[0]!;
    executor.editFile("w.txt", shown, "changed\r\n");
    expect(executor.readFile("w.txt", 1499, 3)).toStartWith("line 1499\r\nchanged\r\nline 1502\r\n");
  });

  test("offset without limit runs to the end and notes a missing final newline", () => {
    write("t.txt", "a\nb\nc");
    const out = setup().readFile("t.txt", 2);
    expect(out).toStartWith("b\nc\n\n[read_file: lines 2-3 of 3");
    expect(out).toContain("no newline at the end");
    expect(out).not.toContain("offset=");
  });

  test("ranges apply to staged content", () => {
    const executor = setup();
    executor.createFile("n.txt", numbered(5));
    expect(executor.readFile("n.txt", 5, 1)).toStartWith("line 5\n");
  });

  test("bad ranges are refused with the reason", () => {
    write("a.txt", "a\nb\n");
    const executor = setup();
    expect(() => executor.readFile("a.txt", 3)).toThrow(/has 2 lines/);
    expect(() => executor.readFile("a.txt", 0)).toThrow(/offset/);
    expect(() => executor.readFile("a.txt", 1, 0)).toThrow(/limit/);
    expect(() => executor.readFile("a.txt", 1.5)).toThrow(/offset/);
  });
});

describe("search_files with a content query", () => {
  test("shows the matching lines with their numbers", () => {
    write("a.ts", "const x = 1;\r\nfunction needle() {}\r\n// needle again\r\n");
    write("b.ts", "nothing\n");
    expect(setup().searchFiles(".", "*.ts", "needle")).toBe(
      "a.ts:2: function needle() {}\na.ts:3: // needle again",
    );
  });

  test("searches what is staged, not what is on disk", () => {
    write("a.ts", "old needle\n");
    write("gone.ts", "needle\n");
    const executor = setup();
    executor.editFile("a.ts", "old needle", "intro\nnew needle");
    executor.deleteFile("gone.ts");
    executor.createFile("sub/new.ts", "needle too\n");
    expect(executor.searchFiles(".", "*.ts", "needle")).toBe(
      "a.ts:2: new needle\nsub/new.ts:1: needle too",
    );
    expect(executor.searchFiles("sub", "*.ts", "needle")).toBe("sub/new.ts:1: needle too");
    expect(executor.searchFiles(".", "*.ts")).toBe("a.ts\nsub/new.ts");
  });

  test("a query spanning lines reports the line it starts on", () => {
    write("a.ts", "a\r\nfoo\r\nbar\r\n");
    expect(setup().searchFiles(".", "*.ts", "foo\nbar")).toBe("a.ts:2: foo");
  });

  test("a single file as root is filtered too", () => {
    write("a.ts", "hay\nneedle\n");
    const executor = setup();
    expect(executor.searchFiles("a.ts", "*", "needle")).toBe("a.ts:2: needle");
    expect(executor.searchFiles("a.ts", "*", "absent")).toBe("(no matches)");
  });

  test("caps matches per file and in total, and still names the other files", () => {
    for (let i = 10; i < 25; i++) write(`f${i}.ts`, "needle\n".repeat(30));
    const out = setup().searchFiles(".", "*.ts", "needle").split("\n");
    expect(out.filter((l) => /^f\d+\.ts:\d+: /.test(l))).toHaveLength(100);
    expect(out.filter((l) => /^f10\.ts:\d+: /.test(l))).toHaveLength(10);
    expect(out).toContain("f10.ts: 20 more matches");
    expect(out).toContain("f24.ts: 30 more matches");
  });

  test("a very long line is clipped around the match", () => {
    write("min.js", `${"a".repeat(5000)}needle${"b".repeat(5000)}`);
    const out = setup().searchFiles(".", "*.js", "needle");
    expect(out).toContain("needle");
    expect(out).toContain("[line clipped]");
    expect(out.length).toBeLessThan(300);
  });
});

describe("search_files in a folder that exists only in staging", () => {
  test("lists and searches the files in it", () => {
    const executor = setup();
    executor.createFile("sub/deep/new.ts", "needle\n");
    expect(executor.searchFiles("sub", "*")).toBe("sub/deep/new.ts");
    expect(executor.searchFiles("sub", "*", "needle")).toBe("sub/deep/new.ts:1: needle");
    expect(executor.searchFiles("sub", "*.md")).toBe("(no matches)");
  });
});

describe("content search cost", () => {
  test("a long one-line file full of matches is scanned once", () => {
    write("min.js", "a;".repeat(256 * 1024));
    const started = performance.now();
    expect(setup().searchFiles(".", "*.js", "a")).toStartWith("min.js:1: a;a;");
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("a query that starts with a newline", () => {
  test("reports the line its text is on", () => {
    write("a.ts", "x\r\nneedle\r\n\r\nneedle\r\n");
    expect(setup().searchFiles(".", "*.ts", "\nneedle")).toBe("a.ts:2: needle\na.ts:4: needle");
    expect(setup().searchFiles(".", "*.ts", "\r\n\r\nneedle")).toBe("a.ts:4: needle");
  });
});

describe("content search stays inside the policy", () => {
  test("never matches .env, excluded folders or oversized files, on disk or staged", () => {
    fs.mkdirSync(path.join(ws, "node_modules"));
    write(".env", "SECRET_TOKEN\n");
    write("node_modules/x.ts", "SECRET_TOKEN\n");
    write("big.ts", "SECRET_TOKEN\n".padEnd(2000, "x"));
    const config = { ...defaultAgentConfig(), codebasePath: ws, maxFileSizeToRead: 1000 };
    const executor = new ToolExecutor(new ActionTracker(), config);
    expect(executor.searchFiles(".", "*", "SECRET_TOKEN")).toBe("(no matches)");
    executor.createFile("staged.ts", "SECRET_TOKEN\n".padEnd(2000, "x"));
    expect(executor.searchFiles(".", "*", "SECRET_TOKEN")).toBe("(no matches)");
  });
});

describe("modify_file and files too long to read in one go", () => {
  for (const [name, content] of [
    ["too many lines", numbered(2500)],
    ["too many characters", `${"x".repeat(1000)}\n`.repeat(100)],
    ["over the size limit", "y".repeat(1024 * 1024 + 1)],
  ] as const) {
    test(`refuses a rewrite: ${name}`, () => {
      write("big.txt", content);
      const executor = setup();
      expect(() => executor.modifyFile("big.txt", "line 1\n")).toThrow(/edit_file.*delete_file.*create_file/);
      expect(executor.getEffectiveText("big.txt")).toBe(content);
    });
  }

  test("delete_file then create_file still rewrites it", () => {
    write("big.txt", numbered(2500));
    const executor = setup();
    executor.deleteFile("big.txt");
    executor.createFile("big.txt", "new\n");
    expect(executor.readFile("big.txt")).toBe("new\n");
  });

  test("a file that reads whole can still be rewritten", () => {
    write("ok.txt", numbered(1000));
    write("min.js", "z".repeat(60_000));
    const executor = setup();
    executor.modifyFile("ok.txt", "new\n");
    executor.modifyFile("min.js", "new\n");
  });
});
