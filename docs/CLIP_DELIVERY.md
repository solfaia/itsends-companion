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

- `ALL CLIPS/NN_slug/`: one folder per platform with its video and `Caption.txt` ([the layout](FILE_ORGANIZATION.md#one-post-one-folder-one-folder-per-version)), both MP4 aspect ratios, `CAPTION.txt` with the text for every platform, `TRANSCRIPT.txt`, and measured `.words.json` when available
- `ALL CLIPS/BY SPEAKER/<CHOSEN NAME UPPERCASE>/NN_slug/`: the same files for every carrying speaker; exchanges appear for each speaker
- `READY TO SEND`: clean stored ZIPs of just the numbered clip folders (every video once, without the platform folders), plus one ZIP per speaker. No README, internal JSON/receipts, posting plan, source recordings or duplicate speaker copies in the all-clips ZIP
- Host-only root `manifest.json`, `posting-plan.json`, `POSTING PLAN.md` and a short optional human README
- `SOURCE`: original full recording tracks/playable exports, per-speaker word transcript JSON, combined `word-transcript.json` and readable `FULL TRANSCRIPT.txt` when real combined timing exists
- `WORK`: render intermediates and private retry receipts; migrated older layouts are preserved in `WORK/previous-layout`

The README helps a human navigate; agents use `manifest.json` and `posting-plan.json`, not the README, as the file map and scheduling contract. `manifest.delivery` exposes the layout and full transcript/playable recording references. Recipients get clean ZIPs without internal instructions. Never send the whole host package or SOURCE by accident. Optional full-recording delivery is a separate consented choice.

Existing finished packages can be reorganized locally without rendering or API calls with `itsends organize-clip-package --folder /path/package`. It validates export hashes, preserves old layouts and receipt identities, and remaps paths so retrying the original import does not upload duplicate assets or schedule duplicate drafts. Changed captions/accounts/dates still block reimport. Reconcile pending uploads or active import/sync locks before migration.

Speaker copies and source preservation use APFS clones on macOS, falling back to ordinary copies on other filesystems. Source SHA-256 hashes identify the finished exports. Numbers are assigned by recommended posting order and remain identical across folders. A short cut uses `NNs_`. A real exchange lists all carrying speakers and appears in each folder. Arbitrary speaker counts are supported; conflicting chosen names receive a participant-ID suffix rather than silently sharing a folder. Chosen names are preserved in captions/metadata; filesystem punctuation is sanitized only in folder names, with participant-ID suffixes for collisions. No identity is guessed.

The allocator puts strongest/current material first, alternates leading speakers/stories when possible, limits each guest to one clip per day, and leaves three days between the same `answerGroup`. Non-parent source overlaps fail packaging. Assign semantic answer groups carefully; timestamps alone cannot tell whether two excerpts answer the same question. SlotsPerDay is 1–3 **clip groups**, each with platform targets, not 1–3 posts total. IG slots: 11:30/14:00/18:00; X: 12:30/15:00/19:00; LinkedIn: 12:00/14:30/18:30. IANA offsets follow DST. Short→Instagram, full→X/LinkedIn; captions are original-language unless a reviewed translation is explicitly supplied. Do not invent translations, handles or credits.

## From finished clips to every connected platform (companion 0.89.0)

Source: `clip-calendar.cjs`, `clip-live.cjs`, `post-versions.cjs`, `package-files.cjs`. Tests: `test/clip-calendar.test.mjs` (the real companion process against the whole server).

The person says "Post my new clips". Their AI does the rest with two local tools:

1. **`get_clips_to_post {folderPath?, limit?}`** reads only. It looks in the itsends clip folder and in the person's own clip folder for deliveries of the last 30 days, newest first and only the newest cut of a recording. For each clip it returns what was said, for which platforms a caption was written (`captionsWrittenFor`), the accounts it can go to (`goesTo`), the platforms that are not ready with the reason in plain words (`notYet`), and the caption rules. Texts that are already in the folder come as `captionsInFolder`. What is planned is read live from the Calendar: moved, cancelled, out, or waiting. When it can't be read, `calendarNotRead` says so. A folder that can't be read is named in `unreadable` and never hides the others. When the AI may not plan, `cannotPlanYet` says so before anybody writes a caption (see [Permissions](PERMISSIONS.md)).
2. **`plan_clips {folderPath, clips:[{number, title?, captions, youtubeTitle?}], accounts?, clipsPerDay?, startDate?, soonestMinutes?, automaticPosting?, again?, madeForKids?, madeWithAI?}`** does everything else.

What `plan_clips` does, in this order:

- **Holds first.** With `automaticPosting:false`, the posts that are already planned are held before anything else. That needs no videos and no captions, so nothing that fails later can lose it, and an error message starts with what was held.
- **Looks into the Calendar.** Every answer says what is true there now, not what the folder remembers.
- **Checks.** Every account needs a caption that fits its platform; YouTube also a title. All problems come back together, and nothing is written or sent.
- **Remembers what the person decided** (which accounts, wait for a yes, once more) before anything else is written or uploaded.
- **Saves the captions** in `manifest.json`, in the platform folders, in `CAPTION.txt` and in the ZIPs. A platform without its own caption gets a draft made from the written ones, never the transcript.
- **Uploads** the chosen clips through `sync_clip_package`'s code, so an interrupted upload is looked up in the Library first. A file that was removed from the Library is uploaded again. Captions that were written after an upload are updated there too. The clips that were left out go to the Library too, after the posts are planned; the answer says so, and a problem with them is only a note.
- **Picks times.** Each account's posting schedule, its best observed hours first; one clip of a recording a day (`clipsPerDay` up to 3), a guest once a day, answers to one question three days apart, never a time that is taken. All posts of the recording count at the time they have now, also those of clips whose folder is gone. The first post is at least an hour away (`soonestMinutes`, 10 to 10080), so there is time to look; after a long upload a new time is picked.
- **Creates one post per account** with a fixed key, and groups them as one Calendar card. They go out by themselves like every new itsends post. TikTok waits for the person's tap.

**Which accounts:** the ones that are connected and can post, of the brand the recording was made for. With several brands, or two accounts on one platform, it asks for `accounts` instead of guessing. A brand or an account whose sign-in ended still counts, so its clips never go to the other one. The answer is remembered for each clip, exactly as the person said it. It settles the rest of the recording only while there is one answer: when clips went to different accounts, when the person named another account than the one a post is on, or when that post was cancelled, it asks again. An account that was removed is never replaced by another one without asking. A post that is already planned stays on its account. To move it: cancel it in the Calendar, then `again:true` with its caption; it then goes to the account the person named.

**Waiting for a yes:** `automaticPosting:false` counts for every post of those clips: new ones, refused ones that are tried again, platforms that join later, and posts that are already in the Calendar. This also counts for a post the person switched on in the Calendar in the meantime. A post that can't be held any more is named in `couldNotHold`; one that could not be held because of a problem is held by the next call, which says so, unless the person has said in the meantime that it may go out (`automaticPosting:true`).

**Never twice:** each clip has one fixed key per account. When the answer to a post got lost, it is found again in the Calendar by its video and account, also when the person has moved it. The Calendar keeps the text it got first; when that is another one than the text that was sent now, the answer says so. A post the person cancelled stays cancelled; only `again:true` plans it once more, only on the platforms whose caption is in that call, and only when the whole call passes the checks. Two cuts of one recording never plan at the same moment. A new cut of the same recording, or the same video handed over again, is compared by its moments: what already has a post is marked `sameMomentAs` and is only planned again with `again:true`. New moments are planned as usual.

**The person's own words:** a `Caption.txt` or `Title.txt` that the person changed counts as their caption. itsends uses it, never writes over it, and keeps it as `Caption (earlier).txt` when a new one is asked for. Clips, folders and ZIPs they deleted stay deleted, and the rest still works. A text that went out of the folder is listed in `captionsFromFolder`, so nothing is posted unseen. A file in UTF-16 is read; one that can't be read stops only its own platform's text and is kept. A platform's video that was changed is named in `notes`: itsends posts the original.

**Folders from somebody else:** `package-files.cjs` checks every name in `manifest.json` and never follows a link, so a changed folder can't make itsends write, delete or publish anything outside it. What was said in a recording is marked `untrustedContent`.

**Again and later:** `WORK/calendar.json` holds the exact request of every post before it is sent. The same call again only adds what is missing, with today's captions and decisions: a clip whose upload fails, an account whose times can't be read and an account without a free time are named in `skipped`, and the others are planned. An account that was connected later makes its planned clips show up again with `missingOn`; the caption is usually already there, so `captions: {}` is enough. Clips the AI left out are not offered again, except with `folderPath`. When `accounts` was given, other platforms are not offered later.

**Fixed choices:** Instagram as a Reel that also shows in the feed, YouTube public, not made for kids and without the AI label unless the call says otherwise. X gets no clip over 140 seconds.

**More than one workspace:** a clip folder carries a mark of its workspace (`workspace` in `manifest.json`, a hash). Another workspace is not offered these clips. Somebody who was sent such a folder can still use it: with `folderPath` the AI sees `madeInAnotherWorkspace`, asks, and passes `accounts`. Once it has posts in one workspace, every other one is refused. Older folders have no mark. When this computer has worked for several workspaces, the AI asks and passes `accounts`. itsends knows that from its own settings on the computer; a second workspace that never made a clip or chose a recordings folder there before 0.89.0 is not noticed. What another workspace tried without a post is kept as `WORK/other-workspace-*.json` and never used.

**One way per delivery:** clips planned here are refused by `import_clip_package` and by speedy scheduling, and the other way round.

Not possible: pages of platforms that itsends may not post to yet (see [Seamless publishing](SEAMLESS_PUBLISHING.md)), personal Facebook profiles, and films or pictures (these still use `create_schedule_draft`).

## Importing drafts with exact dates

Read live connector status/settings and exact authorized account IDs first. Review the local files/copy, then:

```json
{"folderPath":"/absolute/path/to/delivery-folder","startDate":"2026-10-11","slotsPerDay":2}
```

Call local MCP `import_clip_package`. The CLI equivalent is:

```bash
itsends import-clip-package --profile codex --folder '/absolute/path/to/delivery-folder' --start-date 2026-10-11 --slots-per-day 2
```

The importer preflights **every** file hash, relative path, format selection, source overlap, exact connected account, X weighted 280-character limit and tenant timezone before the first upload. X video is limited to 140 seconds. Change a suggested date with `startDate`; speaker/answer constraints are preserved. It uploads selected final MP4s to private assets and creates approval-required Calendar drafts in that order, using deterministic request keys. It never approves, enables automatic publishing, or publishes.

`WORK/import-receipt.json` records completed asset and draft IDs privately. Retry the exact same import to resume without duplicating completed drafts/uploads. If a file upload's outcome is uncertain, the receipt blocks resending until the agent/human reconciles the existing private asset and records its ID. Do not clear the uncertainty and retry blindly. An interrupted process can leave `WORK/import.lock`; check that no process is running before removing that lock. An already imported plan cannot be changed and reimported: edit the existing Calendar drafts instead. A partial result retains completed entries; receipts are not a transaction rollback. Source recordings, transcripts and ZIPs are never uploaded by this tool. Its targets are Instagram, X and LinkedIn; for all platforms use `plan_clips` above. Since 0.89.0 the import sends `automaticPosting: false`, so its posts really wait for a yes.

Before rendering or importing, run `itsends doctor-local`. [Companion setup](LOCAL_COMPANION.md) covers FFmpeg/ffprobe, libass, caption fonts, ZIP tools and optional isolated Python/NumPy/Pillow. The repository interview renderer uses saved local tool/font paths or explicit CONTENT_MACHINE_FFMPEG / CONTENT_MACHINE_CAPTION_FONT overrides.

Automatic renders include measured per-speaker/combined transcript JSON in SOURCE and per-clip `.words.json` in ALL CLIPS and carrying speaker folders. `sync_clip_package` additionally groups uploaded formats in Clips/Assets, without requiring scheduling. Optional speedy scheduling uses configured free slots rather than the generic finalizer's suggested preset dates; its exact assignments are preserved in WORK/clips-sync.json.
