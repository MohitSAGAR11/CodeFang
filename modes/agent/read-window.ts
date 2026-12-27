/**
 * The line window `read_file` returns. The lines themselves are verbatim (no
 * numbering, endings kept) so they can be copied into `edit_file`.
 */

export const MAX_READ_LINES = 1000;
export const MAX_READ_CHARS = 48_000;

function assertPositive(value: number | undefined, name: string): void {
  if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
    throw new Error(`read_file: ${name} must be a whole number, 1 or more`);
  }
}

/** How many lines fit the default caps; always at least one. */
function cappedCount(lines: string[]): number {
  let chars = 0;
  let count = 0;
  while (count < lines.length && count < MAX_READ_LINES) {
    chars += lines[count]!.length;
    if (chars > MAX_READ_CHARS && count > 0) break;
    count++;
  }
  return count;
}

/** Whether a read without a range would show only the start of `text`. */
export function exceedsReadCap(text: string): boolean {
  const lines = text.split(/(?<=\n)/);
  return cappedCount(lines) < lines.length;
}

export function readWindow(text: string, offset?: number, limit?: number): string {
  assertPositive(offset, "offset");
  assertPositive(limit, "limit");
  const lines = text.split(/(?<=\n)/);
  const start = (offset ?? 1) - 1;
  if (start > 0 && start >= lines.length) {
    throw new Error(`read_file: offset ${offset} is past the end; the file has ${lines.length} lines`);
  }
  const rest = lines.slice(start);
  const shown = rest.slice(0, limit ?? cappedCount(rest));
  if (start === 0 && shown.length === lines.length) return text;

  const last = start + shown.length;
  const body = shown.join("");
  let note = `lines ${start + 1}-${last} of ${lines.length}.`;
  if (last < lines.length) note += ` Use offset=${last + 1} for more.`;
  else if (!body.endsWith("\n")) note += " The file has no newline at the end.";
  return `${body}${body.endsWith("\n") ? "" : "\n"}\n[read_file: ${note} This note is not part of the file.]`;
}
