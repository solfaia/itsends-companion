# Companion self-update (`update_companion`)

## What it does

At the start of each MCP session the agent calls `update_companion {checkOnly: true}`. When a newer companion is
published, it calls `update_companion {}`; the tool installs it next to the running copy and the agent asks the person to
restart or reconnect the itsends MCP server. The new version runs from that restart.

The code is in `self-update.cjs`.

## How it works

Since companion 0.86.0 updates come only from npm. A published npm version can't be changed afterwards, and its code is
public, so what your computer installs is what everyone can read.

1. **Newest version.** It reads `https://registry.npmjs.org/itsends/latest`. The address is fixed in the code; nothing
   comes from the account, the profile or the itsends API.
2. **Checks before downloading.** The package name must be `itsends`, the version plain `x.y.z` and newer than the running
   one (no downgrades) and not withdrawn (npm's *deprecated*), the archive at its one address on the same registry, and
   npm's SHA-512 present. Redirects are refused.
3. **Download.** At most 10 MB; the archive is about 1 MB of code. Its SHA-512 must match npm's, otherwise nothing is
   unpacked.
4. **Archive listing.** `tar -tzf` and `tar -tvzf` first: every entry must be under `package/`, with no `..`, no absolute
   path, no symlinks or special files.
5. **Install.** Unpacks into a temporary folder in `<home>`, checks the unpacked `package.json` names the same package
   and version and that `index.cjs` exists, then moves it to `<home>/versions/<version>/`. `<home>` is
   `~/.local/share/itsends-companion` (`ITSENDS_COMPANION_HOME` overrides it).
6. **Switch.** `<home>/current` becomes a symlink to the new version, swapped in one rename. A `current` that was a real
   folder (a hand-made install) is kept as `previous-<version>`. The newest
   three versions are kept; older ones in `versions/` are removed.
7. **Restart.** The running process keeps its loaded code. The tool says `restartNeeded: true` and how to restart
   (Claude Code: `/mcp` → itsends → Reconnect; desktop apps: quit and reopen). If the MCP host launches the companion
   from another folder (an `npm install -g` or a repository checkout), the tool says to point the host once at
   `<home>/current/index.cjs` (`node …/index.cjs setup-recipes` prints the exact command); from then on updates only
   need a restart.

It runs no install scripts and needs no npm: the companion has no dependencies. It never reads or changes profiles,
keys, `~/.itsends`, or anything outside `<home>`. Inside a Kitchen recipe (recipe mode) the tool is blocked like every
tool the recipe doesn't use.

## How safe it is

- An update can only come from the `itsends` package on npm. A hacked itsends.app can't send one.
- Every release needs the owner's approval on npm with a passkey, so a stolen password alone can't publish one.
- The version before stays on your computer. Going back is one rename: point `current` at the previous folder.
- A bad release can be withdrawn on npm; companions then stop installing it.
- Your assistant runs the update when a session starts, and the new version starts only after you restart the app.

## Host check (round 19, companion 0.68.0)

On 8 Dec the Claude desktop app still launched the old global connector (0.53, the legacy
`~/.solfaia-content-machine` folder, a revoked key) while Claude Code launched the current companion, so the desktop app's
recording tools all answered `connector_unauthorized`. Self-update can only move apps that launch `<home>/current`.

`host-check.cjs` checks which companion each app launches:
- **Where:** Claude Desktop (`~/Library/Application Support/Claude/claude_desktop_config.json`) and Claude Code
  (`~/.claude.json`, global and per project) are checked and repaired; Codex (`~/.codex/config.toml`) is only reported.
- **Ours:** an entry whose args hold `mcp` and an `index.cjs` from the companion (`itsends`, or `@solfaia/itsends-companion` when it
  came from itsends.app) or the old `@solfaia/content-machine-connector` (or a missing path that clearly was one). Other servers are never touched.
- **Stale:** it doesn't launch `<home>/current/index.cjs`.
- **Safe repair only:** `<home>/current` is a real companion, the entry's profile already has a saved
  sign-in in `~/.itsends`, the file is valid JSON and wasn't changed by its app while we read it. Only `command` and the
  script path change (profile and env stay); a backup `<file>.itsends-backup-<time>` is kept; the write is atomic and 0600.
  Keys are never read. Otherwise the finding names the one command that fixes it.
- **When:** once a day when an installed companion (under `<home>`) starts its MCP server (stamp `<home>/host-check.json`;
  `ITSENDS_HOST_CHECK=off` turns it off), on demand with the MCP tool `check_companion_setup {fix}` or
  `itsends host-check [--fix]`. A repaired app needs a restart; the result says which.
- A refused key (HTTP 401) now returns `next` with what to do, instead of a bare code.
- `install-claude-desktop` now writes `<home>/current/index.cjs` when it runs from the companion home, so the entry keeps
  following self-update.

The check repairs a Claude Desktop entry (a backup is kept next to the file); a Codex entry is only reported.

### What is running (companion 0.86.0)

A repaired settings file is not a restarted app.
The desktop app keeps the MCP servers it started until it quits, and it lends them to every Claude Code session it runs,
under the same name as the session's own server from `~/.claude.json`. From 7 to 16 Dec it still ran the old global
0.53 connector (legacy folder, revoked key) that it had started before the 8 Dec repair. So in Claude Code the tools the
old connector also knows (formats, projects, status, meetings, recordings) answered `connector_unauthorized`, while
tools only the current companion has (the Kitchen, `check_companion_setup`, `update_companion`) worked. The check still
said "All apps launch the current companion". Quitting and reopening the desktop app on 16 Dec fixed it.

The check now also reads the process list (`ps -U <uid> -ww -o pid=,ppid=,lstart=,command=`, this user's processes; nothing on
Windows):
- **Ours:** a `node` process running `<index.cjs> mcp` whose script is an itsends connector (same rule as the settings).
  Wrappers that start node (the desktop app's `disclaimer`) are skipped.
- **Stale while running:** the old connector or a fixed version copy; or `<home>/current/index.cjs` started before
  `current` last changed (it still runs the version from before the update).
- **Which app:** the first parent that is Claude Desktop (`Claude.app/Contents/MacOS/Claude`), Claude Code (`claude`)
  or Codex (`codex`). The finding says how to restart that app, and the app goes into `restart`.
- It never stops a process and reports only the script path, version, pids and start time, never a command line.

## Cloud computers (companion 0.85.0, 21 Dec 2026)

`itsends cloud-setup` first asks npm for a newer companion and continues with it, using the same checks. Prepared computers are often restored from a saved copy, so this keeps them current. See [CUSTOMER_CLOUD.md](CUSTOMER_CLOUD.md).
