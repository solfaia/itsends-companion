# Seamless publishing: LinkedIn, TikTok, Threads and Facebook Pages

Branch `claude/seamless-publishing`.

The outcome: a person works with their AI through the MCP tools, prepares content, approves a batch and its times once, and itsends posts at those times without daily clicks.

Migration `0081_seamless_publishing.sql` (additive). Backend 0.56.0. Companion 0.71.0.

## 1. What changed, in short

| Area | Before | Now |
| --- | --- | --- |
| Facebook | No OAuth, no publisher; manual only | One sign-in, one or several Pages, each its own destination with its own encrypted token; text, photo, Reel and video; scheduled |
| TikTok | The scheduler refused TikTok; a five-minute human review before each manual send | The creator approves each post once (single or batch); it then goes out by itself at its time; settings are re-read right before the transfer; photo posts |
| Threads | Media required | Text-only posts too; renewal survives provider outages; Itsends callback prepared |
| LinkedIn | Text, image, video; reconnect flagged as an error 7 days before the end | Document posts (PDF, PPTX, DOCX); background renewal when LinkedIn issues a refresh token, otherwise a one-tap "renew soon" from 14 days ahead; Itsends callback prepared |
| All connections | A transient refresh error marked an account "reconnect"; upkeep ran once a day | One renewal status per connection; outages never disconnect; upkeep runs hourly; early alerts by email (opt-in) |
| Scheduler | A post mid-upload could stall when no other planned post existed; a 6-minute gap dropped due posts | In-flight posts are always carried to the end; posts due within the last 30 minutes still go out after a gap; "blocked" holds instead of failing |

## 3. Facebook Pages

**Sign-in.** `POST /api/social/oauth/facebook/start {platformAccountId, manage?, rerequest?}` returns Facebook's dialog address (`https://www.facebook.com/v27.0/dialog/oauth`) with exactly `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`. The callback exchanges the code, upgrades to a long-lived sign-in token, checks `/me/permissions` (a declined permission ends with `facebook_permissions_missing` and nothing stored), and reads `/me/accounts`. The personal sign-in token is never stored.

**Zero extra clicks when the choice is clear.** Exactly one shared Page, or a known Page being reconnected, connects in the callback. Otherwise the transaction goes to `awaiting_selection` for 30 minutes with the grant encrypted inside it.

**Selection.** `GET …/facebook/transactions/:id/pages` lists Pages without tokens (`canPublish`, `connected`, account). `POST …/select {pageIds, confirm:true, assignments?}` connects any number of Pages in one atomic batch. The first new Page takes the slot the sign-in started from; each further Page gets its own row `acct_fbpage_<sha256(tenant, pageId)>`, so a Page can never exist twice. A Page can be assigned to another account (`brandGroup`) or start a new one (`newAccountLabel`). Repeating the call after a lost reply returns the same result. Every already-connected Page present in the grant is renewed by the same sign-in.

**Credentials.** One row per Page in `social_connection_credentials` (provider `facebook`), envelope-encrypted with the Page's own account and credential id in the authenticated data. `token_expires_at` is NULL: Page tokens from a long-lived sign-in have no expiry date. `verified_at` records the last successful check.

**Health.** `verifyFacebookPages` (hourly upkeep, each Page at most once per 20 hours) reads the Page with its token. A clear refusal (Graph code 190, 102, 10, 200–299) marks the credential `reauthorization_required` and the account `attention_required`; a timeout or outage changes nothing. The publisher does the same when Facebook refuses a post.

**Publishing.** Text → `/{page}/feed`. Photo → `/{page}/photos` with a signed first-party address. Vertical video of 3–90 s → Reel: `video_reels` start, hosted-file transfer to `rupload.facebook.com` (`file_url` header), `video_reels` finish with `video_state=PUBLISHED`, then status polling until Facebook reports it published. Other video → `graph-video.facebook.com/{page}/videos` with `file_url`, then polling. Tokens travel in the Authorization header, never in an address.

**Never twice.** The one request that makes a post public is claimed in the database first (`publishRequestedAt`). If its reply is lost the post is held as `facebook_post_confirmation_required`. Recovery (`retry_failed_publish`) reads `/{page}/published_posts` since the request: one match is adopted as the receipt; no match re-arms the post; several matches stay held.

**Access.** Without Meta App Review (Advanced Access for the three permissions) and business verification, only people with a role on the Meta app can connect Pages.

## 4. TikTok: scheduling and the required UX

**Flow.** An assistant (or the person) creates TikTok drafts with caption, media and time. A tool's approval never arms TikTok (`needsCreatorReview`). Calendar shows "Review TikTok posts" with the number waiting; the link `…/app?review=tiktok#calendar` (returned as `reviewUrl`) opens the same screen. For each post the creator sees the exact media, edits the caption, chooses, and presses Approve. `POST /api/schedule/:id/tiktok-review {confirm, musicUsageConfirmed, brandedContentConfirmed?, expectedRevision, mode:'schedule'|'now', caption, videoOptions}` then, in one transaction: validates the choices against TikTok's creator info read at that moment, writes caption and choices into the draft, approves it, authorizes the unattended transfer for that one post, and stores the review with its fingerprint (account, time, caption, media, choices), its mode and the consent given. Human sessions only.

**At the planned time** the scheduler requires a `scheduled` review with a matching fingerprint, reads TikTok's creator info again, validates the choices again, and only then starts the transfer. If the settings no longer allow the choices, or TikTok names a refusal at the transfer request, nothing was sent: the empty attempt is removed, the post returns to `planned` with `auto_publish_state='blocked'` and the reason, an alert is raised, and (when the choices are the cause) the review is withdrawn so the creator is asked again. A posting cap is retried an hour later with the approval kept. An unnamed failure after the request left is never repeated (`attention_required`).

**Batch.** The stage walks the waiting posts. "Use these choices for the next N posts" carries the creator's own choices forward; each following post opens with them filled in, can still be changed, and is confirmed with one tap after its preview loaded. Without that action every post starts empty.

**Photo posts.** One JPEG or WebP through `/v2/post/publish/content/init/` (`media_type=PHOTO`, `post_mode=DIRECT_POST`, fetched from the verified origin). Duet and Stitch do not exist for photos; only comments are offered.

## 5. Threads

Text-only posts use a `TEXT` container (`createThreadsMediaContainer` with `text/plain`), so no media address is created. OAuth, long-lived exchange, 30-day renewal and publishing already existed and are unchanged. New: `META_THREADS_ITSENDS_CALLBACK_ENABLED`, and the renewal fix in section 7. Meta keeps a permission grant for 90 days and extends it on renewal only for public profiles, so a private profile may be asked to reconnect; that is Meta's rule and cannot be tested without a real account.

## 6. LinkedIn

**Documents.** `src/linkedin-documents.js`, `src/linkedin-publishing.js`. A PDF, PPTX, DOCX, PPT or DOC asset is uploaded through `documents?action=initializeUpload` in one request, polled at `documents/{urn}` until `AVAILABLE`, then posted with `content.media {id, title}`. The public title is the draft's `documentTitle` (settable through the API and MCP; changing it resets approval) or, failing that, a cleaned file title. itsends accepts documents up to 25 MB because the upload is one request; LinkedIn's own limit is 100 MB and 300 pages.

**Renewal.** Access lasts about 60 days. If LinkedIn's sign-in reply contains a refresh token (approved partner apps only), `refreshLinkedinCredential` renews in the background from 14 days before the end. Otherwise the connection shows "Renew soon" from 14 days ahead; one tap re-runs the sign-in, which LinkedIn completes without a consent screen while the member is signed in and the token has not expired.

## 7. Connections that keep working

- **One renewal status** (`connectionRenewal` in `src/publishing-health.js`) on every connection, in `list_social_connections`, `/api/publishing-health` and the Connections page: `mode` automatic, reconnect or none; `state` ok, renew_soon or reconnect; `daysLeft`; a plain `message`.
- **Token lifetimes followed, not assumed.** Expiry always comes from the provider's reply.

| Platform | Access | Renewal | When the person is needed |
| --- | --- | --- | --- |
| Instagram | 60 days | Background, every 30 days | Only if Meta refuses |
| Threads | 60 days | Background, every 30 days | Only if Meta refuses (private profiles: possibly after 90 days) |
| Facebook Page | No expiry date | Daily verification | When Facebook withdraws access |
| TikTok | As returned (`expires_in`) | Background; the refresh token rotates and its own end (`refresh_expires_in`) is stored in `renewal_expires_at` | 14 days before the refresh token ends, or if TikTok refuses |
| YouTube | About 1 hour | Background | Only if Google refuses |
| X | About 2 hours | On use | Only if X refuses |
| LinkedIn | 60 days | Background with a refresh token; otherwise one tap | From 14 days before the end |

- **Outages never disconnect.** A timeout, rate limit or 5xx during renewal leaves the working token in place and the next hourly run tries again (Instagram, Threads, TikTok, YouTube, LinkedIn). Only a clear refusal asks for a reconnect.
- **Upkeep hourly** (minute 17) instead of once a day.
- **Alerts.** `credential_attention` emails now also cover `reauthorization_required`, "renew soon" and an ending refresh token; they are queued once, sent through the existing outbox, and cancelled if the person renews first. Emails stay opt-in (Profile & settings). In-app the icon ring and the mascot say it without any setting.
- **Itsends callbacks.** `oauthCallbackUris` returns the original address and `https://itsends.app/api/oauth/<provider>/callback`. Both are accepted on return; the Itsends one is used for new sign-ins only when its flag is on. A sign-in started on one address is always redeemed with that same address.

## 11. Several pictures in one post: Facebook Pages, LinkedIn and TikTok

Branch `claude/carousel-posts`.

### What it does

The Instagram image-carousel draft model (`post_result_json.draft.assetIds`, ordered; one caption, one account, one time, one approval) now also works for Facebook Pages, LinkedIn and TikTok. A person or their AI creates the post with ordered `assetIds` (Calendar, `create_schedule_draft`, `update_scheduled_post`, the WebMCP tools); automatic posting is the default as for every other post; TikTok still needs the creator's own approval once.

| Platform | How it is posted | Limits enforced by itsends |
| --- | --- | --- |
| Instagram | Unchanged (children + `CAROUSEL` container) | 2–20, JPEG, 8 MB |
| Facebook Page | Each picture `POST /{page-id}/photos` with `url` and `published=false`; then one `POST /{page-id}/feed` with `message` and `attached_media[i]={"media_fbid":"…"}` | 2–20 (our own limit; Meta documents none), JPEG or PNG, 10 MB |
| LinkedIn | Each picture `initializeUpload` (Images API) and upload; wait until every image is `AVAILABLE`; then one `POST /rest/posts` with `content.multiImage.images[{id}]` | 2–20, JPEG, PNG or GIF, 10 MB (our own limit for one upload request), at most 36,152,320 pixels |
| TikTok | `POST /v2/post/publish/content/init/` with `media_type=PHOTO`, `source=PULL_FROM_URL`, `photo_images` (every picture in order, from the verified media domain) and `photo_cover_index=0` | 2–35, JPEG or WebP, 20 MB; a picture over 1080p gets a warning (TikTok may scale it) |

The first picture is the cover everywhere. Reordering, adding or removing pictures changes the approval fingerprint, so an approved post asks for approval again; a time-only change keeps it (as for Instagram). For TikTok the fingerprint (`videoFingerprint`) now includes the ordered pictures; single posts compute exactly the same fingerprint as before.

### Provider limits, checked against the official documentation (read 2026-12-12)

| Fact | Source |
| --- | --- |
| Facebook: unpublished photos via `/photos` with `published=false`; multi-photo Page post via `/feed` with `attached_media` and `media_fbid`; accepted types `.jpeg .bmp .png .gif .tiff`; up to 10 MB (PNG under 1 MB recommended); unpublished photos are removed after about 24 hours; no maximum photo count documented | developers.facebook.com/docs/graph-api/reference/page/photos/, /docs/graph-api/reference/page/feed/, /docs/pages-api/posts (no last-updated date shown) |
| LinkedIn MultiImage: 2 to 20 images; `content.multiImage.images[{id, altText}]`; JPG, GIF, PNG; fewer than 36,152,320 pixels; GIF up to 250 frames; API partners may create only non-sponsored multi-image posts; `Linkedin-Version` YYYYMM and `X-Restli-Protocol-Version: 2.0.0`; 201 with `x-restli-id` | learn.microsoft.com/linkedin/marketing/community-management/shares/multiimage-post-api (updated 2026-04-30), images-api (2026-06-24), posts-api (2026-05-13) |
| TikTok photo posts: `photo_images` up to 35 URLs, `photo_cover_index` required, `PULL_FROM_URL` only, JPEG or WebP, 20 MB each, at most 1080p, title up to 90 runes and description up to 4,000; no Duet or Stitch for photos; 6 requests per minute per user token; unaudited clients post `SELF_ONLY` only | developers.tiktok.com/doc/content-posting-api-reference-photo-post (last updated 2026-11-25), /doc/content-posting-api-media-transfer-guide (2026-11-26) |
| Instagram (unchanged): up to 20 items, JPEG | developers.facebook.com/docs/instagram-platform/content-publishing |

### Never twice

Only the one irreversible request per platform is guarded by the existing publish claim (`publishRequestedAt`): the Facebook `/feed` post, the LinkedIn `/rest/posts` call, the TikTok `content/init`. Everything before it is invisible to the audience and is checkpointed in `social_posts.metadata_json`:

- Facebook (`kind: 'album'`, stages `uploading` → `ready`): each uploaded photo id is saved with its time. A lost upload reply only means that picture is uploaded again; the orphan stays hidden and Meta deletes it. Photos older than 20 hours are uploaded again before the post, so none expire in between. A lost `/feed` reply is never repeated: recovery reads the Page first, as for single posts. Each invocation stops after 40 seconds and continues on the next tick.
- LinkedIn (`mediaKind: 'multiImage'`, stages `images` → `images_processing` → `ready`): image URNs are saved one by one; processing is polled (`PROCESSING_FAILED`, owner mismatch and a 30-minute timeout stop the post). A lost post reply holds the row for confirmation and is never resent.
- TikTok: the photo URLs are signed per picture; the publish id is saved before anything else and status is read from it.

That is why no new table or migration was needed: the reserved number **0083 is unused** and free for the next additive migration.

### Validation (same rules in preflight, create, update and publish)

`src/image-carousel.js` holds `CAROUSEL_RULES` and `carouselValidation` for all four platforms. New error codes: `carousel_platform_not_supported` (X, Threads, YouTube), `carousel_exact_account_required` (Facebook, LinkedIn, TikTok), `carousel_image_type_invalid`, `carousel_image_size_invalid`, `linkedin_image_pixel_limit`, `tiktok_interactions_not_available` (Duet or Stitch on a photo post); warnings `tiktok_photo_over_1080p`, `carousel_dimensions_unknown`. Instagram keeps its codes (`carousel_exact_instagram_account_required`, `carousel_jpeg_required`, …). Image sizes are read from the file header (`imageDimensions`: JPEG, PNG, GIF, WebP).

### People and agents

- Calendar → Schedule content → "One post with several pictures": JPEG, PNG, WebP and GIF can be added; a row of lights (one per platform) shows which ticked accounts can take these pictures and why not; the first picture carries a "Cover" badge; reorder and remove use drawn icons. Saving refuses an account that cannot take the pictures, with the reason. The edit form offers the same editor on the four platforms; the edit sheet hides Duet and Stitch for a TikTok photo post.
- TikTok review stage: a photo post shows every picture in a swipeable strip ("1 / 3 · Cover"); Approve stays off until all pictures have loaded.
- MCP: `create_schedule_draft` and `update_scheduled_post` take up to 35 `assetIds` with per-platform limits in the description; `get_social_overview` (Facebook, LinkedIn, TikTok summaries) returns `carousels` with the limits; the `publishing` tour, `AGENT_GUIDE.md`, `llms.txt`, Help ("Several pictures in one post") and the platform guides say the same.
