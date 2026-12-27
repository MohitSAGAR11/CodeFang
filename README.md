```
 ██████╗ ██████╗ ██████╗ ███████╗███████╗ █████╗ ███╗   ██╗ ██████╗
██╔════╝██╔═══██╗██╔══██╗██╔════╝██╔════╝██╔══██╗████╗  ██║██╔════╝
██║     ██║   ██║██║  ██║█████╗  █████╗  ███████║██╔██╗ ██║██║  ███╗
██║     ██║   ██║██║  ██║██╔══╝  ██╔══╝  ██╔══██║██║╚██╗██║██║   ██║
╚██████╗╚██████╔╝██████╔╝███████╗██║     ██║  ██║██║ ╚████║╚██████╔╝
 ╚═════╝ ╚═════╝ ╚═════╝ ╚══════╝╚═╝     ╚═╝  ╚═╝╚═╝  ╚═══╝ ╚═════╝
```

<p align="center">
  <b>▼ Agentic coding in your terminal — and in your Telegram DMs.</b>
</p>

<p align="center">
  <img alt="Bun" src="https://img.shields.io/badge/Bun-1.4-000?logo=bun&logoColor=fff">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=fff">
  <img alt="AI SDK" src="https://img.shields.io/badge/AI%20SDK-v7-8b5cf6">
  <img alt="OpenRouter" src="https://img.shields.io/badge/OpenRouter-any%20model-a78bfa">
  <img alt="Tests" src="https://img.shields.io/badge/tests-231%20passing-3fb950">
</p>

<p align="center">
  <a href="docs/demo.mp4">
    <img src="docs/demo.jpg" alt="CodeFang: 20-second demo video, click to open it" width="760">
  </a>
  <br>
  <sub>▶ 20-second demo: <a href="docs/demo.mp4"><code>docs/demo.mp4</code></a> · try it in the browser: <a href="https://codefang-playground.onrender.com">codefang-playground.onrender.com</a></sub>
</p>

---

## What it is

CodeFang is a coding agent that reads your codebase, plans work, and edits files —
but **nothing it does touches your disk until you say so.**

The model works in a loop: it calls a tool, reads the result, and goes on until it is
done. Every change it makes is written to an in-memory overlay and logged as a pending
action. When the run finishes, you apply everything, review the changes one by one with
a colour-coded diff for each file, or cancel. What you don't approve is thrown away.

```
  model calls edit_file ────▶ overlay (RAM) ──▶ you review the diff ──▶ disk
                                    │
                                    └── reject ──▶ discarded, nothing written
```

During a run the overlay comes first: a file the agent just staged reads back as the
staged version, and one it staged for deletion reads back as gone. So the agent can
build on its own work before any of it exists on disk.
That guarantee is [covered by tests](#tests), not just asserted here.

---

## Modes

CodeFang opens with a menu: **CLI** to work in the terminal, or **Telegram** to drive it
from chat. CLI then asks for Agent, Plan or Ask, and asks again after each run.

### ▼ Agent
Give it a task. It explores, stages edits, and asks for your approval.
Up to 40 tool steps.

### ▼ Plan
Give it a goal. It researches the codebase (read-only, plus the web if you have a
Firecrawl key) and returns a structured 1–15 step plan with complexity tags.
Tick the steps you want, and it runs only those. One approval at the end covers
everything the run staged.

Each step starts a fresh agent. It gets the goal, the research summary, the step's hints
and the list of files that earlier steps changed.

### ▼ Ask
Questions about the codebase, read-only. The model gets no tool that changes a file or
runs a command. You can save the answer as a Markdown file, through the same approval.

### ▼ Telegram
The same three flows, driven from chat with `/ask`, `/agent`, and `/plan`, each followed
by your question, task or goal. `/start` shows the list. Plans get tappable inline
checkboxes; staged changes get **Show Diff**, **Review one by one**, and
**Accept / Reject All** buttons. Locked to a single owner chat ID.

The agent works on the folder where you started CodeFang, and the bot runs until you
press Ctrl+C there. Open your bot in Telegram and press Start before the first run:
CodeFang begins with a welcome message, and a bot can't write to you first.

---

## Approval

When a run has staged something, you get this menu:

| Choice | What happens |
| --- | --- |
| Approve and apply all | Everything staged is applied, queued commands included |
| Review one by one | **Accept**, **Show diff** or **Reject** for each file, folder and command |
| Cancel | Nothing is applied and the staging area is cleared |

All edits to one file count as one change, with one diff from the file on disk to the
last edit. On apply, folders are created first, then files are written or deleted, then
commands run in the project folder.

---

## Quick start

You need [Bun](https://bun.sh) (tested with 1.4) and an [OpenRouter](https://openrouter.ai) key.

```bash
git clone https://github.com/MohitSAGAR11/CodeFang.git
cd CodeFang
bun install
cp .env.example .env     # then fill it in (see below)
bun start                # or: bun run index.ts wakeup
```

The agent works on the folder you start it in, so `bun start` opens CodeFang on its own
code. To use it on another project, link it once and start it from that project's folder:

```bash
bun link                 # once, in the CodeFang folder
cd ../your-project
codefang                 # banner + mode picker
codefang wakeup          # same thing, explicitly
codefang --help          # also: codefang --version
```

---

## Configuration

CodeFang reads these from `.env` in the folder you start it in, or from your shell. When
you run `codefang` in another project, the `.env` in the CodeFang folder is not read.

| Variable | Required | Purpose |
| --- | :---: | --- |
| `OPENROUTER_API_KEY` | ✅ | Your [OpenRouter](https://openrouter.ai) key. All models go through OpenRouter; there is no other provider. |
| `OPENROUTER_DEFAULT_MODEL` | ✅ | Model slug exactly as OpenRouter lists it, e.g. `openrouter/auto`. Every mode uses it, so pick a model that can call tools. |
| `TELEGRAM_BOT_TOKEN` | Telegram | Bot token from [@BotFather](https://t.me/BotFather). |
| `TELEGRAM_OWNER_ID` | Telegram | Your own chat ID, not a group's. Messages from any other chat are ignored. |
| `FIRECRAWL_API_KEY` | — | Optional. Unlocks the web research tools. |
| `SKILLS_DIRS` | — | Optional. Extra `SKILL.md` roots, `;`-separated. `~/.claude/skills` and `~/.cursor/skills-cursor` are always included. |

---

## Tools

| Tool | Does | Effect |
| --- | --- | --- |
| `read_file` | Read one text file, or a line range of it — the staged version if one exists. Long files return the first 1000 lines (less if the lines are long) | reads |
| `list_files` | List a directory on disk, optionally recursive | reads |
| `search_files` | Glob match, staged files included; with a content query, the matching lines with line numbers (at most 100, and 10 per file) | reads |
| `analyze_codebase` | File and directory counts on disk | reads |
| `list_skills` / `read_skill` | Discover and read `SKILL.md` files | reads |
| `create_file` | New file | **staged** |
| `edit_file` | Replace exact text in a file: one match, or every match if asked | **staged** |
| `modify_file` | Full-file replacement; refused for files too long to read in one go | **staged** |
| `delete_file` | Remove a file | **staged** |
| `create_folder` | `mkdir -p` on apply | **staged** |
| `execute_shell` | Queue a command | **staged** |
| `web_search` | Firecrawl search | network |
| `web_crawl` | Scrape a URL to Markdown with Firecrawl | network |
| `fetch_url` | Plain HTTP GET | network |

Which modes get what, and the most tool steps one run may take:

| | read | write | shell | web | steps |
| --- | :---: | :---: | :---: | :---: | :---: |
| Agent | ✅ | ✅ | ✅ | — | 40 |
| Plan (research) | ✅ | — | — | 🔑 | 20 |
| Plan (execution) | ✅ | ✅ | ✅ | 🔑 | 30 per plan step |
| Ask | ✅ | — | — | ✅ | 20 |
| Telegram `/ask` | ✅ | — | — | 🔑 | 20 |

🔑 = requires `FIRECRAWL_API_KEY`.

Telegram `/agent` and `/plan` match Agent and Plan. Telegram `/ask` has no skill tools.
Ask in the terminal always has the web tools: `fetch_url` needs no key, but the two
Firecrawl tools may fail without one.

---

## Edit size

`edit_file` sends only the text that changes; `modify_file` sends the whole file.
`bun scripts/edit-bench.ts <repo> [rev]` replays a repo's commits both ways, checks that the edits rebuild each
committed file exactly, and compares the output size (tokens estimated as characters / 4, no model calls).

| History replayed | Edits (one per file per commit) | Median less output per edit | Total |
| --- | :---: | :---: | :---: |
| PRism at `de0f4a2`, generated bundle excluded | 194 | 2.9x | 3.7x |
| This repo at `86637fa` | 37 | 1.0x | 1.6x |

On this repo's short early history, half the edits (19 of 37) were no cheaper than a rewrite.
This measures the text of the edits only, not a model's behaviour or the tokens of a whole task.

---

## Safety rails

- **Workspace jail.** Every path resolves against the folder you started in. A `..`, an absolute path or a link that leads outside is refused.
- **Exclusions.** The file tools can't read, list, search or change anything named `node_modules`, `.git`, `dist`, `build` or `.next`, at any depth, or files whose name starts with `.env` or ends in `.log`. Letter case doesn't matter, and a link to one of them is refused too.
- **Read cap.** Files over 1 MB are refused.
- **One file, one diff.** On a case-insensitive disk, `App.ts` and `app.ts` are staged as the same file.
- **Nothing is written early.** Creates, edits, deletes and folders live in RAM until approved.
- **Shell is queued, not run.** Commands only execute after you approve them.
- **Telegram is single-owner.** Every update from a chat other than `TELEGRAM_OWNER_ID` is dropped.
- **Skill reads are rooted.** `read_skill` refuses anything outside the configured skill directories.

---

## Limits

- **Start it only in folders you trust.** Bun reads `.env` files and `bunfig.toml` from the folder you start in. A project can use them to change CodeFang's settings, or to run its own code before the first menu. Look at these files before you start CodeFang in a project you don't know.
- **An approved command has all your rights.** The rules above don't bind it. If it fails you see its exit code, but never its output. The agent doesn't see the result either, so it can't run your tests and react to them.
- **There is no undo.** Approved changes go straight to disk, so work in a Git repository.
- **Only the names above are hidden.** The list is fixed in the code and `.gitignore` is not used. The agent can read other private files, such as `.npmrc` or `*.pem`. A file inside a folder like `.envs/` isn't listed, but can be read by its exact path. What the agent reads goes to the model provider.
- **Reading and web requests need no approval.** `fetch_url` can reach any address your computer can.
- **Content search skips most languages.** It looks in JavaScript, TypeScript, JSON, Markdown, CSS, HTML, YAML, TOML and `.txt` files, and files without an extension. In Python or Go code, for example, it finds files by name only.
- **Listings show the disk.** `list_files` and `analyze_codebase` leave out staged changes.
- **Every run starts fresh.** CodeFang doesn't remember the question or task before.
- **Telegram cuts long texts.** A message holds 4000 characters, and the diff of all files shows 1500 per file. If a run fails, the error is printed in the terminal, not in the chat. The review of a newer run replaces one that is still waiting.
- **Not yet tried with a live model:** `edit_file`, line ranges in `read_file`, and matching lines in `search_files`. They are covered by tests.

---

## Tests

```bash
bun test
```

231 tests. After `bun install` there is nothing else to set up: Bun's runner is built in,
and no test needs a key, a model or the network. They concentrate on the
places where a bug would be expensive rather than chasing coverage percentages:

| Suite | Covers |
| --- | --- |
| `modes/agent/tool-executor.test.ts` | workspace jail, exclusion policy, staging, apply, shell approval |
| `modes/agent/links.test.ts` | symbolic links: never out of the workspace, never to an excluded path |
| `modes/agent/edit-file.test.ts` | `edit_file`: staging and stacking, CRLF files, the errors the model sees |
| `modes/agent/read-search.test.ts` | line ranges, the long-file first page, matching lines in search |
| `modes/plan/step-prompt.test.ts` | what one plan step passes on to the next |
| `modes/agent/path-case.test.ts` | two spellings of one path share one staged file and one diff |
| `modes/agent/review-groups.test.ts` | how pending actions collapse into reviewable diffs |
| `modes/agent/action-tracker.test.ts` | the action log and approval bookkeeping |
| `tui/agent-stream.test.ts` | spinner handoff and tool-call rendering |
| `web-demo/server/memory-fs.test.ts` | the virtual repo's path jail (`..`, absolute, drive letters, NUL) and size caps |
| `web-demo/server/playground-overlay.test.ts` | overlay over the virtual repo: nothing lands before review, no disk writes, no shell or skill tools |
| `web-demo/server/api.test.ts` | full SSE runs through the real agent loop (scripted model), review/apply, patch, rate limits, BYOK, model cap |
| `web-demo/server/github.test.ts` | repo URL parsing (SSRF), tar parsing, traversal entries, gzip bombs, size caps |
| `web-demo/server/rate-limit.test.ts` | sliding-window limiter and the daily budget |

The security-critical ones assert what the **Safety rails** above claim:
a path that escapes the workspace never resolves, an excluded path is never read,
and a shell command that was not approved never runs.

Three tests need a case-insensitive disk, so they are skipped on most Linux systems.

---

## Web playground

A public, browser version of the same agent, live at
[codefang-playground.onrender.com](https://codefang-playground.onrender.com). It runs on a free
plan, so the first load can be slow.

Pick a bundled sample repo (TypeScript, Python, Go) or a small public GitHub repo, run **Ask**,
**Plan** or **Agent**, watch the run stream live, then approve or reject each file and download a
`.patch` that works with `git apply`. You can stop a run and reset the repo. With your own
OpenRouter key you get more models and higher limits.

The overlay idea is what makes this safe to host. Each session gets a **virtual repo held
entirely in memory**; the agent's real tool loop runs against it through the same
`ToolExecutor`, with a `MemoryFS` behind it instead of the disk. Approving a file writes it
to that virtual repo, never to the server.

| Guarantee | How |
| --- | --- |
| No host filesystem | Tools run on `MemoryFS` (`web-demo/server/memory-fs.ts`); skills (which read the host disk) are off |
| No shell | `execute_shell` is never exposed; the executor also refuses to run an approved command on anything but a real disk workspace |
| No SSRF | GitHub import only ever builds a `codeload.github.com` URL from a validated `owner/repo`; `fetch_url` is never exposed; Firecrawl off by default |
| Bounded cost | Per-IP run limits, a daily budget for the shared key, a cap on runs at the same time, step caps per mode, `maxOutputTokens`, a run timeout, and a server-side model allowlist |
| Bounded memory | Session TTL + caps, repo caps (300 files / 2 MB), per-write and overlay caps, tarball and unpacked-size caps |
| Keys | Visitors may send their own OpenRouter key per request (`x-openrouter-key`); it's never stored or logged, and errors are scrubbed |

Sessions, rate limits and the daily budget live in memory too, so a restart clears them.

### Run it locally

```bash
bun install
bun run web          # dev server with HMR on http://localhost:5175 (uses .env)
bun run web:mock     # same UI, scripted model, no OpenRouter requests
bun run web:build && bun run web:start   # production build on $PORT (default 8788)
```

### Deploy (Docker / Railway / Render)

```bash
docker build -t codefang-web .
docker run --rm -p 8788:8788 --env-file .env codefang-web
```

`.env` is excluded from the image by `.dockerignore`; pass secrets as runtime env vars.
`railway.json` builds the Dockerfile and health-checks `/healthz`. Railway sets `PORT`.
`render.yaml` is a Render Blueprint for the same Dockerfile and health check, on the free
plan. Render asks for the key and the model in its dashboard.

| Variable | Required | Purpose |
| --- | :---: | --- |
| `OPENROUTER_API_KEY` | ✅* | Shared key for visitors without their own. *Without it, visitors must bring a key. |
| `OPENROUTER_DEFAULT_MODEL` | — | Model the shared key runs, always allowed (default `openrouter/free`). |
| `PORT` | — | Listen port (default `8788`). |
| `TRUST_PROXY_HOPS` | — | Proxies in front of the server, so rate limits use the real client IP. Default `1` on Railway, `0` elsewhere; `render.yaml` sets `1`. |
| `DEMO_SERVER_MODELS` | — | Extra comma-separated models allowed on the shared key. |
| `DEMO_BYOK_MODELS` | — | Comma-separated models allowed with a visitor's own key (default list in `web-demo/server/config.ts`). |
| `DEMO_RUNS_PER_WINDOW` / `DEMO_RUNS_PER_WINDOW_BYOK` | — | Runs per IP per window (defaults 6 / 40). |
| `DEMO_SESSIONS_PER_WINDOW` / `DEMO_IMPORTS_PER_WINDOW` | — | New playgrounds and GitHub imports per IP per window (defaults 20 / 5). |
| `DEMO_RATE_WINDOW_MS` | — | Rate-limit window (default 15 min). |
| `DEMO_DAILY_RUN_BUDGET` | — | Total shared-key runs per UTC day (default 150). |
| `DEMO_MAX_CONCURRENT_RUNS` | — | Runs at the same time, all visitors together (default 12). |
| `DEMO_MAX_STEPS_AGENT` / `_ASK` / `_PLAN` / `_PLAN_EXEC` | — | Tool-step caps on the shared key (defaults 14 / 8 / 8 / 8). |
| `DEMO_MAX_PLAN_STEPS` | — | Plan steps one run may execute on the shared key (default 4). |
| `DEMO_MAX_OUTPUT_TOKENS` / `DEMO_RUN_TIMEOUT_MS` | — | Output tokens per model call and time per run on the shared key (defaults 4096 / 3 min). |
| `DEMO_SESSION_TTL_MS` / `DEMO_MAX_SESSIONS` | — | Idle session lifetime (30 min) and global cap (200). |
| `DEMO_GITHUB_IMPORT` | — | `0` disables GitHub import. |
| `DEMO_WEB_TOOLS` + `FIRECRAWL_API_KEY` | — | `1` enables Firecrawl search/crawl in Ask/Plan. Off by default. |

---

## Project layout

```
index.ts                  CLI entry (commander)
ai/                       OpenRouter model factory
tui/
  wakeup.ts               first menu: CLI, Telegram or exit
  theme.ts                colours, glyphs, layout helpers — the whole look
  banner.ts               wordmark + context box
  spinner.ts              braille spinner with swappable status labels
  agent-stream.ts         drives the spinner from a live agent stream
  terminal-md.ts          markdown → ANSI
  *.test.ts               stream rendering tests
modes/
  cli.ts                  sub-mode picker
  agent/
    orchestrator.ts       run the agent, then approve
    agent-tools.ts        the tool descriptions the model sees
    tool-executor.ts      the staging overlay + file, shell and skill tools
    workspace-fs.ts       disk access and the path jail
    read-window.ts        line ranges for read_file
    search-lines.ts       matching lines for search_files
    text-edit.ts          find and replace for edit_file
    action-tracker.ts     append-only log of everything the agent did
    review-groups.ts      collapse pending actions into reviewable diffs
    approval.ts           the terminal approval flow
    diff-view.ts          unified patches
    types.ts              action types, default read cap and exclusions
    *.test.ts             jail, links, staging, edits, search, grouping and approval tests
  plan/                   planner, step selection, step prompts, web tools
  ask/                    read-only Q&A
  telegram/               bot, handlers, plan and approval sessions
scripts/
  edit-bench.ts           the edit size benchmark
web-demo/
  server/                 Bun.serve API: sessions, SSE runs, review, limits, GitHub import
  app/                    React frontend (landing + playground), bundled by Bun
  samples/                the bundled sample repos
  scripts/                frontend build, dev server with a scripted model
```

---

## Scripts

```bash
bun start          # launch the CLI
bun test           # run the test suite
bun run typecheck  # tsc --noEmit
bun run web        # web playground (dev)
bun run web:mock   # web playground with a scripted model
bun run web:build  # build the playground frontend
bun run web:start  # serve the built playground
```
