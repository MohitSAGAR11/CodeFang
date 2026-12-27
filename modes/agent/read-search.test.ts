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
