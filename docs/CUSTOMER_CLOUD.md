# itsends on the customer's own AI cloud computer

**Tested so far:** live since 2026-12-21T23:32Z in companion 0.85.0. Built and tested on Linux containers behind a restricted test network, with a local copy of the itsends API.
**Not yet run on a real Claude, Codex or Grok cloud computer**, because that needs an account of the owner. The choice stays hidden in the app until then.

## What it is

Claude Code, Codex and Grok can run work on a Linux computer that belongs to the customer's AI plan. The itsends companion
now sets itself up there. The full production path works without a Mac or PC of one's own: get the video, transcribe
(Luxembourgish included), word-timed captions, portrait and landscape clips, a checked delivery package, the Library, and
planned posts.

| Work | Where it runs | Who pays |
|---|---|---|
| Transcription, captions, rendering | The customer's cloud computer | Their AI plan. itsends pays nothing |
| Finished clips in the Library | itsends (R2) | Counts as hosted storage, as always |
| Calendar, posting, X activity, interview calls | itsends | As always |

There is no paid fallback. When something can't run, the companion says so and stops. Each delivery records where it was made
(`processing.ranOn`: `customer_computer` or `customer_cloud_computer`, with the provider and the companion version), so
customer-made work can always be told apart from possible paid itsends processing later (`CLOUD_MEDIA_ADDON.md`).

A cloud computer has no microphone or camera. Live interviews and recording still happen in the person's own browser; the
cloud computer works with saved files.

## Setup for customers

One command prepares every provider, and one message from the website carries it:

```bash
npx -y --package=https://itsends.app/downloads/companion.tgz itsends cloud-setup --for claude
```

**Connections → AI agents → new agent → "where will it work?"** shows three steps and one message to paste for Claude, Codex
and Grok (`frontend/src/agent-clouds.js`). The key is never part of the message. Until a provider passes a real run
(`ready: true` in that file) the choice is hidden; adding `?cloud-setup` to the address shows it for testing.

### Claude Code

1. Open [claude.ai/code](https://claude.ai/code), add a **new environment**, choose **Set up with Claude** and paste the message.
2. Check the card and accept it: network **Limited** with package managers, plus `itsends.app`, `api.itsends.app`,
   `huggingface.co`, `*.hf.co`; the setup command as **setup script** with `--time-limit 270`.
3. Claude opens a form for the key. It is stored as a **network secret** (type Bearer, website `api.itsends.app`), outside
   the computer. Claude's network adds it to each request, so neither the computer nor the chat ever holds it.
4. Start a new session: "Run itsends cloud-check".

The time limit exists because Claude only keeps a prepared computer when its setup ends within about five minutes. If time
runs out, everything finished so far is kept and `itsends cloud-setup` carries on.

### Codex

1. **Work in → Cloud → Create environment**, then paste the message.
2. Under Secrets add a **network secret** `ITSENDS_KEY` for `api.itsends.app`. Programs only see a stand-in; Codex swaps in
   the real key on the way out.
3. When `cloud-check` passes, choose **Publish**.

Codex allows exact addresses only: `us.aws.cdn.hf.co` has to be listed by itself.

### Grok Bot and Grok Build

Paste the message and add the key as secret `ITSENDS_KEY`. Grok Bot keeps files but may lose installed programs when its
computer is updated; running `cloud-setup` again repairs that in under a minute. How Grok Bot's personal secrets reach a
program is not documented, so this route needs a real test first. Grok Build secrets are ordinary environment variables that
programs on that computer can read (its hidden-value variant is in early access).

## Compatibility

Provider facts come from their official documentation, read on 21 December 2026. "Documented" means nobody has run itsends
there yet. **No row is "tested on the provider".**

| Surface | Computer | Plans | Status |
|---|---|---|---|
| Claude Code cloud session | Ubuntu 24.04 x86_64, about 4 vCPU, 16 GB, 30 GB disk, no GPU documented | Pro, Max, Ultra, Team, Enterprise | Documented as possible; Linux equivalent tested |
| Codex Cloud (current) | Linux, system not documented. Plus: 2 vCPU, 8 GB, 8 GB disk. Pro, Business, Enterprise: 4 vCPU, 16 GB, 32 GB disk | Plus, Pro, Business, Enterprise (off by default), Edu; not Free or Go | Documented as possible; Linux equivalent tested |
| Codex Cloud (Legacy) | Secrets reach the setup only | Being retired | Not supported |
| Grok Bot | One Debian 13 computer per person, sudo without password, size not documented | Premium, Super, Ultra; not Free or Plus | Partial: the secret's path to a program is not documented |
| Grok Build cloud agent, Linux | Ubuntu, version not documented | Premium and higher, Teams, Enterprise; not Free or Plus | Documented as possible |
| Grok Build cloud agent, macOS beta | macOS, 7 days at most | As above | Blocked: `cloud-setup` is for Linux; the normal `itsends setup` is untested there |
| Ordinary Claude, ChatGPT or Grok chat | No lasting computer for the companion | – | Not for the companion. Planning, pictures and publishing work through the online connection (switched on 22 Dec 2026, first real test open) |
| Remote control of the customer's own computer | Their own computer | – | Unchanged; works as before |

Not documented by the providers, so only a real run can tell: whether very large results can be handed over in the chat (not
needed: clips go to the Library), and whether long renders survive an idle computer (a cut-off job carries on, see below).

## How it works

- **`cloud.cjs`**
  - `cloud-setup`: installs the companion in its own home with a small `itsends` command, asks every needed address first,
    checks free disk, then runs two tracks at once: system packages, Python tools and the general speech model; and the
    Luxembourgish model. Healthy parts are reused. State is in `~/.itsends/cloud.json`, the log in `cloud-setup.log`.
  - It also measures how many processors make Luxembourgish fastest (below).
  - `cloud-check`: turns two openly licensed recordings into captioned clips through the normal pipeline. It fails when more
    than 35% of the words differ, a clip has the wrong format, doesn't play, or doesn't match its checksum, or a ZIP is broken.
    The report is `~/.itsends/cloud-check/report.json`.
  - Instructions for the assistant: a skill in `~/.claude/skills` (Claude) or `~/.agents/skills` (Codex, Grok), and a marked
    note in the user's own `CLAUDE.md` or `AGENTS.md`. Existing text stays.
- **Every tool from a shell** (`tools`, `tool`): the providers don't document local MCP servers in every cloud session, so the
  assistant uses commands. Same code, permissions and activity log as MCP.
- **`proxy.cjs`**: uses the provider's `HTTPS_PROXY`. Without that variable nothing changes. The computer's own
  certificate list is trusted next to Node's; checks are never turned off. A blocked address is named and not retried.
- **Sign-in**: `signIn: environment` only exists on a computer prepared with `cloud-setup`. The companion then holds no key.
  Revoke works as always: remove the agent in Connections.
- **`job-lock.cjs`**: one clip job at a time. A lock names its process, that process's start and the machine start,
  so a killed job or a restarted computer never blocks the next run.
- **Carrying on**: the same `clip-video` command continues an unfinished job. Each finished sentence of a transcription is saved
  (`<transcript>.progress`), so it carries on after the last one, only for the same recording, model and language. An upload that was cut
  off is looked up in the Library by package, clip, format and checksum before anything is sent again.
- **Durable results**: with `--sync` the clips are saved to the Library. The cloud computer is never the only copy.

### Addresses

`itsends.app`, `api.itsends.app`, `huggingface.co`, `us.aws.cdn.hf.co`, plus the provider's package manager list (npm, PyPI,
Ubuntu or Debian). Hugging Face picks the last file address by region and may change it. The setup follows the redirect first
and names the exact address to allow. Hosting the general model at itsends would remove both Hugging Face addresses.

## Evidence (21 December 2026)

Fixtures: Google FLEURS, CC-BY 4.0, three sentences per language (`NOTICE`). The machines were containers on the
owner's Mac with **no internet except through `test/fixtures/provider-proxy.mjs`**, which imitates a provider's allowlist and
key handling. That is not a provider environment.

| Machine (container) | Setup | `cloud-check` | English, 28 s of speech | Luxembourgish, 28 s of speech |
|---|---|---|---|---|
| Ubuntu 24.04, ARM, 4 processors, key added by the network (Claude-like) | 47 s | Passed, 63 s (88 s before the processor measurement) | 0% words wrong; transcribing 6 s, two videos 19 s | 5.6% wrong; transcribing 12 s (30 s before), two videos 17 s |
| Ubuntu 24.04, ARM, 2 processors, 8 GB (the size of Codex Plus), key added by the network | Same machine as above | Passed, 88 s | 0% wrong; 6 s and 29 s | 5.6% wrong; 14 s and 27 s |
| Debian 13, ARM, 2 processors, ordinary user with sudo (Grok-Bot-like), key added by the network | Cut off at 15 s on purpose, then 17 s | Passed, 131 s (before the processor measurement) | 0% wrong; 8 s and 29 s | 7.4% wrong; 50 s and 28 s |
| Debian 12, Intel-type (x86_64) **emulated** on the Mac, 4 processors | 79 s | English passed, stopped by hand after that | 0% wrong; speed says nothing under emulation | Model installed and its checksum matched; not transcribed there |

**After the release, against the live services:** on an empty Ubuntu 24.04 container (ARM, 4 processors, ordinary internet, no key) the
one-line command from itsends.app was ready in 51 s with both models, and `cloud-check` passed in both languages (28 s and 32 s) and said
that only the sign-in is missing. An existing 0.83.0 installed 0.85.0 by itself through `update_companion`. This is still a Linux
container, not a provider's computer.

Memory on top of the system: up to 0.8 GB for English and 1.4 GB for Luxembourgish in the check, about 1.3 and 2.9 GB for a
3-minute 1080p video. Disk: 1.5 GB in `~/.itsends` with both models (0.8 GB without Luxembourgish), 2 GB with the system
packages, 0.3 GB of working space for the check. The setup asks for 3.6 GB free, so Codex Plus' 8 GB is enough for short videos;
a video needs about twice its own size on top.

### How long a real video takes

3-minute 1080p recordings (FLEURS sentences joined), 4 clips in both formats, 4 ARM processors on a Mac that was also busy
with other work:

| Language | Transcribing | Rendering 8 videos | Whole job |
|---|---|---|---|
| English (general model) | 44 s, a quarter of the length | 87 s | 136 s |
| Luxembourgish, processors chosen by measurement | 137 s, 0.7 times the length | 76 s | about 215 s |
| Luxembourgish, before that (3 of 4 processors) | 293 s, 1.5 times the length | 76 s | 372 s |

So an hour of Luxembourgish takes about 45 minutes on this machine. That matters because Claude Code stops a background
command after at most two hours and pauses idle computers. Every finished sentence is therefore saved, and the same command
carries on after the last one.

**Why the setup measures the processors.** For the large Luxembourgish model more processors can be much slower. The same 55 s
of speech, always the same text (21.3% of the words wrong, as in `LOCAL_TRANSCRIPTION_LUXEMBOURGISH.md`):

| Processors allowed | 1 used | 2 used | 3 used | 4 used |
|---|---|---|---|---|
| 4 | – | **24 s** | 58 s | 120 s |
| 2 (as on Codex Plus) | 39 s | **31 s** | 103 s | – |

The small model showed much less of this: where two are allowed, 31 s of English took 7.4 s with one, 5.1 s with two and 6.9 s
with three. Other computers keep one processor free; a cloud computer with only two uses both, because nobody records or calls
on it. A provider's machine may behave differently. So `cloud-setup` tries 2, 3 and 4 with the Luxembourgish model and a fixed
amount of work (about 10 s in total), and keeps the fastest in `settings.json` (`luxembourgish`). It measures again when the
number of allowed processors changes. Other computers keep their setting.

Speech: faster-whisper 1.2.1, 8-bit, processor only. General model `Systran/faster-whisper-small`, revision
`536b0662742c02347bc0e980a01041f333bce120`, SHA-256 `3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671`.
Luxembourgish `itsends-lb-medium-v2-int8`, credit LuxASR team, University of Luxembourg.

| Situation | Result |
|---|---|
| Whole path against a local itsends API (real Worker code, D1 and R2, test customer) | `clip-video --sync` saved both formats; a calendar draft was planned and waits for approval |
| Transcription killed halfway, same command again | Killed after 8 saved sentences; the rest took 18 s; all 329 words the same as an uninterrupted run |
| Job killed during the render, same command again | Finished in 19 s with the existing transcript; exactly two files in the Library |
| Saved twice | No duplicates |
| Second job at the same time | Waits and says so |
| Another, new computer fetches the clip with `get-file` | Same SHA-256 as the original |
| Setup again on a healthy computer | 1 s |
| Setup cut off by its time limit | Ends normally; the next run carries on |
| Blocked address | Named within 1 s, before any download |
| Too little disk | Refused after 2 s with the space needed |
| Key removed in itsends | Plain explanation; the key is never asked for in the chat |
| Key on the computer | None found in the home folder or the environment |
| Stand-in value swapped for the key on the way out (Codex, Grok Build) | Automated tests only (`test/cloud-network.test.mjs`) |

Found and fixed by these runs: a killed job that a container keeps listed as "defunct" held its lock forever; blocked-address
messages named working sites; the Hugging Face file address had changed; on a slow or busy computer with Node 22.24 every
request through the provider's network failed with "socket hang up" (`handOver` in `proxy.cjs`); and the live website
answered npm's second request ("has it changed?") with 404 instead of 304, so `npx --package=https://itsends.app/…` failed
everywhere (`frontend/_worker.js`; reproduced and fixed in the real Pages runtime).

## A hosted MCP

Not needed for this, but built since: the online connection gives an ordinary chat, also on a phone, the
planning, Library and publishing tools by signing in. It cannot install the production tools on a provider's computer. A video made
there can go to the Library with its one-use upload link, without an itsends key on that computer.
