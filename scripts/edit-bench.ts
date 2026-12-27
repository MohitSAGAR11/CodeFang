/**
 * Output size of `modify_file` vs `edit_file` on a repo's real commits.
 *
 *   bun scripts/edit-bench.ts <repo path> [rev]
 *
 * For each file a commit modified: the old way sends the whole new file; the
 * new way sends old_string/new_string per hunk (2 lines of context, more if
 * needed to be unique) plus 60 chars of call overhead. The edits are replayed
 * through the real `replaceText` and must rebuild the committed file exactly.
 * Tokens are estimated as chars / 4. No model is called.
 */
import { structuredPatch } from "diff";
import { replaceText } from "../modes/agent/text-edit.ts";

const MAX_COMMITS = "400";
const CONTEXTS = [2, 4, 8, 16, 32, 64];
const CALL_OVERHEAD = 60;
const SOURCE = /\.(ts|tsx|js|jsx|py|rs|go|java|md|css)$/;
const GENERATED = /^(dist\/|build\/|action\/dist)|lock/;

const [repo, rev = "HEAD"] = process.argv.slice(2);
if (!repo || rev.startsWith("-")) {
  console.error("usage: bun scripts/edit-bench.ts <repo path> [rev]");
  process.exit(1);
}

function git(...args: string[]): string {
  const r = Bun.spawnSync(["git", "-C", repo!, "-c", "core.quotepath=false", ...args]);
  if (r.exitCode !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr.toString().trim()}`);
  return r.stdout.toString().replace(/\r\n/g, "\n");
}

type Hunk = ReturnType<typeof structuredPatch>["hunks"][number];

/** One side of a hunk as literal text, honouring "no newline at end of file". */
function side(hunk: Hunk, sign: "-" | "+"): string {
  let out = "";
  let previous = false;
  for (const line of hunk.lines) {
    if (line.startsWith("\\")) {
      if (previous) out = out.slice(0, -1);
      continue;
    }
    previous = line.startsWith(" ") || line.startsWith(sign);
    if (previous) out += `${line.slice(1)}\n`;
  }
  return out;
}

/** Chars the edit calls cost, or undefined if this much context won't replay. */
function replay(before: string, after: string, context: number): number | undefined {
  let text = before;
  let cost = 0;
  for (const hunk of structuredPatch("a", "b", before, after, "", "", { context }).hunks) {
    const oldString = side(hunk, "-");
    const newString = side(hunk, "+");
    try {
      text = replaceText(text, oldString, newString, false, "bench").text;
    } catch {
      return undefined; // ambiguous or empty old_string: try more context
    }
    cost += oldString.length + newString.length + CALL_OVERHEAD;
  }
  return text === after ? cost : undefined;
}

/** Falls back to a full rewrite, as the model would with `modify_file`. */
function editCost(before: string, after: string): { cost: number; rewrite: boolean } {
  for (const context of CONTEXTS) {
    const cost = replay(before, after, context);
    if (cost !== undefined && cost < after.length) return { cost, rewrite: false };
  }
  return { cost: after.length, rewrite: true };
}

const ratios: number[] = [];
let whole = 0;
let edited = 0;
let rewrites = 0;
for (const commit of git("rev-list", "--no-merges", "-n", MAX_COMMITS, rev, "--").split("\n").filter(Boolean)) {
  const files = git("diff-tree", "--no-commit-id", "-r", "--diff-filter=M", "--name-only", commit);
  for (const file of files.split("\n")) {
    if (!SOURCE.test(file) || GENERATED.test(file)) continue;
    const before = git("show", `${commit}~1:${file}`);
    const after = git("show", `${commit}:${file}`);
    if (!after || before === after) continue;
    const { cost, rewrite } = editCost(before, after);
    if (rewrite) rewrites++;
    whole += after.length;
    edited += cost;
    ratios.push(after.length / cost);
  }
}

if (!ratios.length) {
  console.log("No modified source files in this history.");
} else {
  const sorted = [...ratios].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const median = sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  const tokens = (chars: number) => Math.round(chars / 4).toLocaleString("en-US");
  console.log(`edits: ${sorted.length} (${rewrites} cheaper or only possible as a full rewrite)`);
  console.log(`whole-file output: ${tokens(whole)} tokens | edit output: ${tokens(edited)} tokens`);
  console.log(`median per edit: ${median.toFixed(1)}x less output | total: ${(whole / edited).toFixed(1)}x`);
}
