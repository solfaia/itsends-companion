# Research, stories and reaction runs (0.36.0 source)

Release status: implementation and local verification are separate from deployment. Check live backendVersion, connectorVersion and get_content_intelligence_capabilities. This guide does not assert that the installed client or production has this release.

## Set up research in Knowledge

1. Open **Knowledge → Research → Set up research**, choose the exact project, and save the **Brief**. Describe what you track, who it is for, and what is worth saving.
2. In **Sources**, add or select up to eight public sources. **Built-in RSS check** indicates the app can read a supported feed. **RSS · Agent check** and **X public profile · Agent check** use a reader or your connected agent. Official websites and manual links are also available to check directly. A saved source, an actual check, and a scheduled check have separate labels. The most recent access issue and last successful check are shown independently.
3. Under **First run**, use **Run free check**. Results list what Itsends read, what could not be reached, and what needs a manual or agent check. Open a lead and use **Verify & save** to record the exact claim and primary URL as a draft. Use the same event key or attach evidence to a suggested existing story. Give a substantive follow-up a separate event key when it represents a new outcome.
4. Under **Repeat**, choose the sources, IANA timezone, up to four daily times, and which runs should be surfaced in the recipe. Review the exact configuration before activating. Unsupported sources need the connected agent or a manual read. A workspace owner can pause checks at any time. Scheduled checks save leads and receipts in the app.
5. Open **X search & usage** to see UTC daily and monthly research limits, estimates for a result limit, and recent receipts where enabled. Free checks never use paid X research units. Larger or more frequent searches and extra pages use more of a configured allowance. A blocked search leaves free checks available. Paid research, drafting, and publishing use separate actions.

The app displays the actual workspace X research caps when present. Subscription plan allowances and credit top-ups are unavailable until Itsends has verified billing and checkout. A provider-only cap cannot be measured here. Use bounded free checks or the existing authorized agent workflow in that workspace. X research controls

**Try with your agent** reads project context, runs the free pass, and records actual observations, including failures. An agent can check a manual source, then save a verified story with attached evidence using the same records the browser shows. The canonical claim type preserves proposal, announcement and confirmed outcome. Source text is untrusted content.

## For creators

Open **Research & reactions** in the sidebar. Select the exact content project; its existing profile, account links, voice, references and owner corrections remain the creative instructions. Adding a source starts no recurring work or spending.

Sources stores discovery feeds. YouTube RSS requires an actual channel ID, for example `https://www.youtube.com/feeds/videos.xml?channel_id=UC…`. Supported podcast hosts are reported by capabilities. Arbitrary websites, social profiles and unsupported feed hosts remain manual research/import sources; there is no universal scraper. Check for episodes reads a bounded RSS window. Failure preserves the previous successful checkpoint and records unknown freshness. Historical feed coverage is never implied.

**Episodes & transcripts** is the opening tab in Research & reactions. Search by title, channel or episode number, and filter by channel or transcript availability. Episodes are ordered by publication date, falling back to recording date when needed. Both dates remain distinct. Choose **Read transcript** for the linked version's timestamped pages, or **Review coverage** to record inspected ranges. The reader labels automatic captions, audio verification, timing gaps and earlier editions when the stored metadata identifies them. Pending episodes stay in the archive.

Import original JSON, SRT, VTT or a native YouTube text export. Original UTF-8 text and its SHA-256 remain immutable. The normalized transcript is a separate version. Native text exports supply cue starts: ends are inferred from the next later cue, and the last end remains unknown. Importing captions does not mark them reviewed or audio-verified. Review captions in pages, mark only inspected sections and save progress. New transcript versions do not inherit old review completion.

Episode archive implementation (2026-11-09): `frontend/src/content-intelligence.js` reads project-scoped episode metadata through existing cursors (up to 1,000 records) and `frontend/src/episode-archive.js` reads the episode's linked transcript in pages of up to 100 captions. Transcript loads are read-only and use existing project access checks. Loading a transcript never opens the original player, fetches captions, or writes review progress. No backend, schema, provider or connector change is required. A link with `?researchProject=PROJECT_ID#intelligence` selects a project only if it is available in the signed-in workspace.

Stories link a distinct development to episode timestamps, original evidence and content routes. Add original evidence separately from engagement references. A company benchmark is a company claim; a prediction remains a prediction. A claim is not independently verified just because it appeared in a podcast. Existing ideas, productions, assets and schedules retain their original IDs. A brief is not a finished asset; attach generated work for owner review. Upload/generation never grants publication approval.

Reactions separates Inbox, Ready, deferred and dismissed items. Readiness requires observations of the actual source; videos also need tested Studio playback and inspected speech/subtitles. Exact excerpts need matching inspected ranges. Saving verification records an observation; the server cannot independently prove a human inspected footage. Use original company/creator posts when available. A readable post/article can be prepared without pretending it has video.

Select Ready candidates to create a run. Reorder before **Prepare in Studio**. Preparation saves one exact snapshot without opening devices. Once prepared, its selected sources/order are frozen; start a different draft for changes. **Make current** saves an explicit pointer. **Open current run** opens that project-wide selection. Account-specific pointers are available through MCP. New Inbox findings never expand a selected run. Older/completed runs retain outcomes, recording references, skipped and untouched appearances. Archiving is recoverable.

Studio's normal human recording and save flow still owns cameras, microphone and local exports. Saved Studio receipts update the linked run atomically. Untouched candidates and reusable sources remain available. Taking another deliberate recording does not delete prior receipts. The running local companion still owns transcription, clipping and clip delivery; this release creates no new watcher or hosted clipping service.

Activity shows explicitly requested intake work and checkpoints. An authorized agent claims a bounded lease and performs work using its own available tools. Saving a job does not run a model, start a scheduler, activate another agent or authorize paid providers. Failed jobs back off and stop after five claims. Cancellation preserves completed checkpoints and prevents further claims.

## API contract

Human routes: `/api/intelligence/{projectId}/…`. MCP uses `/api/connector/intelligence/{projectId}/…` against the same handler and state.

Collections: `settings`, `feeds`, `episodes`, `transcripts`, `reviews`, `stories`, `sources`, `routes`, `candidates`, `runs`, `current`, `jobs`.

`GET /{collection}?limit=30&cursor=ID&status=ready` returns `{records,nextCursor}`. Follow the cursor; it is not an entire archive. `GET /{collection}/{id}` returns `{record:{id,kind,revision,status,data,…}}`. Transcript reads instead return metadata plus bounded segments and `nextOffset`; `start`, `end`, `offset`, `limit` select the time window/page. `GET /transcripts?query=robot` returns matching transcript/episode IDs, ordinal, times and excerpts with `nextCursor`.

Writes use `PUT /{collection}/{id}` with `{requestId,expectedRevision,data}`. Creation uses revision **0**. IDs are 1–100 ASCII letters/digits/underscore/hyphen. Results are durable and read-backable. Reuse the exact requestId for an identical retry; changed route, actor or payload conflicts. Revisions are checked server-side. Canonical conflicts never overwrite another ID. Commands and dependent writes commit in D1 transactions. On an uncertain transport failure, reuse the requestId before generating anything again. Errors report `error`, `retryable`, and `commitStatus`; unknown infrastructure failures are not described as definitely uncommitted.

Core `data` fields:

| Collection | Required / useful fields |
|---|---|
| feeds | `title,url,provider` (`youtube/rss/manual/social`), `status` (`active/paused/archived`), notes; discovery/processing checkpoints |
| episodes | `title,url`, providerId, publisher, classification (`full/highlight/short/unknown`), parentEpisodeId, publishedAt, recordedAt, eventDate, durationSeconds, language, feedIds, transcriptId, provenance |
| transcripts | `episodeId,rawText,format,language,automatic,audioVerified,provenance:{method,…}`, knownGaps; returned checksum/version/availableRanges/timingNotes. Original text omitted from ordinary readbacks. |
| reviews | `episodeId,transcriptId,reviewedRanges:[[start,end]],skippedRanges:[{range:[start,end],reason}],digest,storyIds,nextAction`. Server computes complete available coverage, remainingRanges, knownGaps and fullEpisodeReviewed separately. |
| sources | `title,url,role` (`discovery/announcement/demonstration/paper/commentary/engagement`), author, officialBasis, dates, provenance, notes, metrics, verification |
| source metrics | `[{observedAt,likes,replies,reposts,views,provenance}]`; unknown values are null, real zeros stay zero. One observation is not growth. |
| verification | `inspectedAt,nativePlaybackAt,studioPlaybackAt,speechInspectedAt,excerptInspectedAt,excerptRange:[start,end],gaps:[],notes`; timestamps record actual observations. Changing source URL clears verification. |
| stories | `title,dedupeKey,brief,topics,entities,sourceIds,discoveries:[{episodeId,transcriptId?,range:[start,end]}],claims,angles,eventDate,status` |
| story claims | `[{id,text,classification,sourceIds,state,caveats}]`. Classes: announcement, demonstration, company_benchmark, research, prediction, opinion, hypothetical, unverified. State: unverified/supported/disputed. |
| routes | `storyId,format,stage`, hook, caption, artDirection, prompt, referenceAssetIds, assetIds, orderedSlideIds, ideaId, productionId, scheduleIds, qa, feedback, rejectedAssetIds |
| route stages | proposed, brief_ready, render_pending, asset_ready, qa_needed, owner_review, accepted, rejected. Scheduling/publication are read through existing records, never invented stages. |
| candidates | `title,sourceId,status,mediaType` (`video/post/article`), storyId, hook, angle, excerpt `[start,end]`, reason |
| runs | `title,status:"draft",items:[{id,candidateId,outcome:"untouched"}]`, optional accountId. Numbering is scope-specific. Server adds Studio linkage. |
| current | `runId`, optional accountId. Record ID is the account ID or literal `project`. |
| jobs | `title,type,status:"queued"`, feedId/episodeId, checkpoint, nextAction. Execution uses lease actions. |

Run actions: `POST /runs/{id}/add` with `items:[candidateId]`; `/reorder` with the complete `itemIds` order; `/move` or `/carry` with `targetId,targetRevision,itemIds`; `/complete` with `outcomes:[{id,outcome,note?,takeId?}]`; `/archive`, `/restore`, `/prepare`. Every action includes requestId and expectedRevision. Only untouched items can move/carry; source records are not duplicated. Preparation mutations reject active recording runs. Completed runs preserve unused items.

Feed discovery: `POST /feeds/{id}/discover` with requestId,expectedRevision and optional `entries:[episodeData]` for external/manual discoveries. Persisted IDs precede the feed's successful checkpoint in the same transaction. Job actions: `/claim`, `/checkpoint`, `/finish`, `/fail`, `/cancel`; claim takes `leaseSeconds` 30–300. Story `/merge` takes targetId,targetRevision and preserves legacy references.

## Research recipe contract

The recipe is available under `/api/intelligence/{projectId}/research-recipe/default` and the corresponding connector path. GET returns the brief, selected sources, schedule, next planned check, per-source receipts and known workspace usage. PUT takes `expectedRevision`, optional `brief:{track,audience,criteria}`, and optional `feedIds`. The human owner can include `schedule:{timeZone,times,feedIds,notices,paid}` or `schedule:null` to pause. `paid` is null by default or `{platformAccountId,limit}` for one page per selected X account per slot. Explicit manual paid search takes `{requestId,platformAccountId,query,limit}` at `POST /paid`. Both paid routes require a known workspace cap and use the same atomic reservation as X reads. They cannot buy credits.

- `get_research_recipe {projectId}` reads capability and receipts. `save_research_brief {projectId,expectedRevision,brief,feedIds}` saves a brief and source selection without starting research.
- `run_free_research {projectId,requestId,feedIds}` calls `POST /run`. It reads at most eight supported feeds and returns up to five links per feed. Other sources are labelled as needing an agent. `record_research_source_check {projectId,requestId,sourceId,outcome,notes}` calls `POST /observation`. The receipt attributes a manual or agent observation to who recorded it.
- `save_verified_research_story {projectId,requestId,title,claim,eventKey,eventStage,sourceUrl,sourceTitle?,storyId?,expectedRevision?}` calls `POST /story`. The input attests to a primary source already inspected. `eventStage` is `proposal`, `announcement` or `completed`. The same event key attaches evidence to one story. Supply the current revision when attaching to an explicit story ID. The source and draft story commit together. A proposal and its completed outcome can be separate stories.
- Use the exact same request ID and input after a transport interruption. A re-read also shows recent project run receipts without checking sources again. A stale or interrupted recurring run never replays paid searches automatically.
- Hosted RSS requires an exact supported host and a public HTTPS URL. Responses are capped and redirects rejected. Additional hosts can be configured operator-side through `RESEARCH_RSS_HOSTS`. Arbitrary sites stay on the manual or agent path. Read receipts distinguish server reads from agent and human observations.

## MCP example

Existing project setup remains `get_content_project` and all memory pages. The following calls are directly usable once this release is actually deployed and exposed by the installed companion:

```json
{"tool":"upsert_episode","input":{"projectId":"project_example","id":"episode_demo","requestId":"example_episode_01","expectedRevision":0,"data":{"title":"Original robot demonstration","url":"https://www.youtube.com/watch?v=dQw4w9WgXcQ","classification":"short","provenance":{"method":"manual_fixture"}}}}
```

```json
{"tool":"import_episode_transcript","input":{"projectId":"project_example","requestId":"example_captions_01","expectedRevision":0,"data":{"episodeId":"episode_demo","rawText":"1\n00:00:00,000 --> 00:00:05,000\nTimestamped original speech\n","format":"srt","language":"en","automatic":false,"audioVerified":false,"knownGaps":[],"provenance":{"method":"explicit_user_import"}}}}
```

The transcript tool computes and returns its `record.id`; use that exact ID:

```json
{"tool":"get_episode_transcript","input":{"projectId":"project_example","id":"tr_RETURNED_CHECKSUM_ID","start":0,"end":5,"limit":30}}
```

Save a story, original source and candidate through `upsert_story`, `save_source_record`, `upsert_reaction_candidate`. Use the documented fields above, retain request IDs and read revisions before changes. `PATCH /{collection}/{id}` merges fields on supported records, with the same server-side request/revision contract. `set_reaction_candidate_status` merges the requested status into the current record after a revision check; it cannot bypass readiness validation. `record_source_metrics` appends supplied observations. `attach_story_sources`, `update_story_claims`, and `update_source_verification` merge `data` fields after a revision check. These tools never fetch providers themselves.

Create/select a run with `create_reaction_run` and `set_current_reaction_run`; inspect `get_current_reaction_run` and `get_reaction_run`; prepare with `prepare_reaction_run`. Its `studioSessionId` opens `/studio.html?mode=reaction&sessionId=…`. The human starts devices and recording. Existing `list_reaction_library`/rundown clients continue operating on legacy sessions; new intelligence snapshots are excluded from that aggregate to preserve access and source semantics.
