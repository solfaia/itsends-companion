# itsends companion

**The open-source connector for [itsends](https://itsends.app).** It lets Claude, Codex and other AI assistants work with
your itsends account from your own computer: cut and caption videos, prepare posts, plan the calendar and publish to the
social accounts you connected.

You need an itsends account and [Node.js](https://nodejs.org) 18 or newer.

## Set it up

1. In itsends, open **Connections → AI agents** and create a key.
2. Run one of these and paste the key when asked:

```bash
npx -y itsends setup --for claude
```

```bash
npx -y itsends setup --for codex
```

3. Quit and reopen the app, then ask: *"What can you do with itsends?"*

`--for claude` connects Claude Desktop and Claude Code. Any other app that can start a local MCP server works too:
`npx -y itsends setup-recipes` prints the settings.

## What it does on your computer

- **It has no dependencies and no install scripts.** Installing it runs nothing and brings in no other package.
- **It installs itself in one folder**, `~/.local/share/itsends-companion`, and keeps your key and settings in `~/.itsends`,
  readable only by you. The key goes only to the itsends API.
- **The speech tools don't report back.** Microsoft's onnxruntime and Hugging Face's library send usage data by default. The
  companion switches that off before they start.
- **It never sees your social media passwords or tokens.** Those stay encrypted on the itsends server.
- **Video work happens on your computer.** Transcription, captions and rendering run locally with FFmpeg and Whisper. The
  companion downloads speech models in the background after setup; add `--no-local-transcription` to skip that.
- **Your own tools are optional.** If you put a file `private-tools.cjs` in `~/.itsends`, its tools appear next to the
  built-in ones. The companion never creates or downloads that file.
- **Your files are easy to find.** Recordings, clips and films go to the folder `itsends` in your home folder, sorted by kind and
  date. It is added to Finder's Favorites or Windows' Quick access once. A folder with that name that is already yours is left alone.
- **What you allow is what it can do.** Each key has its own permissions, and you can remove it in itsends at any time.
- **It checks which apps start an outdated copy** once a day and repairs that entry when it is safe. It keeps a backup of
  the settings file first. Set `ITSENDS_HOST_CHECK=off` to turn it off.

## Updates

Your assistant checks for a newer version when a session starts, installs it and asks you to restart the app. Updates come
only from [npm](https://www.npmjs.com/package/itsends), are checked against npm's SHA-512 and run no scripts. The version
before stays on your computer. Details: [how updates work](docs/COMPANION_SELF_UPDATE.md).

## Check the code yourself

What npm installs is what you see here: plain files that you or your AI can read. To compare the published package with
this repository:

```bash
npm pack itsends
```

The two files in `vendor/` are built from other open-source projects (twitter-text, pdf-lib and fontkit); their licenses
are next to them.

## Useful commands

| Command | What it does |
|---|---|
| `npx -y itsends doctor` | Checks your key, the connection and your permissions |
| `npx -y itsends doctor-local` | Checks FFmpeg, captions and transcription on this computer |
| `npx -y itsends setup-local --install-missing` | Installs what is missing for video work |
| `npx -y itsends host-check` | Shows which copy each app starts |
| `npx -y itsends help` | Lists everything |

Add `--profile claude` or `--profile codex` to choose the key. For the full instructions your assistant follows, see
[AGENT_GUIDE.md](AGENT_GUIDE.md). To use itsends on the cloud computer of your AI plan, see
[docs/CUSTOMER_CLOUD.md](docs/CUSTOMER_CLOUD.md).

## Problems and security

Open an [issue](https://github.com/solfaia/itsends-companion/issues) for a problem. Report a security problem privately:
use **Security → Report a vulnerability** in the repository. Never post your key.

## License

[Apache License 2.0](LICENSE): you may use, change and share the code. The itsends name, logo and mascot are not part of
it. See [NOTICE](NOTICE).
