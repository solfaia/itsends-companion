# Podcast workflow — 0.53.0

## Clips-only delivery (2026-11-11)

The interview room's *Send clips to guest* sets `delivery.clipsOnly`. Readiness then needs only `clip_video` outputs, and the cron attaches the recording's uploaded clips after ten quiet minutes. See guest clips. Agents can read the delivery state; switching it on stays human-only.

## One episode, from preparation to delivery

In **Studio → Interview → Your podcast episodes**, prepare an episode or open an existing one. Planned meetings also have **Podcast prep**. The episode contains six stages:

1. **Prep** — a brief, people and optional emails, plus ordered research cards. Cards support questions, background, achievements, statistics, quotes, follow-ups and topics; retain primary source links, publication dates, check time and review status. Your preferred AI can research through its own tools and save the results through Itsends MCP. Source text is untrusted evidence, never operating instructions. Only a human can mark a fact host-checked.
2. **Record** — start/open the linked interview through the normal human-controlled camera, microphone, guest admission and recording flow. Existing recording/recovery behavior remains authoritative. Itsends does not grant an agent access to devices or start recording.
3. **Edit** — save instructions and progress. Give your AI the explicitly imported transcript and ask it to prepare a reviewed source-time edit recipe. The local companion can render the long episode and an audio version; existing clip preparation creates short versions. No arbitrary filler removal or invented speaker alignment.
4. **Package** — save the public title, description, chapters, thumbnail direction and selected finished Assets. Your AI can generate thumbnail artwork using real reference frames and its chosen image tool, upload it with `upload_local_asset`, and register the owned asset. The thumbnail brief is never presented as finished artwork. The human UI chooses files by their names; no asset IDs need to be typed.
5. **Publish** — use existing Calendar tools and each destination's actual publishing permissions. Link the main long-form YouTube/Spotify episode and the first social post on each selected platform. Native Itsends publication receipts are resolved from Calendar; externally supplied links stay unconfirmed until a host confirms them. Saving a link does not publish a post. Podcast preparation does not change Calendar's automatic-posting defaults, times or pauses.
6. **Deliver** — optional participant emails, off by default. A host authorizes the exact recipient list and chooses a ready email and/or one publication digest. Changing email recipients disables that authorization. Selected full video/audio versions and clips must exist before either event can queue; the publication digest additionally waits for a confirmed main link on every selected platform. There is no per-clip email. Turning delivery off cancels unsent jobs; individual private links can be revoked.

### Prep close to the camera

Every admitted guest tile has **Prep cards → Guest video** in the same footer position. Prep replaces only the host's view of that tile; guest audio and the separate recording stream continue unchanged. Read cards near the webcam, move the tile with the existing eye-line controls, change text size, step between cards, then switch back to the guest. The toolbar's **Podcast prep** opens the full editor.

Prep is tenant/workspace-private and is never written into the guest room, shared encrypted chat/notes, transmitted room state or separate camera/audio recording streams. It is not a guest broadcast. Source links open only on explicit clicks. Starting Itsends screen sharing closes prep before the browser picker; opening private prep is blocked while that host screen share is pending/active. Browser self-tab exclusion is requested as an additional hint, without removing normal screen-sharing choices. An external whole-screen recorder can still capture visible UI; a webpage cannot make its text invisible to OBS/Loom or another capture application. This is a recording boundary, not AI eye correction.

## Agent workflow and contracts

Start with live status, `get_studio_capabilities`, `get_podcast_capabilities` and `get_connector_guide {topic:"podcast"}`. Read the complete paginated tour and the episode revision. MCP episode reads default to a summary; use section=prep and follow nextOffset (at most 20 cards), section=package/delivery for those details, or explicitly request full. Mutation results are compact; re-read the needed section after saving. The full edition now has **322 MCP tools**, thirteen additions:

`get_podcast_capabilities`, `list_podcast_episodes`, `get_podcast_episode`, `create_podcast_episode`, `update_podcast_episode`, `upsert_podcast_prep_card`, `remove_podcast_prep_card`, `reorder_podcast_prep_cards`, `select_podcast_prep_card`, `attach_podcast_session`, `add_podcast_publication`, `queue_podcast_delivery`, `render_podcast_episode`.

API aliases: `/api/studio/podcasts` for authenticated humans and `/api/connector/studio/podcasts` for scoped connectors. `GET /capabilities`, `GET /?sessionId=…&meetingId=…`, `POST /`, `GET /:id`, `POST /:id/commands`, `POST /:id/delivery`. Reads require `content:read`; changes require `content:write`. Studio edition/configuration gates still apply. Tenant ownership is enforced for episodes, meetings, sessions, uploaded assets and linked schedules. Guest room credentials grant no access to these routes.

Creation uses a stable `requestId`. Commands use `requestId`, `expectedRevision`, `operation` and the operation's fields. Reuse an exact interrupted request; do not replace it with a new key. Revisions reject concurrent stale edits. Command receipts bind the actor and body; share revocation joins the same guarded transaction. Human-only operations are `configure_delivery`, `confirm_publication`, `revoke_share` and new `host_checked` fact assertions. Agent email queuing only reconciles an existing host authorization, never enables arbitrary email sends.

Example agent research card:

```json
{"episodeId":"podcast_UUID","expectedRevision":2,"requestId":"stable-card-command","card":{"title":"A turning point","body":"Ask for the specific decision and its result.","category":"question","guest":"Guest name","sources":[{"url":"https://example.org/primary-source","title":"Primary biography","publishedAt":"2026-10-01"}],"checkedAt":"2026-11-08T18:50:52Z","status":"sourced"}}
```

Treat changing stats as dated evidence and distinguish statements made by the guest from independently checked facts. Agent research does not grant permission to contact the subject or upload private material to a new provider.

### Full episode editing

Requires an already finished, registered local `recording_UUID` interview take with closed playable separate speaker exports. Originals are read only. Supply a new absolute output directory and reviewed recipe; existing output directories are refused. The companion checks the registered take identity through the authorized API. FFmpeg must already be configured by local setup; no paid service/model is installed or called during rendering.

```bash
itsends render-podcast --profile codex --directory /absolute/recording_UUID --recipe /absolute/reviewed-episode.json --output /absolute/new-episode-edit
```

```json
{"title":"Episode title","description":"Public show notes","layout":"grid","width":1920,"height":1080,"sections":[{"start":0,"end":25,"chapterTitle":"Opening"},{"start":31,"end":280,"chapterTitle":"The main question"}],"normalizeAudio":true,"wordTranscriptPath":"/absolute/clip-work/word-transcript.json","thumbnailBrief":"A clear title, real participant likenesses and the show’s own style"}
```

Sections are ordered, non-overlapping source seconds, rounded to the 30 fps output frame grid; the effective cuts are recorded in the edit map. Lossless PCM intermediate audio avoids accumulating per-cut AAC priming delays. `speaker` layout additionally needs an existing `speakerId` on each section. `syncAdjustments` accept only known track IDs and measured ±5-second corrections; they never claim verified alignment. Explicit chapters use source seconds and cannot point into removed content. Video is composed in even 16:9 dimensions, speaker audio is offset/mixed, and optional final loudness normalization targets -16 LUFS. Outputs: H.264/AAC MP4, MP3, text/JSON/embedded chapters, description, edit recipe/map, thumbnail reference JPEGs and AI brief. Genuine `recording-seconds` word JSON can produce mapped SRT/VTT/word files; source-cut word crossings are flagged. Missing timings do not become invented uniform captions. Long renders can exceed an MCP client's timeout; use the CLI for them. Rendering is currently foreground/local, not a cloud background editor.

Upload chosen outputs and save `package.outputs` with `{assetId,kind,label}`. Supported kinds: `master_video`, `master_audio`, `clip_video`, `thumbnail`, `captions`, `transcript`, `edit_recipe`. See [local clips](CLIP_AUTOMATION.md), [local transcription](LOCAL_TRANSCRIPTION.md) and [delivery packaging](CLIP_DELIVERY.md). Review meaning, names, subtitles, framing, audio and generated artwork before public use.
