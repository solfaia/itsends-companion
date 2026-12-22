# Optional local transcription

Content Machine is a hosted web app. Its optional local companion is the Node.js CLI/MCP connector (`@solfaia/content-machine-connector`), distributed as a downloadable npm `.tgz` package; the repository also contains the separate local rendering worker. There is no automatic Python/Whisper installation when someone opens an interview link. Guests can join from a phone without installing this companion.

Start with the [desktop companion dependency check and installation guide](LOCAL_COMPANION.md), including FFmpeg/ffprobe and caption support. The connector includes the commands below. Python/model files are a separate optional download. From the source checkout, replace `content-machine` with `node connector/index.cjs`. A packaged install uses the same commands:

```bash
npm install -g /path/to/solfaia-content-machine-connector-0.28.0.tgz
itsends setup --profile codex
itsends doctor-local
itsends setup-local --install-missing --with-transcription --model base
itsends transcribe-local --file /path/to/microphone.webm --output /path/to/anna.transcript.json --speaker Anna --language en
itsends transcribe-local --file /path/to/guest_audio.webm --output /path/to/guest.transcript.json --speaker GUEST --language auto
```

Install Python 3.9+ first; use `--python /absolute/path/to/python3` if necessary. Setup creates an isolated environment at `~/.solfaia-content-machine/local-transcription/venv`, installs pinned `faster-whisper==1.2.1`, and downloads the selected model from Hugging Face. No audio is sent during setup. Later transcription requires that model to be cached and keeps audio/results on the computer. It will not silently download a different model or call a paid provider. To choose another model, run setup again with that model. Setup may need internet access and disk space for Python packages and models. It is not included in the connector’s small npm archive.

For a smaller laptop, start with `tiny` or `base` (multilingual), or `tiny.en`/`base.en` for English only. `small` can improve accuracy when CPU and memory allow it. `medium`/`large-v3` require more resources and can be slow on CPU. Practical starting points: 8 GB laptop → base; 16 GB+ desktop → trial small/medium while watching load. These are recommendations, not guarantees of live speed. Keep transcription after the call on weaker computers. CPU int8 inference avoids needing a CUDA GPU; the bundled command reserves CPU headroom and does not use batching.

The faster-whisper project's benchmark used about **1.48 GB RAM** for small/int8 on a desktop i7-12700K with eight threads; this is engine memory, not a whole-system requirement or a promise for a phone. See the [official requirements and benchmarks](https://github.com/SYSTRAN/faster-whisper). PyAV includes audio decoding libraries, so saved-track transcription alone can use `setup-local-transcription --model base` without external FFmpeg. The full clip workflow uses `setup-local` to check FFmpeg/libass, ffprobe, fonts and ZIP tools; `--with-renderer` also installs NumPy/Pillow.

The desktop package is not an iOS/Android installation. Phones/tablets can use browser captions only when that browser supports on-device recognition. The current local Whisper command transcribes **saved tracks**, not live streams. Browser live captions and word-timed JSON for clip captions are separate features. Whisper can omit fillers and misrecognize accents/names: review words before publication, and never use it to cut supposed filler words automatically.

Optional meeting search needs explicit import after local transcription:

```bash
itsends import-meeting-transcript --profile codex --session studio_ID --host-json /path/host.transcript.json --guest-json /path/guest.transcript.json --title 'Product feedback' --date 2026-10-09
```

Agents then use `list_meeting_transcripts`, `search_meeting_transcripts`, and `get_meeting_transcript` with current access to registered recordings. This opt-in step does not automatically publish a transcript or expose the room encryption key.

Saved-take automation can generate these word-timed files automatically with the running optional companion. See [clip automation](CLIP_AUTOMATION.md). The separate meeting-library import remains explicit; preparing clips does not automatically grant an agent access to the full meeting transcript.

The installer pins faster-whisper 1.2.1 with PyAV 18.1.0: PyAV 19 removed the decoder argument still used by the released speech package ([upstream issue](https://github.com/SYSTRAN/faster-whisper/issues/1589)). doctor-local tests actual tiny-WAV decoding as well as package presence.

## Character motion / Movie set source update — 2026-11-05T02:20:21+00:00

The companion gains a free local character-motion kit and shared clip/film captions; Movie set organizes the existing private Library by project, and Assets separates source files from finished work. Optional structured cast/set/voice/camera metadata, q/tag search and explicit stylised-self classification preserve existing scopes, revisions and immutable real-person rights boundaries. Formats can reference the bundled runtime without linking a private project kit across projects. Rendering is local; the server never executes kits. The default-format SQL remains prepared/unapplied. See [current contracts, setup, privacy and acceptance](CHARACTER_MOTION_VIDEOS.md) and [Movie set data/UI flow](MOVIE_SET.md).

## Update 2026-12-11: background setup and Luxembourgish

`itsends setup` now starts this setup by itself in the background. The default model is `small`, and the itsends Luxembourgish model is included. Luxembourgish takes use that model. See [LOCAL_TRANSCRIPTION_LUXEMBOURGISH.md](LOCAL_TRANSCRIPTION_LUXEMBOURGISH.md).

## On an AI provider's cloud computer (21 Dec 2026)

`itsends cloud-setup` installs the same speech tools and models on the customer's own cloud computer; `cloud-check` tests English and Luxembourgish there. Every finished sentence is saved beside the output (`<output>.progress`), so a transcription that is cut off carries on after the last one, in the same language and only for the same recording. The transcript itself is written in one step. Clip jobs show the minutes done. See [CUSTOMER_CLOUD.md](CUSTOMER_CLOUD.md).
