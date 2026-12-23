# How files are organized: on the computer and in Knowledge

One rule for both places, so that a person or an AI that knows one also knows the other. Decided 22 Dec 2026.

## The rule

1. **Two places, two jobs.** The itsends folder on the computer holds the **files**. Knowledge and the Library hold what itsends **knows** about them: transcript, summary, people, search by meaning. Nothing is sorted twice.
2. **Folders say what kind of thing it is, nothing else.** Meetings, Demos, Reactions, Clips, Films. The kind of a recording never changes. A project, a topic or a tag can change, so these stay in itsends and are never a folder.
3. **Names start with the date and time,** then people or title. They sort by themselves in Finder, in Explorer and for an AI.
4. **One id connects both sides:** `takeId`. It is in the recording's folder name and in its `session.json`, on its transcript in Knowledge, and as `recordingId` on every clip made from it.
5. **Names are for people, ids are for programs.** When a title gets better in Knowledge, no folder is renamed. When a person renames or moves a folder, the id still finds it.

## The same thing in both places

| On the computer (`itsends/`) | Name | In itsends |
|---|---|---|
| `Meetings/` | `2026-12-22 14.30 · Maria & Anna · recording_<takeId>` | Knowledge → Meetings, group **Meetings** (recorded or only transcribed) |
| `Demos/` | `2026-12-22 14.30 · Bakery app tour · recording_<takeId>` | Knowledge → Meetings, group **Demos & reactions** |
| `Reactions/` | `2026-12-22 14.30 · Morning news · recording_<takeId>` | Knowledge → Meetings, group **Demos & reactions** |
| `Clips/` | `2026-12-22 · Interview with Anna · <short ids>` | Clips, and the Library once uploaded (`recordingId`) |
| `Films/` | `2026-12-22 · Opening day` | The Library once uploaded |
| (no file) | | Knowledge → Meetings, group **Voice notes** |

Inside a recording: `session.json`, `tracks/` (recovery data), the single tracks, and one playable video for each person, `2026-12-22 14.30 · Anna · video and sound.webm`.

## One post, one folder, one folder per version

Inside a clip folder every clip is one post. In it each platform has its own folder with **its video and its caption together** (since companion 0.89.0):

```
Clips/2026-12-22 · Bakery tour · <short ids>/
  POSTING PLAN.md                 what goes out where and when
  ALL CLIPS/
    01_why-the-dough-rests/
      Instagram/   01_….mp4   Caption.txt
      TikTok/      01_….mp4   Caption.txt
      YouTube/     01_….mp4   Caption.txt   Title.txt
      Facebook/ · Threads/ · X/ · LinkedIn/   the same
      01_…_9x16.mp4 · 01_…_16x9.mp4 · CAPTION.txt (all captions) · TRANSCRIPT.txt
```

- All seven platforms are always there, also the ones that are not connected. That is where a person or an AI finds the right version for posting by hand.
- Every platform has a file of its own, so changing one never changes another. On a Mac, and on other disks that can share data between copies, they take no extra space. On most Windows and Linux computers they are normal copies: the platform folders then need three to four times the space of the clip's two videos. When the disk is full the captions are still written, without the extra videos.
- The clip's folder is named after what is said in it. Its number is the order in which it was recommended.
- You can tidy up: delete a clip, the ZIPs or `BY SPEAKER`, add your own notes, or change a `Caption.txt`. itsends uses your text and never writes over it.
- `manifest.json` says the same for programs: `clips[].versions` holds the folders, `clips[].captions` the texts, `clips[].written` the platforms that have a real caption instead of a first draft.

## From something that was said to its video

1. `search_meeting_transcripts {query}` finds the moment by words or meaning. A recorded one has a `takeId`.
2. `open_itsends_folder {takeId}` opens that recording on the computer and returns `recordingPath` and `clipPaths`. `open:false` only returns the paths.

This also works after the person renamed the recording's folder. If nothing is found, the recording was made on another computer or saved in a folder the person chose themselves.

## Why like this

- University guides for research data recommend a date first in `YYYY-MM-DD`, few folder levels, and no reliance on folders for important facts, because files get moved.
- Systems for large media collections separate a fixed id from the visible name and folder, so that moving and renaming break nothing.
- No project level on the computer: meetings in Knowledge are shared by all projects too, and a recording can serve several.
- No year or month level: names already sort by date, and one folder with thousands of entries is no problem for Finder or Explorer. Short paths also keep us below the 260 characters that many Windows programs allow. The longest name today reaches about 245.
