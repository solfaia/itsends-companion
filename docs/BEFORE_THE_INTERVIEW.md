# Before the interview

Added 2026-11-17 after the first real interview. Companion 0.61.0, guide topic `before-interview`.
The order an agent follows when a host plans a conversation. Every step is safe to repeat with the same
`requestId`; nothing here opens a camera, records, posts or sends without the person's explicit yes.

## 1. Plan the meeting and the episode

- `plan_interview_meeting` (title, `startsAt` with an offset, IANA `timeZone`).
- `create_podcast_episode` with `meetingId`, then `update_podcast_episode` with the guest:
  `guests: [{name, email, role: 'guest', profileId?}]`. The email is what the invitation uses.

## 2. Research the guest into their dossier

- `list_guest_profiles {query}` first: if the person is there, `get_guest_profile` gives their facts, handles and
  every past interview with them. A second interview starts here.
- `save_guest_profile` creates one (no `profileId`) or replaces it (`profileId` + `expectedRevision`). Facts:
  `{text, category, sourceUrl, sourceTitle, publishedAt}`. A fact with a primary source you actually read is
  `sourced`; anything else stays `needs_review`. Only the person marks `host_checked` (Knowledge → Guests →
  Mark checked). Keep fact ids when editing so checks stay.
- An Instagram post: `read_social_post_link {projectId, platformAccountId, url}`. It works for public
  Business/Creator accounts through the account's discovery connection and saves the post as a research source.
  When it answers `needs_screenshots`, ask the person for screenshots of the caption and every image, read them, and
  save what you learned (say it came from screenshots).
- Put the facts on the episode: `import_guest_profile_cards {episodeId, expectedRevision, requestId, profileId}`.
  Importing again updates the same cards; cards the host checked are kept.

## 3. Teleprompter cues

`set_meeting_cues {meetingId, requestId, cues: [{title, text, speed?}]}` — up to nine, in key order 1–9. They are
copied into the room's teleprompter when the host starts the meeting (and immediately if the room is already open).
`get_interview_meeting` shows them and `cuesCopiedAt`. After the room exists you can also use
`upsert_teleprompter_script` on the room's session.

## 4. Invite

1. `send_meeting_invitation {meetingId}` without `confirm` returns the preview: recipients (host account + guests
   with an email on the episode), the time in the meeting's zone, earlier sends.
2. Show it to the person. Only after they approve those exact people:
   `send_meeting_invitation {meetingId, requestId, confirm: true, recipients: [...], durationMinutes?}`.
3. Each person gets one email with the time, a join button and `conversation.ics`. The guest's link works before
   the room exists: their page waits and joins the room the host opens for this meeting.

`get_meeting_guest_link` returns the same stable link if the person wants to share it themselves (it is a join
credential: give it only to the guest). The app has the same as **Invite** on the conversation card.

## 5. After the call

The guest's browser records its own camera and microphone at full quality during each take (the guest can switch
this off in the lobby) and uploads it to the host. `list_guest_recordings {roomId}` shows it; it is an asset you can
use in the edit instead of the call video of the guest. Then follow the `after-recording` guide.
