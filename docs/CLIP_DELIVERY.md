# Studio clip delivery

The final stage of a local interview/reaction clip render is always a delivery package, not a flat folder of MP4s. Use the same finalizer for any speaker count:

```bash
node scripts/studio-clip-pipeline.mjs /path/finished-delivery-recipe.json '/path/Studio Clips/2026-10-09 Interview Guest'
# The downloadable CLI provides the same final stage:
itsends build-clip-package --recipe /path/finished-delivery-recipe.json --output '/path/delivery-folder'
```

The two-person interview renderer now requires `--recipe` and invokes this stage automatically after successful rendering. Its two-tile layout is specific to two people; the finalizer supports reaction and multi-person recordings whose finished assets have been rendered by the selected workflow. Recording Stop/save preserves source tracks. The optional running desktop companion can automatically prepare draft candidates and both formats after verified Save; see [saved-take automation](CLIP_AUTOMATION.md). Editorial selection and approval remain reviewable.

A version-1 recipe supplies `recordingId`, `mode` (`reaction`/`interview`), `date`, `title`, tenant `timeZone`, `startDate`, `slotsPerDay`, `accounts` keyed by instagram/x/linkedin exact account IDs, `participants`, `clips`, optional `sources` and `work`. Each participant has `id`, chosen join `name`, `role` and optional social `handles`. The chosen name takes precedence over any inferred firstName. Read it from local recording `session.json.participants`; older recordings can use the exact registered interview room. Never substitute a recipe’s example speaker. A known host name is required for reaction deliveries.

Every clip supplies an ASCII lowercase `slug`, `title`, carrying `speakers` IDs, original `start`/`end` seconds, `answerGroup`, `story`, editorial `priority`, `reason`, full original `transcript`, `language`, exact paste-ready `captions` for instagram/x/linkedin, finished `files` with `9x16` and `16x9` absolute paths, and `trial` on/off. An optional `short` provides its own source start/end, full transcript and both rendered files. `sources` entries are `{file, name?}`; `work` is an array of intermediate paths. No source file is re-rendered or edited by packaging.

Output uses the revised per-clip delivery layout (the user's October 10 request supersedes the older format-separated §9 example):

- `ALL CLIPS/NN_slug/`: both MP4 aspect ratios, `CAPTION.txt` with separate Instagram/X/LinkedIn text, `TRANSCRIPT.txt`, and measured `.words.json` when available
- `ALL CLIPS/BY SPEAKER/<CHOSEN NAME UPPERCASE>/NN_slug/`: the same files for every carrying speaker; exchanges appear for each speaker
- `READY TO SEND`: clean stored ZIPs of just the numbered clip folders, plus one ZIP per speaker. No README, internal JSON/receipts, posting plan, source recordings or duplicate speaker copies in the all-clips ZIP
- Host-only root `manifest.json`, `posting-plan.json`, `POSTING PLAN.md` and a short optional human README
- `SOURCE`: original full recording tracks/playable exports, per-speaker word transcript JSON, combined `word-transcript.json` and readable `FULL TRANSCRIPT.txt` when real combined timing exists
- `WORK`: render intermediates and private retry receipts; migrated older layouts are preserved in `WORK/previous-layout`

The README helps a human navigate; agents use `manifest.json` and `posting-plan.json`, not the README, as the file map and scheduling contract. `manifest.delivery` exposes the layout and full transcript/playable recording references. Recipients get clean ZIPs without internal instructions. Never send the whole host package or SOURCE by accident. Optional full-recording delivery is a separate consented choice.

Existing finished packages can be reorganized locally without rendering or API calls with `itsends organize-clip-package --folder /path/package`. It validates export hashes, preserves old layouts and receipt identities, and remaps paths so retrying the original import does not upload duplicate assets or schedule duplicate drafts. Changed captions/accounts/dates still block reimport. Reconcile pending uploads or active import/sync locks before migration.

Speaker copies and source preservation use APFS clones on macOS, falling back to ordinary copies on other filesystems. Source SHA-256 hashes identify the finished exports. Numbers are assigned by recommended posting order and remain identical across folders. A short cut uses `NNs_`. A real exchange lists all carrying speakers and appears in each folder. Arbitrary speaker counts are supported; conflicting chosen names receive a participant-ID suffix rather than silently sharing a folder. Chosen names are preserved in captions/metadata; filesystem punctuation is sanitized only in folder names, with participant-ID suffixes for collisions. No identity is guessed.

The allocator puts strongest/current material first, alternates leading speakers/stories when possible, limits each guest to one clip per day, and leaves three days between the same `answerGroup`. Non-parent source overlaps fail packaging. Assign semantic answer groups carefully; timestamps alone cannot tell whether two excerpts answer the same question. SlotsPerDay is 1–3 **clip groups**, each with platform targets, not 1–3 posts total. IG slots: 11:30/14:00/18:00; X: 12:30/15:00/19:00; LinkedIn: 12:00/14:30/18:30. IANA offsets follow DST. Short→Instagram, full→X/LinkedIn; captions are original-language unless a reviewed translation is explicitly supplied. Do not invent translations, handles or credits.

## Importing drafts with one tool call

Read live connector status/settings and exact authorized account IDs first. Review the local files/copy, then:

```json
{"folderPath":"/absolute/path/to/delivery-folder","startDate":"2026-10-11","slotsPerDay":2}
```

Call local MCP `import_clip_package`. The CLI equivalent is:

```bash
itsends import-clip-package --profile codex --folder '/absolute/path/to/delivery-folder' --start-date 2026-10-11 --slots-per-day 2
```

The importer preflights **every** file hash, relative path, format selection, source overlap, exact connected account, X weighted 280-character limit and tenant timezone before the first upload. X video is limited to 140 seconds. Change a suggested date with `startDate`; speaker/answer constraints are preserved. It uploads selected final MP4s to private assets and creates approval-required Calendar drafts in that order, using deterministic request keys. It never approves, enables automatic publishing, or publishes.

`WORK/import-receipt.json` records completed asset and draft IDs privately. Retry the exact same import to resume without duplicating completed drafts/uploads. If a file upload's outcome is uncertain, the receipt blocks resending until the agent/human reconciles the existing private asset and records its ID. Do not clear the uncertainty and retry blindly. An interrupted process can leave `WORK/import.lock`; check that no process is running before removing that lock. An already imported plan cannot be changed and reimported: edit the existing Calendar drafts instead. A partial result retains completed entries; receipts are not a transaction rollback. Source recordings, transcripts and ZIPs are never uploaded by this tool. Current targets are Instagram, X and LinkedIn; TikTok/Facebook/Threads/YouTube delivery is currently manual sharing, not an import target.

Before rendering or importing, run `itsends doctor-local`. [Companion setup](LOCAL_COMPANION.md) covers FFmpeg/ffprobe, libass, caption fonts, ZIP tools and optional isolated Python/NumPy/Pillow. The repository interview renderer uses saved local tool/font paths or explicit CONTENT_MACHINE_FFMPEG / CONTENT_MACHINE_CAPTION_FONT overrides.

Automatic renders include measured per-speaker/combined transcript JSON in SOURCE and per-clip `.words.json` in ALL CLIPS and carrying speaker folders. `sync_clip_package` additionally groups uploaded formats in Clips/Assets, without requiring scheduling. Optional speedy scheduling uses configured free slots rather than the generic finalizer's suggested preset dates; its exact assignments are preserved in WORK/clips-sync.json.
