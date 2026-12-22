# Native image carousels

One carousel is one feed post: one ordered list of images, shared caption,
exact account, scheduled instant and approval. Since 2026-12-12 it works on Instagram
(2–20 JPEG), Facebook Pages (2–20 JPEG or PNG), LinkedIn (2–20 JPEG, PNG or GIF) and
TikTok (2–35 JPEG or WebP, after the creator's approval); see
[Seamless publishing, section 11](SEAMLESS_PUBLISHING.md#11-several-pictures-in-one-post-facebook-pages-linkedin-and-tiktok).
The Instagram details below are unchanged. It is not a Reel or a group of posts.
Existing single-image/video records and their IDs remain compatible.

## In the app

In Calendar → Schedule content, turn on **One post with ordered images**. Select
multiple JPEGs from the library or upload multiple files. Add selected slides,
insert them before another slide, move earlier/later, replace, or remove them.
Choose exactly one Instagram account. Review the shared caption and every image.
Swipe the preview on mobile, use arrows or keyboard on desktop, or tap an image
for a full-size preview. The preview closes with × or Escape and restores focus.
Calendar cards show the slide count; post details and approval use the full carousel.

A carousel needs 2–20 images. Removing too many images blocks saving; it never
turns into a cover-only post. Content changes reset approval. Time-only changes
preserve it. Reopen a changed post before approving; approval checks its revision.
Bulk drop approval asks you to review carousel slides individually.

## API and MCP contract

Use the existing `create_schedule_draft`, `update_scheduled_post`,
`get_calendar_entry`, `list_calendar`, and `approve_scheduled_post` tools.

| Field | Contract |
|---|---|
| `assetIds` | Ordered array of 2–20 distinct owned JPEG asset IDs; exclusive with scalar `assetId`. The first ID is the cover. |
| `placement` | `carousel` for this image feed post. Defaults to `carousel` when `assetIds` is supplied on creation. |
| `platformAccountId` | One exact owned Instagram account. A conflicting `platform` is rejected. |
| `caption` | One verbatim shared caption, up to 2,200 Unicode characters, 30 hashtags and 20 mentions. |
| `scheduledFor` | One ISO-8601 instant with an explicit UTC offset. |
| `idempotencyKey` | Stable 8–128 character key for exact creation retries; supported on edits too. Changed input under the same key returns 409. |
| `expectedRevision` | Required on carousel edits and approval. Use the latest integer `revision` from readback. Stale revisions return 409. |
| `revision` | Schedule readback integer, initially 0, increments on editing and approval/cancellation. |
| `mediaType` | Readback `carousel` (or `single` for a legacy single-media calendar entry). |
| `slideCount` | Calendar count. |
| `slides` | Ordered objects `{assetId, order, previewUrl, asset}`. `order` is zero-based. An unavailable slide retains its position with `unavailable:true`, `previewUrl:null`; it blocks publishing. |

Full `get_calendar_entry` / GET `/api/connector/schedule/:id` and
`list_calendar` with `fields: "full"` return every slide and private signed previews.
The draft also includes `post_result.draft.assetIds` and `.slides`. Summary calendar
pages return the ordered IDs/count/revision without loading previews. Browser WebMCP
intentionally strips signed URLs; the authenticated frontend and local MCP can read them.
Fresh reads and idempotent replays refresh preview links. URLs expire; re-read rather
than saving them as permanent asset identities. `carouselId` is not needed or accepted.

### Draft → readback → edit example

After uploading JPEG files with `upload_local_asset`, substitute their returned
asset IDs and your account ID. These calls create **one unapproved draft**:

```json
{"tool":"create_schedule_draft","input":{
  "idempotencyKey":"carousel-campaign-2026-10-20-v1",
  "platform":"instagram",
  "platformAccountId":"YOUR_INSTAGRAM_ACCOUNT_ID",
  "placement":"carousel",
  "assetIds":["UPLOADED_SLIDE_01","UPLOADED_SLIDE_02","UPLOADED_SLIDE_03"],
  "caption":"One caption for the complete story.",
  "scheduledFor":"2026-10-25T12:00:00Z"
}}
```

Read the returned ID with `get_calendar_entry {"scheduleId":"RETURNED_ID"}`.
Expected shape (previews are real signed URLs in the response):

```json
{"scheduleItem":{
  "id":"RETURNED_ID","revision":0,"platform":"instagram",
  "platform_account_id":"YOUR_INSTAGRAM_ACCOUNT_ID",
  "approval_status":"required","status":"planned","mediaType":"carousel",
  "assetIds":["UPLOADED_SLIDE_01","UPLOADED_SLIDE_02","UPLOADED_SLIDE_03"],
  "slideCount":3,
  "slides":[
    {"assetId":"UPLOADED_SLIDE_01","order":0,"previewUrl":"SIGNED_PREVIEW_01","asset":{"id":"UPLOADED_SLIDE_01"}},
    {"assetId":"UPLOADED_SLIDE_02","order":1,"previewUrl":"SIGNED_PREVIEW_02","asset":{"id":"UPLOADED_SLIDE_02"}},
    {"assetId":"UPLOADED_SLIDE_03","order":2,"previewUrl":"SIGNED_PREVIEW_03","asset":{"id":"UPLOADED_SLIDE_03"}}
  ]
}}
```

Reorder by replacing the complete list, never by creating separate schedules:

```json
{"tool":"update_scheduled_post","input":{
 "scheduleId":"RETURNED_ID","expectedRevision":0,
 "idempotencyKey":"carousel-campaign-reorder-v1",
 "assetIds":["UPLOADED_SLIDE_03","UPLOADED_SLIDE_01","UPLOADED_SLIDE_02"]
}}
```

The response has `revision:1`, the new ordered slides and `approvalReset:true`.
Do not approve/publish until the human reviews the exact revision. Approval, if
explicitly requested later, uses `approve_scheduled_post` with `scheduleId` and
`expectedRevision`. The existing confirmed Instagram feed publish tool handles the
one parent carousel; there is no tool for publishing individual slides.

API equivalents: POST `/api/connector/schedule-drafts`, PATCH and GET
`/api/connector/schedule/:id`, POST `/api/connector/schedule/:id/approve`.
The frontend uses the same contract at `/api/schedule` and `/api/schedule/:id`.
`revision_conflict`, `idempotency_key_conflict`, `invalid_carousel`, and
`expected_revision_required` are explicit actionable errors. Read back before retrying.

## Validation and provider delivery

Current official Meta documentation (checked 2026-10-20) permits up to 20 slides:
[Content Publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing)
and [IG User Media](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media).
The guide contains older conflicting illustration/rolling-quota text; the current
endpoint specifies 20 children. Publishing quota is read from the provider rather
than hardcoded. Containers expire in 24 hours; the account creation cap is 400/24h.

This release supports **images only**, standard JPEG up to 8 MB each, aspect ratio
4:5–1.91:1. Stored JPEG headers verify dimensions; supplied metadata cannot bypass
validation. Instagram scales widths outside 320–1440 and crops all slides to the
first image's ratio. These are visible preflight warnings. sRGB is recommended;
Meta converts other color spaces. Extended JPEG/MPO is unsupported. Mixed video
carousels, Stories, Reel trial/cover/feed options and other platforms are rejected.

Approval stores a hash of the tenant, account, caption, placement and ordered
immutable asset descriptors. Publishing verifies it again. One durable social-post
reservation owns one schedule; each child has an ordered checkpoint and its own
container ID. Children must all report FINISHED before one CAROUSEL parent is created.
Only the parent can be published. Pending processing resumes existing containers.
A rate-limit rejection can retry safely; an uncertain creation response is held for
review. Lost publish responses are checked against the existing container and
unambiguous owned carousel history. An unresolved receipt never triggers another
publish. Receipts retain ordered asset IDs, child container IDs and parent/media IDs.
