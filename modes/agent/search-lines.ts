/** Formatting for `search_files` content matches: `path:line: text`, capped. */

export const MAX_MATCHES = 100;
export const MAX_MATCHES_PER_FILE = 10;
const MAX_OVERFLOW_FILES = 50;
const MAX_LINE_CHARS = 200;

export interface LineMatch {
  line: number;
  text: string;
}

export interface FileMatches {
  path: string;
  matches: LineMatch[];
}

function clipLine(line: string, column: number): string {
  if (line.length <= MAX_LINE_CHARS) return line;
  const from = Math.max(0, column - MAX_LINE_CHARS / 2);
  return `${line.slice(from, from + MAX_LINE_CHARS)} [line clipped]`;
}

/** One entry per line on which a match of `query` starts. */
export function matchingLines(content: string, query: string): LineMatch[] {
  const text = content.replace(/\r\n/g, "\n");
  const needle = query.replace(/\r\n/g, "\n");
  const found: LineMatch[] = [];
  // Report the line the query's text is on, not the one its leading newlines end.
  const lead = Math.max(0, needle.search(/[^\n]/));
  let line = 1;
  let lineStart = 0;
  let at = text.indexOf(needle);
  while (at !== -1) {
    const hit = at + lead;
    for (let nl = text.indexOf("\n", lineStart); nl !== -1 && nl < hit; nl = text.indexOf("\n", lineStart)) {
      line++;
      lineStart = nl + 1;
    }
    const end = text.indexOf("\n", lineStart);
    const whole = text.slice(lineStart, end === -1 ? undefined : end);
    found.push({ line, text: clipLine(whole, hit - lineStart) });
    // One entry per line, so resume after it rather than at the next character.
    at = end === -1 ? -1 : text.indexOf(needle, end + 1 - lead);
  }
  return found;
}

export function formatMatches(files: FileMatches[]): string {
  const out: string[] = [];
  const overflow: string[] = [];
  let budget = MAX_MATCHES;
  for (const { path, matches } of files) {
    const shown = matches.slice(0, Math.min(budget, MAX_MATCHES_PER_FILE));
    budget -= shown.length;
    for (const m of shown) out.push(`${path}:${m.line}: ${m.text}`);
    const hidden = matches.length - shown.length;
    if (hidden) overflow.push(`${path}: ${hidden} more match${hidden === 1 ? "" : "es"}`);
  }
  if (overflow.length) {
    out.push("[search_files: results capped. Narrow the query or pattern, or read these files.]");
    out.push(...overflow.slice(0, MAX_OVERFLOW_FILES));
    const rest = overflow.length - MAX_OVERFLOW_FILES;
    if (rest > 0) out.push(`and ${rest} more files`);
  }
  return out.join("\n");
}
