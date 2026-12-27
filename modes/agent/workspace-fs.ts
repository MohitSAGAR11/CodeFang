import fs from "node:fs";
import path from "node:path";

export interface DirEntry {
  name: string;
  isDirectory: boolean;
  /** A symbolic link or junction. It never counts as a directory. */
  isLink?: boolean;
}

export interface FileStat {
  isFile: boolean;
  isDirectory: boolean;
  size: number;
}

/**
 * The storage underneath the staging overlay.
 *
 * Every path the agent supplies goes through `resolve` first, which returns a
 * canonical workspace-relative POSIX key ("" is the root) or throws
 * `Path escapes workspace`. All other methods take only resolved keys.
 *
 * `DiskFS` is the terminal workspace. The web playground swaps in an
 * in-memory implementation so a public demo never touches the server's disk.
 */
export interface WorkspaceFS {
  /** Human label for prompts (a path on disk, or a repo name). */
  readonly label: string;
  /** True when "App.ts" and "app.ts" name the same file. Default false. */
  readonly caseInsensitive?: boolean;
  resolve(rel: string): string;
  /** Where a key leads once links are followed, or undefined if that is outside. Absent when there are no links. */
  follow?(key: string): string | undefined;
  stat(key: string): FileStat | undefined;
  readText(key: string): string;
  readdir(key: string): DirEntry[];
  writeText(key: string, content: string): void;
  mkdirp(key: string): void;
  remove(key: string): void;
}

export const escapeError = (rel: string) =>
  new Error(`Path escapes workspace: ${rel}`);

const swapCase = (s: string): string =>
  s.replace(/\p{L}/gu, (ch) => (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()));

/** Probe the disk rather than guess from the platform: macOS can be either. */
function ignoresCase(dir: string): boolean {
  const other = swapCase(dir);
  if (other === dir) return process.platform === "win32";
  if (!fs.existsSync(dir) || !fs.existsSync(other)) return false;
  return fs.statSync(dir).ino === fs.statSync(other).ino;
}

/** The key of an absolute path relative to `root`, or undefined if it is not under it. */
export function keyUnder(root: string, abs: string): string | undefined {
  const rel = path.relative(root, abs);
  // "..data" is a normal name, so look for the whole segment.
  const leaves = rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
  return leaves ? undefined : rel.split(path.sep).join("/");
}

/** Also true for a broken link, which `existsSync` calls missing. */
function isThere(abs: string): boolean {
  try {
    fs.lstatSync(abs);
    return true;
  } catch {
    return false;
  }
}

export class DiskFS implements WorkspaceFS {
  private readonly root: string;
  readonly caseInsensitive: boolean;

  constructor(root: string) {
    this.root = path.resolve(root);
    this.caseInsensitive = ignoresCase(this.root);
  }

  get label(): string {
    return this.root;
  }

  /** Absolute disk path for an already-resolved key. */
  abs(key: string): string {
    return key ? path.join(this.root, ...key.split("/")) : this.root;
  }

  resolve(rel: string): string {
    const key = keyUnder(this.root, path.resolve(this.root, rel));
    if (key === undefined || this.follow(key) === undefined) throw escapeError(rel);
    return key;
  }

  follow(key: string): string | undefined {
    const missing: string[] = [];
    let at = this.abs(key);
    // A new file has no real path yet, so follow its nearest existing folder.
    while (!isThere(at)) {
      if (at === this.root) return key;
      missing.unshift(path.basename(at));
      at = path.dirname(at);
    }
    try {
      return keyUnder(fs.realpathSync.native(this.root), path.join(fs.realpathSync.native(at), ...missing));
    } catch {
      return undefined; // a broken link: writing to it would create whatever it points to
    }
  }

  stat(key: string): FileStat | undefined {
    const abs = this.abs(key);
    if (!fs.existsSync(abs)) return undefined;
    const s = fs.statSync(abs);
    return { isFile: s.isFile(), isDirectory: s.isDirectory(), size: s.size };
  }

  readText(key: string): string {
    return fs.readFileSync(this.abs(key), "utf8");
  }

  readdir(key: string): DirEntry[] {
    return fs
      .readdirSync(this.abs(key), { withFileTypes: true })
      .map((e) => ({ name: e.name, isDirectory: e.isDirectory(), isLink: e.isSymbolicLink() }));
  }

  writeText(key: string, content: string): void {
    const target = this.abs(key);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, "utf8");
  }

  mkdirp(key: string): void {
    fs.mkdirSync(this.abs(key), { recursive: true });
  }

  remove(key: string): void {
    fs.rmSync(this.abs(key), { force: true });
  }
}

/** Join a resolved directory key and a child name. */
export const joinKey = (dir: string, name: string): string =>
  dir ? `${dir}/${name}` : name;
