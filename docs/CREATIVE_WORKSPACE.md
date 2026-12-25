# Formats, finished-post review, creative library and work board

This is a private tenant/project workspace, not a new calendar, generator, public template store or executor.

## Formats: customer recipes, not hardcoded post logic

**Update 2026-12-07T17:45:00Z:** itsends' own formats (rows whose `created_by_json.kind` is `system`, seeded by migrations 0050, 0055 and 0058) are read-only examples. Reads return `builtIn: true, readOnly: true`; `PUT /api/…/content-formats/:id` and MCP `update_content_format` fail `403 built_in_format_read_only` ("create your own format with a new slug from it"). Archiving still works. The web app's versions popup has no Edit recipe.

MCP:
- `list_content_formats {projectId?, status?, cursor?, limit?}` (project filter includes tenant-wide formats).
- `get_content_format {id}`.
- `create_content_format {idempotencyKey, data}`.
- `update_content_format {id, idempotencyKey, expectedRevision, data}` (replace the editable data after reading it).
- `archive_content_format {id, idempotencyKey, expectedRevision}`.

Human routes: GET/POST `/api/content-formats`; GET/PUT `/api/content-formats/:id`; POST `/:id/archive`. MCP routes add `/connector` after `/api`. Read/create/update responses use `record`.

`data`: `name`, lowercase `slug`, `description`, `projectId` (null = tenant-wide), `spec`, `agentRecipe` Markdown, `captionGuidance`, `exampleAssetIds[]`, `libraryKitId` (optional active motion kit in the same project), optional `madeFor[]` (`codex|claude|chatgpt|gemini|cursor`: the AI agent the kit was made and tested with; shown as a "Made for …" label, other agents may still work), `status` (`active|archived`). `spec`: `mediaKinds[]` (`image|video|audio|document|text`), `aspectRatios[]` (`9:16`, etc.), nullable `minDuration`/`maxDuration` in seconds, intended `platforms[]`. Missing required asset dimensions/duration blocks a handoff when the format constrains them. The nine itsends recipes are read-only rows per tenant; archiving one never recreates it on the next read.

**The itsends recipes.** Every workspace starts with nine. Five are short: *Animated explainer*, *Reaction clip*, *Interview clip*, *Image carousel* and *Text post*. Four go into detail: *Illustrated meme or news post* (`illustrated-post`, square or 4:5 picture, `madeFor:["codex"]`, images from the user's own agent image tool; a general recipe for illustrated posts), *PDF guide* (`value-resource`, built locally with `build_audience_pdf`), *Short clips from a long video* (`long-video-clips`, `prepare_video_clips` and `plan_clips`) and *Two-presenter character explainer* (the local film kit, see [CHARACTER_MOTION_VIDEOS.md](CHARACTER_MOTION_VIDEOS.md)).

They all end the same way, and they say the same as the prompt a person copies in the Kitchen and in Create, down to which version goes to which platform:
- The AI shows the finished result, saves it as a package and plans the posts the person asked for, the first at least an hour from now. It says when each one goes out.
- Nobody looks at a post again before it goes out, so the AI does. Every post names its own file (`assetId`, or `assetIds` for several pictures): with `jobId` alone, the server gives every post the newest file of the package. The AI then checks each planned post with `validate_scheduled_post` and fixes what blocks it, or tells the person. `plan_clips` does both by itself.
- Pictures are JPEG under 5 MB and between 4:5 and square, which every platform takes. A PNG can be planned for Instagram or TikTok, but it can't go out there. Several pictures in one post work on Instagram, Facebook Pages, LinkedIn and TikTok; X and Threads take one.
- The posts go out by themselves at their time, without a yes for each one. The person can switch any post off in the Calendar to check it first. TikTok always waits for the person's own tap.
- Only with the person's own yes: spending money (paid generation too), recreating a real person's face or voice, turning on comment or message rules, and sending messages.
- Two things wait for a reason. `render_film` needs the person's yes to the exact storyboard, because a film takes several minutes to render; the AI shows it once, together with the script, the cast and the sets, and that is the only yes before the film is made. And an Instagram post that promises a guide for a comment is held until the rule behind it is on: `save_value_package` for a planned post holds it again, and `update_scheduled_post` with `automaticPosting:true` lets it go.
- A post whose time passed while it was held gets a new time before it is switched on. Otherwise it never goes out: the sender skips it as `catch_up_consent_required`, and the Calendar asks for a future time.

Frontend **Formats** edits these fields and recipes without code. A project format cannot point to another project's kit. Tenant-wide formats cannot point to a project-private kit. Archive preserves existing handoffs and their captured format revision.

## Finished-post handoff

Extend `create_imported_media_package` with this additive organised form:

```json
{
  "idempotencyKey": "my-first-finished-post-v1",
  "projectId": "PROJECT_ID_FROM_LIST",
  "formatId": "format_animated-explainer",
  "title": "A useful feature, explained",
  "description": "An animated explanation of the feature. Built from an editable local source kit.",
  "media": [
    {"assetId": "PRIVATE_FINAL_VIDEO_ID", "role": "final"},
    {"assetId": "PRIVATE_TRANSCRIPT_JSON_ID", "role": "transcript"}
  ],
  "captions": {
    "youtube": {"caption": "The finished description", "hashtags": "#example", "assetIds": ["PRIVATE_FINAL_VIDEO_ID"]}
  },
  "suggestedDestinations": [{"platform": "youtube", "accountId": "OWNED_YOUTUBE_ACCOUNT_ID"}],
  "sourceBundleAssetId": "PRIVATE_SOURCE_ZIP_ID",
  "provenance": {
    "toolsUsed": ["Blender", "FFmpeg"],
    "aiGeneratedMedia": true,
    "syntheticVoice": true,
    "illustrativeInterface": true
  },
  "libraryItems": [{"itemId": "OWNED_LIBRARY_ITEM_ID", "version": 1}]
}
```

Upload files first with `upload_local_asset`; use returned IDs. Omit absent optional source/library/destination fields. `media[].role` = `final|captions|transcript|reference`. Platform captions use `instagram|facebook|threads|x|linkedin|youtube|tiktok`; each has one shared caption and an exact ordered `assetIds[]` drawn from final media. Multiple IDs mean ordered images, never separate posts or a slideshow. Text formats can use an empty media list; PDFs are finished resources, not publishable Instagram videos. A resource package needs a separate supported post/value workflow before publication. Platform eligibility is validated by the existing calendar flow, not promised by a format.

Readback:

```text
list_imported_media_packages {projectId?, formatId?, reviewStatus?, cursor?, limit?}
get_imported_media_package {id: "RETURNED_PRODUCTION_ID"}
```

Routes: GET/POST `/api/imported-media-packages`, GET `/api/imported-media-packages/:id`. Existing connector POST `/api/connector/imported-media-packages` remains the importer. Exact package/library reads also return `files[]` with ID, title, contentType, sizeBytes, unavailable status and short-lived private downloadUrl/previewUrl/expiresAt. Treat URLs as private capabilities; never publish or log them. Archived/missing files remain explicitly unavailable. New reads return `production`/`productions`, `revision`, captured format revision, media roles, captions/order, source bundle, `provenance.submittedBy`, and `libraryItems` versions. Existing `get_production` exposes `job.handoff`; production lists expose `handoff`; existing variant reads retain ordered IDs/provenance in `metadata`.

Legacy `verticalAssetId` + `landscapeAssetId` + optional `captionAssetId`, brand and caption fields still use their existing paired-video contract. They do not acquire a project or change historic media/approvals implicitly. New organised imports require an explicit owned project and format and never default to a customer's brand.

Frontend **Ready for review** groups/filter-selects by project/format and review status. Open a post to inspect media, source/transcript files, per-platform captions and how it was made. A human can PUT title/description/captions/reviewStatus with revision and idempotency. Captions update the same draft variants atomically. Once a schedule references a package, caption edits must use Calendar instead; the review endpoint refuses to change approval-bound content. Agents can submit/read but cannot review-edit, schedule, approve or publish **through the handoff path**. Existing separately authorized scheduling tools keep their existing rules.

**Open calendar composer** is a human-only UI action. It carries the package title, exact platform caption/order and suggested owned account into the existing composer. It creates nothing until the human saves; all existing platform, consent, approval and creator-review gates apply. PDF resources cannot use that action as media. Multi-image conversion currently uses the existing native Instagram path only. Referencing an organised carousel production/variant without explicit ordered assetIds is blocked by schedule input validation, so it never silently becomes a cover-only post. Explicit AI/synthetic flags are preserved in variant provenance and prefill applicable YouTube/TikTok disclosure controls for human review; this does not claim universal disclosure support or provider acceptance. `illustrativeInterface` stays provenance, not an invented provider field. No publishing-runner change is made.

## Creative library

Frontend **Library** has Cast / Sets / Elements / Styles / Sound / Kits tabs, project filter, private thumbnails, editable usage notes, version history and used-in links.

MCP:
- `list_creative_library_items {projectId?, kind?, status?, cursor?, limit?}`.
- `get_creative_library_item {id, version?}`.
- `create_creative_library_item {idempotencyKey, data}`.
- `update_creative_library_item {id, idempotencyKey, expectedRevision, data}`.
- `archive_creative_library_item {id, idempotencyKey, expectedRevision}`.
- `attach_creative_library_files {id, idempotencyKey, expectedRevision, assetIds[]}` (append; use update to remove associations).
- `list_creative_library_versions {id, cursor?, limit?}`.
- `list_creative_library_usage {id, cursor?, limit?}`.

Routes `/api/creative-library`, `/:id`, `/:id/archive`, `/:id/files`, `/:id/versions`, `/:id/used-in` with the same connector prefix. `data`: `projectId`, `kind` (`character|setting|element|style|sound|motion_kit`), `name`, `description`, `tags[]`, `assetIds[]`, `usageNotes` Markdown, optional `canonicalCharacter`, `realPerson`, `status`. Project, kind, canonical identity and real-person designation are immutable; create a separate item for a different identity.

Private file limits: PNG/JPEG/WebP ≤25 MiB; supported MP3/WAV/OGG/M4A/FLAC ≤100 MiB; ZIP/GLB/GLTF/BLEND ≤512 MiB. Opaque `.blend`/`.glb` uploads must have the appropriate original filename. No arbitrary HTML, SVG or executable preview. Upload/render locally; attaching a file never runs it on the server.

Cast's optional `canonicalCharacter` is the **existing exact `canonicalCharacters` asset metadata key**, not another naming system. Attached cast files must already have that key; the handoff's final/reference media must carry it when declaring use of that cast. Use only characters actually present. No automatic relabelling/routing changes occur. Each usage links a package to the explicitly supplied immutable item version; later edits/archive preserve historical sources and receipts.

Real-person characters require a **human tenant owner's rights attestation**, via the frontend checkbox (`likenessAttested:true` on human creation). Agents cannot attest, spoof owner authority or expose the likeness as a cross-tenant template. An agent can prepare the private files/notes, then ask the owner to register that character. Attestation is a rights statement, not identity verification. No public template/export-to-other-tenant route is provided.

Do not automatically upload `/output/itsends-claude-explainer/`. Its README identifies a procedural Python/Pillow/NumPy/FFmpeg kit, with an editable ZIP; no Blender execution is required by this library. After release, the owner may ask an agent to inspect its README, upload its private source kit and register an appropriate library item.

## Work board and attribution

MCP `list_work_items`, `get_work_item`, `create_work_item`, `claim_work_item`, `update_work_item`. Routes GET/POST `/api/creative-work-items`, GET/PUT `/:id`, POST `/:id/claim`; connector prefix supported. `data`: `projectId`, `title`, `brief`, `status` (`todo|doing|review|done`), optional `packageId` in the same project. Claims use `leaseMinutes` 5–120 (default 30), revision and idempotency. Another agent cannot take a live claim; a human may pass `takeover:true`. Expiry is assessed using server time; no extra cron is needed. A claim is advisory and does not block unrelated content work or start an executor. Done clears it. Save handoff notes through `append_content_project_memory`, not a competing memory system.

Every new record/read includes authenticated `createdBy`/`updatedBy`, revisions and dates. UI shows author and revision; work items show claim owner/expiry. New schedule drafts record the actual creating actor; reads resolve older attribution from audit where possible. Attribution is not approval authority.

## Character motion / Movie set source update — 2026-11-05T02:20:21+00:00

The companion gains a free local character-motion kit and shared clip/film captions; Movie set organizes the existing private Library by project, and Assets separates source files from finished work. Optional structured cast/set/voice/camera metadata, q/tag search and explicit stylised-self classification preserve existing scopes, revisions and immutable real-person rights boundaries. Formats can reference the bundled runtime without linking a private project kit across projects. Rendering is local; the server never executes kits. The default-format SQL remains prepared/unapplied. See [current contracts, setup, privacy and acceptance](CHARACTER_MOTION_VIDEOS.md) and [Movie set data/UI flow](MOVIE_SET.md).
