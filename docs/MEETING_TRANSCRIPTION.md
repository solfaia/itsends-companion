# Meeting transcription (round 20)

itsends turns speech into text without recording, in three places:

- **Meetings:** the host taps **Transcribe** (a dictaphone key) in an interview room.
  - Both sides see a 3-2-1 countdown with the mascot and a microphone, then a teal "Transcribing" badge that stays on while it runs.
  - Any participant can turn it off.
- **Takes:** pressing Record also starts a transcript of that take (in a room and in solo studio takes), with no extra countdown. It ends when the take ends.
- **Voice notes:** the dictaphone on Knowledge → Meetings, Reactions and Demo. It shows a timer, a level meter and the last line, then **Stop and save**.

Everything lands in **Knowledge → Meetings**:
- search by keyword, with the matching lines highlighted;
- filter by meetings, voice notes or takes;
- a reader with Download (.md), Copy for your AI, Rename and Remove.

Agents use `list_meeting_transcripts`, `search_meeting_transcripts` and `get_meeting_transcript`.

Summary cards, ranked two-step search, meaning search and imports: see [MEETINGS_MEMORY.md](MEETINGS_MEMORY.md).

## Markdown format

Every transcript downloads as Markdown, ready to paste into an AI tool:
- a header with title, when, length, speakers, language, kind and ID;
- then `**[mm:ss] Speaker:** text`, with the same speaker's lines within 4 s merged.

## Edge cases (how they behave)

- **Transcribe first, then Record:**
  - The meeting transcript keeps running through the take.
  - The take is saved as usual (video and audio tracks, word-timed local transcript); the transcript covers the whole call.
- **Record first, then Transcribe:**
  - Record had started a take transcript. Transcribe turns that same transcript into the meeting transcript: no gap, same clock.
  - Both sides see the countdown, and it carries on after the take ends.
- **A muted mic** is not transcribed: the piece ends at once.
- **A device switch** is followed.
- **A dropped connection** retries pieces in order. Leaving flushes the last piece (up to 12 s).
- **A guest who joins later** is transcribed from their first piece.
- **The host leaves or ends the room:** the transcript ends and the emails go out once.
- **Nothing was said:** the transcript is deleted, and no email is sent.
