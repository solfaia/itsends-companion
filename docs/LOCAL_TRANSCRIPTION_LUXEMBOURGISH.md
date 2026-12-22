# Local transcription and the itsends Luxembourgish model

## Why

The owner's goals:
- Transcription should be possible on the user's own computer: unlimited, with the audio never leaving it.
- Luxembourgish should be transcribed well.

Stock Whisper can't do Luxembourgish. On 40 FLEURS `lb_lu` dev sentences, stock `small` got **93.9%** of words wrong. It can't even *detect* the language: on a real interview it heard French, English or German.

The University of Luxembourg's LuxASR team published free Luxembourgish fine-tunes on 2 Dec 2026 (`unilux/whisper-{tiny,base,small,medium}-v2-luxembourgish`, OpenMDW-1.1, no account needed).

We ship the best one, medium v2, converted once to 8-bit:

| | Wrong words (FLEURS lb dev, 40 sentences) | Speed on an M2 Max under heavy load |
|---|---|---|
| itsends Luxembourgish (medium v2, int8) | **21.5%** | 1.4× real time |
| stock Whisper small | 93.9% | 0.9× real time |

On a real interview (first 10 minutes, each person's own mic track), measured against LuxASR's own service:
- 80% of words are the same;
- word starts differ by **90 ms** at the median, 160 ms at p75 and 330 ms at p90.

LuxASR's own timings are not ground truth either, so this measures agreement, not accuracy. There is no hand-labelled word-timing reference yet.

Benchmark details: `output/lux-model/BENCHMARK.md` (local, not committed).

## How it works

### `speech-models.json`

The manifest lists each model file with its byte size and SHA-256, plus the source:
- repository and pinned revision `9c0ebf53…`;
- the source SHA-256;
- the license and the credit.

`model.bin` (774.7 MB) is split into four parts under 190 MiB, so each fits one R2 upload. The other files are:
- `config.json` (it keeps the alignment heads, so word timestamps work);
- the tokenizer and vocabulary;
- `LICENSE` (OpenMDW-1.1);
- `LICENSE-APACHE-2.0` (for the openai/whisper-medium base);
- `NOTICE` (credit, the change made, no endorsement);
- `SOURCE-MODEL-CARD.md`.

### Agents

`check_companion_setup` returns `localTranscription`:
- what's installed;
- `stillToDownload` with sizes;
- whether setup is running;
- the last log lines.

The agent tells the person the size first. `installTranscription:true` then starts the background download.

## Automatic model updates

Added 2026-12-11. The owner asked for voice models that stay current by themselves: "always automatically updated unless this is a security risk".

When an installed companion starts (as the MCP server), it waits 20 s, then calls `autoUpdateModels()`. It starts a download only when all of these hold:
- local transcription is already set up, so the person opted in;
- this companion version lists a model that isn't installed;
- no other download is running;
- there's at least 1.5× the model's size free on disk.

It then runs `setup-local-transcription --luxembourgish-only --auto` detached, at **at most 2 MB/s** (16 Mbit/s, about 7 minutes for 780 MB), so a call on the same connection keeps its bandwidth. Interruptions resume. When the newer model is verified, older `itsends-*` model folders the companion no longer lists are removed. The general Whisper cache is never touched. `ITSENDS_AUTO_MODELS=off` turns this off.

**Why it's no extra security risk:** a new model only arrives inside a new companion version. The self-update checks that package against the SHA-256 in `companion-release.json` on itsends.app. The package's `speech-models.json` pins each model file's size and SHA-256. So the chain is:
1. itsends.app release manifest;
2. companion package;
3. model manifest;
4. model files.

A model file can only be what that companion version expects. The files are weights, not code. Anyone who could change the release manifest could already ship a different companion, so automatic models add no new door.

## What a new user downloads

| Part | Download | On disk | When |
|---|---|---|---|
| Companion package | 1.2 MB | 3.5 MB | install |
| Transcription tools (faster-whisper, PyAV, onnxruntime for the silence filter) | ~110 MB | ~235 MB | background after setup |
| Whisper small (99 languages) | ~484 MB | ~464 MB | background after setup |
| itsends Luxembourgish | 780 MB | 780 MB | background after setup |
| FFmpeg full (Homebrew, with its dependencies) | — | ~1.1 GB | only for clips and rendering, only if missing; transcription doesn't need it |

That's ≈1.37 GB for transcription in total. Node.js and Python 3.9+ are prerequisites and not counted.

## Safety

- The files are weights and data (CTranslate2 `model.bin`, JSON), never code. The converter's input was safetensors, loaded without remote code.
- The sizes and hashes are pinned in the companion's own manifest, so a changed file on the server is rejected.
- Audio never leaves the computer. Only the finished text is imported, when the person or their agent imports it.

## License

OpenMDW-1.1 lets anyone use, modify and redistribute the model "without restriction", commercially too. Redistribution must include the license and the origin notices. We ship `LICENSE`, `NOTICE` and the model card, plus Apache-2.0 for the Whisper base weights.

The rights end only if the licensee sues someone claiming the model infringes a patent or copyright.
