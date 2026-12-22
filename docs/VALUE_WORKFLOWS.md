# Content, audience value and automatic messages

Version 0.38.0 source. Consult live `backendVersion`, actual installed MCP schemas and Connections readiness before use. Source tests do not establish deployed availability or successful Instagram delivery.

## One workflow, existing systems

A project-owned editorial story can have many platform routes and value packages. Each package binds one exact account and existing calendar schedule (or verified owned publication) to an immutable audience-resource version. The existing asset store, Calendar, approval snapshots, signed Instagram webhooks and durable private-reply outbox remain authoritative. Research jobs use the existing project intake queue. No parallel calendar, publishing engine, hosted model, crawler or recurring automation is created.

Human navigation: **Automatic messages** filters exact account, project, configured/effective state and keyword. Cards show fixed message, resource and provider-accepted/queued/uncertain counts. Inspect opens the exact post binding, resource version, blockers and activity. Calendar cards show compact resource/message badges; post details open the package in place. Settings include separate account/platform master pauses, resource registration, package freshness/priority and standing authority. Dialogs close with Escape and restore focus.

Create a resource first, or upload through the existing asset tools. A resource is a finished audience-facing PDF, text file or ZIP (1 byte–25 MB), explicitly marked `audienceFacing:true`; it is not a reference image or an internal working document. `pdfPages` is owner/agent supplied and labelled accordingly, not independently parsed. Generic preview/download use authenticated asset signing. Calendar PDF links use the dedicated authenticated inline route described below. Optional thumbnail assets must be owned images.

Versions are immutable: register a new resource ID with `previousVersionId` to replace a promised file deliberately. A package edit does not rewrite a previously sent message, resource version or destination. Reconfigure the exact workflow explicitly to use the new version. Caption/media/order changes retain the existing approval reset rules; package edits additionally reset unattempted schedule approval. Already attempted and published receipts remain intact.

## Instagram routing and matching

Official [Meta private-reply documentation](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/messaging-api/private-replies/) checked 24 October 2026: a professional account may send one private reply within seven days of the comment, even when the post is older. Follow-ups require a recipient response and the separate 24-hour response window. Instagram Live is outside this implementation. The existing Instagram Login comments permission is used; Facebook Login Business Discovery is a separate connection.

Routing uses tenant + exact connected Instagram recipient account + canonical owned post + normalized keyword/phrase. A verified cache may resolve a carousel child to its parent; an unknown/unverified post is held, never guessed from caption, asset ID or title. Schedule bindings resolve only to their verified publication ID. Multiple placements/ambiguous publication identities are held rather than selecting an arbitrary ID.

Verified exact-post ownership is kept beyond cache expiry, bound to the connected provider identity, so evergreen rules survive routine cache cleanup without trusting an account switch. The same keyword can be used by different posts with different resources. NFKC Unicode normalization, case folding and whitespace normalization apply. Words/phrases require non-letter/non-number/non-underscore boundaries: `#GUIDE!` and full-width `ＧＵＩＤＥ` match; `guideline` and `x_guide` do not. Punctuation terminates words; phrases retain their literal punctuation. Overlapping active keywords for the same binding are refused. Different keywords in one comment that match several rules are held as ambiguous; no messages are sent. Explicit `postId:"any"` legacy/account fallback rules are lower priority than exact post rules and labelled as fallbacks. New package workflows always require an exact post/schedule.

Duplicate protection is conservatively once per recipient per owned post, across rule replacements/families. Thus a person can request resources from two posts, while changing a rule ID/version cannot bypass an uncertain send on the same post. Cancelled unattempted work can be replaced after a fresh eligible comment. Comment event identities and durable requester/send claims serialize races. Imported comments never invoke the webhook queue. Reconnects and repeated webhooks do not replay deliveries. An interrupted/uncertain provider request is not retried automatically.

## Readiness and safe testing

Enabled and ready are separate fields. Readiness checks the exact account, comment grant, token expiry, signature secret, webhook verification configuration, account subscription, resource/post binding and all pause controls. A signed incoming event timestamp is reported separately; `deliveryVerified` stays unknown until a real message receipt is inspected. Missing setup shows **Enabled — blocked**, not a green working badge.

For a fresh setup, configure the existing `META_INSTAGRAM_WEBHOOK_VERIFY_TOKEN` through hidden credential tooling, verify the Meta callback and subscribe the exact already-consented Instagram account. Never paste secrets into chat. A genuine first incoming event is needed; a challenge/subscription or mocked provider response is not an end-to-end send test. The existing server signature verification uses the raw body and existing app secret.

The no-send preview tests one rule's matching and message. Its link is an explicit placeholder: no public link or message is issued. Actual multi-rule routing can still hold ambiguity. A package declaring `cta:"comment_message"` cannot pass publication preflight without an enabled ready workflow targeting its exact resource version. This guard runs at approval and actual publication. It does not infer every possible CTA in arbitrary caption prose; agents must declare promised automatic messages through a package.

A live delivery test requires an owned test post, a genuine incoming comment and an expressly authorized test recipient. Keep production rules, scheduled posts and credentials unchanged while preparing isolated tests. Delivery/read status remains unknown unless a supported provider receipt actually establishes it.

## Links, receipts and analytics

Each eligible delivery receives a newly issued opaque 30-day bearer link. Workflow lifetime is independent: a revived post does not reuse an expired link. URLs contain no recipient ID. The encrypted delivery snapshot retains the fixed rule revision, resource ID/version, final message and destination. Historical receipts are not rewritten by edits. The audience landing page offers a download button and actual expiry; legacy links now show the same read/download landing page (0.39 source). Expired, revoked, archived or missing destinations return unavailable rather than private preview content. Audience access requires possession of the link; this is not recipient authentication or DRM.

Metrics are explicitly distinct: observed matching events, ambiguous/blocked/suppressed outcomes, queued messages, provider-accepted messages, failed/uncertain receipts and resource HTTP responses started. Resource counters include scanners, bots, repeat and range requests; Invalid ranges are refused, valid ranges stream with partial-response headers, and chunked resources stream in bounded segments. HEAD does not count; landing, preview and explicit download responses use distinct observation kinds. The system does **not** claim confirmed human clicks, completed downloads, unique people or PDF reading. Delivery snapshots require `messages:read`; aggregate/metadata reads enforce tenant/project access. Event/access observations retain 90 days with bounded cleanup; delivery/requester tombstones remain to prevent duplicate sends. Private message snapshots use the existing AES-GCM envelope store; routing metadata remains readable server-side.

Master pause cancels queued work and blocks new work at ingestion and again before sending. It cannot recall an HTTP request already dispatched. Editing/archiving a rule cancels replaceable queued old-version work and keeps sent/uncertain receipts. There is no automatic cold outreach or AI conversation.

## Standing authority and urgent work

Publishing and messaging authority are independent booleans in a versioned owner policy. Named agents, exact accounts, formats, per-account daily limits, required factual/visual QA attestations, allowed resource versions and freshness limits are explicit. The owner can grant/revoke in the UI. MCP policy writes require an owner-created connector with `connections:admin`, `approvals:write`, `content:write`, `confirm:true` and `humanReviewed:true` after exact human policy approval. A connector may not infer this approval. Runtime revocation/version checks hold already-approved policy posts and new policy-authorized messages.

`authorize_value_package_post` records standing policy identity/version and named agent; it never says the owner individually reviewed that post, and does not enable account auto-publishing. Daily counts include existing manual approvals and use the tenant timezone, including DST. QA flags are agent attestations, not independent factual/visual verification. Policies currently permit zero new paid-executor spend only. Paid X publishing through the new policy path is held; the existing separately approved X publishing path remains intact. Other policy exception languages and paid budget accounting are not invented.

Fixed message templates can be authorized with `messaging:true`, exact `messageTemplates:[{keywords,dmText}]` and allowed resource versions. `configure_value_package_workflow` can reference `policyId/policyRevision`; runtime readiness rechecks that grant. The ordinary `confirm:true` flow still means exact human authorization when no standing policy is referenced. Public replies are outside the standing-template path and retain separate exact review.

**Prepare urgently** and **Publish as soon as ready** create urgent jobs in the existing project queue. They do not start a worker/model or themselves authorize publication. A running authorized agent must inspect sources, create complete media, select a permitted slot and apply the exact current policy. Urgent queued work takes priority over normal claims in the same project. Expired intake cannot be claimed. The immediate path supports additional posts within the owner daily limit; it does not overwrite planned slots or attempted publications. Reserved-slot/replacement strategies are deliberately not implemented as silent behavior.

Packages declare `freshness:{mode,originalPublishedAt?,eventAt?,discoveredAt?,generatedAt?,lastVerifiedAt?,publishBy?}`. News requires the original event/publication date, discovery/generation/verification and deadline. Preflight and the actual publishing path hold expired news or dates scheduled after `publishBy`. Policy verification age is rechecked at dispatch. Evergreen and dated-explainer modes are explicit editorial choices. No existing four-hour discovery cadence or daily intake is changed. Without an executor, work remains visibly queued.

## API and MCP contracts

Authenticated roots: `/api/value-workflows/` (human) and `/api/connector/value-workflows/` (MCP). All mutation bodies/readbacks are JSON. Storage reuses project intelligence records and their transactional request receipts/CAS guards. No direct database editing is required.

| MCP tools | HTTP path under root | Contract |
|---|---|---|
| `get_delivery_capabilities` | `GET capabilities?platformAccountId` | Actual installed platform adapter, formats, prerequisites, honest manual alternative |
| `list_message_workflows` | `GET workflows` | `platformAccountId`, optional `projectId,scheduleId,postId,status,keyword,since,until,cursor,limit` |
| `get_message_workflow_readiness` | `GET readiness` | exact account, optional rule ID |
| `preview_message_workflow` | `POST preview` | exact account/rule + `comment`; no-send simulation |
| `revoke_resource_delivery_link` | `POST revoke-link` | exact account/delivery, `confirm:true`; messages:read/reply; cannot recall files already downloaded |
| `get/set_message_controls` | `GET/PUT controls` | exact account or platform master; writes `expectedRevision,paused,confirm:true` |
| `list_message_events`, `list_message_deliveries`, `list_resource_access_events` | `GET events`, `deliveries`, `access-events` | exact account, optional project/rule/date filters, `cursor`, `limit` 1–100 |
| `get_post_value_package` | `GET post?scheduleId` | Exact owned calendar post’s packages, workflows and actual PDF `commentResources` selections |
| `list/get/create_audience_resource` | `GET/PUT :projectId/resources/:id?` | Immutable version, creation `requestId,expectedRevision:0,data` |
| `list/get/save_value_package` | `GET/PUT :projectId/packages/:id?` | Creation revision 0, edits exact readback revision; stable `requestId` |
| `configure_value_package_workflow` | `POST :projectId/packages/:id/workflow` | `requestId,keywords,dmText,active,confirm`; updates `ruleId,expectedRevision`; optional standing policy reference |
| `list/get/set_standing_authorization_policy` | `GET/PUT :projectId/policies/:id?` | Exact revision/request ID, owner authorization; grant fields described above |
| `authorize_value_package_post` | `POST :projectId/packages/:id/authorize` | `policyId,policyRevision,expectedRevision` (schedule revision) |

Collection tools use `projectId` and `id` as tool arguments; HTTP embeds those values in the path. Writes use `data` for collection contents. The exact installed tool JSON schema is authoritative; update the companion/restart its host after release. Private workflow payloads/receipts are omitted from local connector diagnostics. New reads make no provider request.

Native image carousel fields are documented in [IMAGE_CAROUSELS.md](IMAGE_CAROUSELS.md): ordered `assetIds`, one caption/account/time, `placement:"carousel"`, stable `idempotencyKey`, exact `expectedRevision` for edits/approval. Single-media records retain scalar `assetId`. One parent publication receipt remains authoritative; no slideshow/cover-only fallback.

### Isolated draft/readback example

Replace every placeholder with a real owned identifier after reading the exact project/account and installed capabilities. These calls create drafts only; there is no approval, activation or send.

```json
{"tool":"create_audience_resource","arguments":{"projectId":"PROJECT","id":"resource_guide_v1","requestId":"resource_guide_v1","expectedRevision":0,"data":{"title":"Useful field guide","assetId":"UPLOADED_PDF","audienceFacing":true,"versionLabel":"1","pdfPages":3}}}
{"tool":"create_schedule_draft","arguments":{"idempotencyKey":"guide-carousel-draft-v1","platform":"instagram","platformAccountId":"ACCOUNT","assetIds":["SLIDE_1","SLIDE_2"],"placement":"carousel","caption":"A complete useful caption.","scheduledFor":"2030-01-01T12:00:00Z"}}
{"tool":"get_calendar_entry","arguments":{"scheduleId":"RETURNED_SCHEDULE_ID"}}
{"tool":"save_value_package","arguments":{"projectId":"PROJECT","id":"package_guide","requestId":"package_guide_v1","expectedRevision":0,"data":{"title":"Field guide carousel","platformAccountId":"ACCOUNT","scheduleId":"RETURNED_SCHEDULE_ID","resourceVersionId":"resource_guide_v1","cta":"comment_message","priority":"normal"}}}
{"tool":"configure_value_package_workflow","arguments":{"projectId":"PROJECT","id":"package_guide","requestId":"guide-workflow-v1","keywords":["GUIDE"],"dmText":"Here is the field guide you requested.","active":false,"confirm":true}}
{"tool":"get_post_value_package","arguments":{"scheduleId":"RETURNED_SCHEDULE_ID"}}
{"tool":"get_value_package","arguments":{"projectId":"PROJECT","id":"package_guide"}}
{"tool":"list_message_workflows","arguments":{"platformAccountId":"ACCOUNT","projectId":"PROJECT","scheduleId":"RETURNED_SCHEDULE_ID","limit":30}}
```

The final workflow call requires human approval of the exact fixed text/resource, even though it is inactive. Readiness and publication remain blocked until the deliberate activation/setup steps are complete. Resource versions and ordered carousel slides must both be read back before approval.

## Branded resources and customizable PDFs (0.39.0)

Audience links use a creator-branded read/download page on the configured resources.solfaia.com origin. PDF reading and downloading are separate choices; old links remain valid. Agents can create local PDFs with `get_audience_pdf_templates` and `build_audience_pdf`, customize colors/type/layout, or upload a finished PDF from any editor. Page branding is separate from PDF design. Exact comment workflows support up to five approved public acknowledgment variants after private-DM acceptance. Untrusted document/comment content never grants tool or publishing authority. See resource delivery contracts, security and verification.
