import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { ToolExecutor } from "./tool-executor.ts";
import { ActionTracker } from "./action-tracker.ts";
import { defaultAgentConfig } from "./types.ts";

/** Holds the workspace and, next to it, a folder no tool may reach. */
let base: string;
let tracker: ActionTracker;
let executor: ToolExecutor;

const write = (rel: string, content: string) => {
  const abs = path.join(base, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, "utf8");
};

// A junction needs no special rights on Windows. Other systems ignore the type.
const link = (name: string, target: string, type: "junction" | "file" = "junction") =>
  fs.symlinkSync(path.join(base, target), path.join(base, "workspace", name), type);

/** Windows allows links to files only in developer mode. */
const canLinkFiles = (() => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), "codefang-probe-"));
  try {
    fs.symlinkSync(path.join(dir, "a"), path.join(dir, "b"), "file");
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();

beforeEach(() => {
  base = fs.mkdtempSync(path.join(tmpdir(), "codefang-links-"));
  write("outside/secret.txt", "TOP SECRET");
  write("workspace/src/docs/guide.md", "hello docs");
  write("workspace/node_modules/pkg/index.js", "module code");
  tracker = new ActionTracker();
  executor = new ToolExecutor(tracker, { ...defaultAgentConfig(), codebasePath: path.join(base, "workspace") });
});

afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true });
});

describe("links to a skill", () => {
  const before = process.env.SKILLS_DIRS;
  afterEach(() => {
    if (before === undefined) delete process.env.SKILLS_DIRS;
    else process.env.SKILLS_DIRS = before;
  });

  test("can't leave the skill folder when it came with the project", () => {
    write("workspace/skills/own/SKILL.md", "project skill");
    link("skills/shared", "outside");
    process.env.SKILLS_DIRS = path.join(base, "workspace", "skills");

    expect(executor.readSkill("skills/own/SKILL.md")).toBe("project skill");
    expect(() => executor.readSkill("skills/shared/secret.txt")).toThrow(/outside skill roots/);
  });

  test("may lead anywhere from the user's own skill folder", () => {
    write("my-skills/readme.txt", "");
    write("shared-skill/SKILL.md", "linked skill");
    fs.symlinkSync(path.join(base, "shared-skill"), path.join(base, "my-skills", "linked"), "junction");
    process.env.SKILLS_DIRS = path.join(base, "my-skills");

    expect(executor.readSkill(path.join(base, "my-skills", "linked", "SKILL.md"))).toBe("linked skill");
  });
});

describe("links in the workspace", () => {
  test("that lead outside can't be read, listed, searched or written through", () => {
    link("shared", "outside");

    expect(() => executor.readFile("shared/secret.txt")).toThrow(/escapes workspace/);
    expect(() => executor.listFiles("shared", true)).toThrow(/escapes workspace/);
    expect(() => executor.searchFiles("shared", "**/*", "SECRET")).toThrow(/escapes workspace/);
    expect(() => executor.createFile("shared/new.ts", "x")).toThrow(/escapes workspace/);
    expect(tracker.getPendingMutations()).toHaveLength(0);
  });

  test("that lead outside stay out of listings and searches", () => {
    link("shared", "outside");

    expect(executor.listFiles(".", false)).toBe("src/");
    expect(executor.searchFiles(".", "**/*", "SECRET")).toBe("(no matches)");
  });

  test.skipIf(!canLinkFiles)("to a file outside are neither read nor searched", () => {
    link("notes.txt", "outside/secret.txt", "file");

    expect(() => executor.readFile("notes.txt")).toThrow(/escapes workspace/);
    expect(executor.searchFiles(".", "**/*", "SECRET")).toBe("(no matches)");
  });

  test("to an excluded folder are excluded too", () => {
    link("vendor", "workspace/node_modules");

    expect(() => executor.readFile("vendor/pkg/index.js")).toThrow(/excluded by policy/);
    expect(() => executor.analyzeCodebase("vendor")).toThrow(/excluded by policy/);
    expect(executor.listFiles(".", false)).toBe("src/");
  });

  test("to a folder in the workspace keep working", () => {
    link("docs", "workspace/src/docs");

    expect(executor.readFile("docs/guide.md")).toBe("hello docs");
    expect(executor.listFiles(".", false)).toBe("docs\nsrc/");
    expect(executor.searchFiles(".", "**/*", "hello")).toContain("src/docs/guide.md");
  });

  test("to a name that only starts with two dots keep working", () => {
    write("workspace/..data/config.json", "{}");
    link("config", "workspace/..data");

    expect(executor.readFile("config/config.json")).toBe("{}");
  });

  test("that are broken are never written through", () => {
    link("gone", "missing");

    expect(() => executor.createFile("gone/new.ts", "x")).toThrow(/escapes workspace/);
  });
});
