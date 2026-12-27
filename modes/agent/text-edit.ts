/**
 * Literal find-and-replace for `edit_file`. Line endings are ignored while
 * matching, and whatever the file already uses is what gets written.
 */

const toLF = (s: string): string => s.replace(/\r\n/g, "\n");

const escapeRegExp = (s: string): string =>
  s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function dominantEol(text: string): string {
  const crlf = text.split("\r\n").length - 1;
  const lf = text.split("\n").length - 1;
  return crlf > lf / 2 ? "\r\n" : "\n";
}

/** The ending used inside the matched text, else the file's usual one. */
function eolFor(matched: string, fileEol: string): string {
  if (matched.includes("\r\n")) return "\r\n";
  return matched.includes("\n") ? "\n" : fileEol;
}

/** Every start position, overlaps included, so ambiguity is never missed. */
function findAll(text: string, pattern: RegExp): RegExpExecArray[] {
  const found: RegExpExecArray[] = [];
  pattern.lastIndex = 0;
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    // Starting on the "\n" of a matched "\r\n" is the same place, not a second one.
    const last = found[found.length - 1];
    if (!(text[m.index] === "\n" && last?.index === m.index - 1 && text[m.index - 1] === "\r")) {
      found.push(m);
    }
    pattern.lastIndex = m.index + 1;
  }
  return found;
}

/** UTF-8 size of `text` with every match replaced by `to`, without building it. */
function resultBytes(text: string, matches: RegExpExecArray[], to: string, fileEol: string): number {
  const plain = Buffer.byteLength(to, "utf8");
  const newlines = to.split("\n").length - 1;
  return matches.reduce((total, m) => {
    const added = plain + (eolFor(m[0], fileEol) === "\r\n" ? newlines : 0);
    return total + added - Buffer.byteLength(m[0], "utf8");
  }, Buffer.byteLength(text, "utf8"));
}

const lineOf = (text: string, index: number): number =>
  text.slice(0, index).split("\n").length;

export function replaceText(
  text: string,
  oldString: string,
  newString: string,
  replaceAll: boolean,
  file: string,
  /** Told the result's size in bytes before it is built; throws to refuse it. */
  checkSize: (bytes: number) => void = () => {},
): { text: string; count: number } {
  const fail = (why: string) => new Error(`edit_file: ${why}`);
  if (!oldString) {
    throw fail("old_string is empty. Give the exact text to replace, or use modify_file to rewrite the file.");
  }
  const from = toLF(oldString);
  const to = toLF(newString);
  if (from === to) {
    throw fail("old_string and new_string are identical, so there is nothing to change.");
  }
  const pattern = new RegExp(from.split("\n").map(escapeRegExp).join("\\r?\\n"), "g");
  const matches = replaceAll ? [...text.matchAll(pattern)] : findAll(text, pattern);
  if (!matches.length) {
    throw fail(`old_string not found in ${file}. Use read_file and copy the text exactly, including indentation.`);
  }
  if (matches.length > 1 && !replaceAll) {
    const lines = matches.slice(0, 10).map((m) => lineOf(text, m.index)).join(", ");
    throw fail(
      `old_string matches ${matches.length} places in ${file} (lines ${lines}). Add surrounding lines to make it unique, or set replace_all.`,
    );
  }

  const fileEol = dominantEol(text);
  checkSize(resultBytes(text, matches, to, fileEol));
  let out = "";
  let end = 0;
  for (const m of matches) {
    out += text.slice(end, m.index) + to.split("\n").join(eolFor(m[0], fileEol));
    end = m.index + m[0].length;
  }
  return { text: out + text.slice(end), count: matches.length };
}
