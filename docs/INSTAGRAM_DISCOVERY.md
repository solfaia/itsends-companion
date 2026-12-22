# Official Instagram Business Discovery

Version 0.37 adds a **separate Facebook Login connection for discovery**. The existing Instagram Login publishing credential, account metadata/settings, approvals and schedules are not replaced or broadened. No browser scraping, paid fallback, hosted model, new cron or automation is introduced.

## What Meta supports

Business Discovery reads public Business/Creator account metadata and their supported public media fields. Consumer accounts and age-gated accounts are unavailable. A successful provider result establishes target eligibility at the time of that read; a failed lookup does not prove the account is personal or nonexistent.

Returned fields include provider IDs, caption, timestamp, permalink, media type/product type, ordered carousel children, provided media/thumbnail URLs, and public `like_count`, `comments_count`, `view_count`, `reposts_count`, `total_like_count` and `total_comments_count` **when returned**. All missing values remain null; zero is preserved. Each engagement observation includes `observedAt`. Meta’s Reel `view_count` includes paid/organic views and may combine Instagram with an accessible crossposted Facebook post; no platform breakdown is inferred. Base and promoted-total like/comment counts are kept distinct. Meta may strip @ symbols from other accounts’ captions. No competitor reach, impressions, demographic insights, private messages or speech transcripts are promised. A caption is not a speech transcript. Video URLs may be omitted for licensed/copyrighted audio or disabled reel downloads; no scraper/downloader circumvents that restriction. A provided CDN URL may expire and does not establish playback, ownership or permission to reuse footage.

Meta’s nested media pagination returns before/after cursors without `paging.next`. Use the returned opaque `nextCursor` with the **same account, target and page size**. It is signed, credential-bound, expires after one day, and may require a final empty page. The API never follows provider-supplied paging URLs. Ordering and complete historical coverage are not guaranteed.

Official references checked 2026-10-22:

- [IG User Business Discovery](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery)
- [IG Media public fields](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media)
- [IG User fields](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/)

## Read-only MCP and API

Start with the connector guide and live status; check the installed companion version/tool inventory. A running old companion must be updated/restarted.

```json
{"tool":"get_instagram_discovery_status","input":{"platformAccountId":"acct_example_instagram"}}
```

```json
{"tool":"list_instagram_discovery_media","input":{"platformAccountId":"acct_example_instagram","targetUsername":"socket.ai","limit":10}}
```

```json
{"tool":"list_instagram_discovery_media","input":{"platformAccountId":"acct_example_instagram","targetUsername":"socket.ai","limit":10,"cursor":"EXACT_RETURNED_nextCursor"}}
```

- `GET /api/connector/instagram/discovery/status?platformAccountId=…` requires `connections:read`; it reads readiness, missing permissions, verified Page/identity timestamps, supported features, backoff and actionable errors without a provider call.
- `GET /api/connector/instagram/discovery/media?platformAccountId=…&targetUsername=…&limit=1..50&cursor=…` additionally requires `analytics:read`. One bounded provider request; cache/backoff may prevent that request. It **does not** create source/story/candidate/run records. Its internal cache is a read optimization.
- Human API mirrors these routes under `/api/instagram/discovery/`, with authenticated tenant sessions. Cookie writes require the allowed origin.
- `start_social_oauth {platform:"instagram-discovery",platformAccountId,pageId?,businessManagerAccess?}` uses `/api/connector/social-oauth/instagram-discovery/start`, requires `connections:admin`, and returns a human consent URL only. Existing OAuth status reads report its transaction. No provider token is returned.

Example response shape (illustrative values; **not a claimed real Socket.ai result**):

```json
{"platformAccountId":"acct_example","targetUsername":"example.creator","target":{"id":"123","username":"example.creator","eligibility":"Meta returned a Business Discovery result for this target."},"media":[{"id":"456","caption":"Demonstration caption","timestamp":"2026-10-22T10:00:00+0000","permalink":"https://www.instagram.com/p/Example/","mediaType":"VIDEO","mediaUrl":null,"mediaUrlAvailability":{"status":"unavailable","reason":"Meta may omit video URLs for copyrighted/licensed audio or when the owner disables reel downloads. No scraping or download fallback."},"metrics":{"likes":0,"comments":null,"views":null,"observedAt":"2026-10-22T12:00:00.000Z"},"children":null}],"nextCursor":null,"hasNext":false,"cached":false,"providerTokensExposed":false}
```

## Watchlists and existing agents

The separate management tools are explicit writes, not part of the two read-only tools:

- `get_instagram_discovery_watchlist {platformAccountId,projectId}`: read saved configuration and per-target checkpoints.
- `set_instagram_discovery_watchlist {platformAccountId,projectId,requestId,expectedRevision,config:{enabled,cadenceMinutes,targets}}`: content:read + content:write, exact project/account linkage and any restricted project policy. Stable request IDs are bound to actor and payload; stale revisions/conflicting retries fail. Up to 30 normalized usernames, no duplicates; cadence 60–10080 minutes. Default **240 minutes**. Read the current configuration before editing. Removed/paused targets retain checkpoint history.
- `sync_instagram_discovery_target {platformAccountId,projectId,targetUsername,maxPages?,limit?}`: explicit due-only sync, analytics:read + content:read + content:write. Defaults to two pages of ten; hard maximum five pages of fifty. A not-due result makes no provider call. Configuration starts no scheduler; the existing authorized agent invokes sync on its existing cadence.

Human routes: GET/PUT `/api/instagram/discovery/watchlist`, POST `/api/instagram/discovery/sync`, POST `/api/instagram/discovery/disconnect`. They use the same contracts and checks. The Connections dialog exposes project selection, saved cadence/targets, last verified save, next due time and errors. No new `setInterval` is used.

Sync checks the fresh head on each due run, then resumes bounded historical pages. Only after source and candidate readbacks succeed does it advance that page’s checkpoint. If any save fails, successfully saved rows stay durable, the failed page is not acknowledged and retry deduplicates those rows. A missing permalink leaves metadata cached but blocks acknowledging that page. An expired cursor resets traversal without inventing a successful page. Checkpoints describe **verified saved pages**, not proof all new posts or all history were covered.

Each new permalink creates/updates a canonical source record with discovery/profile links, exact provider media ID and observed metrics. Source provenance and original-source URL remain separate; existing author text, verification, story links and human corrections are preserved. Existing linked story records remain unchanged; agents use `attach_story_sources` and `update_story_claims` after tracing originals. The initial role is `discovery`, not an assertion this account created the underlying demonstration.

The source enters **Research & reactions → Reactions → Inbox**. It is never marked Ready from API metadata alone. Existing candidate triage, active/current runs and recording receipts are untouched. Legacy pending/history sources are read across pages and deduplicated by canonical source identity; existing appearances stay in place. Semantic/story deduplication and deciding which original creator to react to remain agent work. Source observations retain the latest 100 observations; empty public metrics are never inferred from other platforms.

Preserve each owner’s existing cadence, seen-ID baseline and verified-save watermark when switching a monitor to this transport. Read the exact linked project and corrections; compare all source/history pages. Do not create a second automation, run out-of-cadence provider checks, reset a baseline or enable paid fallbacks merely because a new provider is available.
