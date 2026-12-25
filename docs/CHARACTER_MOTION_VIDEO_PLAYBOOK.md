# Current product decisions — 2026-11-05T02:20:21+00:00

This maintained reference preserves the original recipe below. The following later owner decisions take precedence: typical duration 35–60s is a target without a hard maximum; free offers must be verified and uncertain ones require a human answer; keyword/reply/DM wording is Instagram-only with working delivery evidence. Other platforms use destination-specific link endings. Movie set is now in scope as a dedicated project page, alongside the existing Library editor. Use the actual companion tools and current CHARACTER_MOTION_VIDEOS.md tour; historical SocialAIA paths/commands are reference examples, not a requirement to access the owner's machine or use his characters. Source claims require current project evidence.

---

Updated 2026-11-05T16:54:25+00:00: the full supplied 2026-11-05 revision follows. Use installed tools list_hooks/audition_hooks/save_hook and render_storyboard platform(s), not historical src CLI examples. Missing hook uses saved/default rotation; explicit none disables it. Common dialogue recordings are reused line by line, with distinct voiced closers. Scheduling requires an explicit instruction after the no-write plan. Current implementation and limits: [platform/series reference](MOTION_PLATFORM_SERIES.md).

# Character motion videos: the itsends recipe

Version 1, 2026-11-04. Distilled from the SocialAIA films (Puck and Sulafat voices, two drawn characters).

**Audience.**
- *The itsends agent* (Claude, Codex or any MCP client), which follows this recipe with a user from intent to a finished, scheduled post.
- *The itsends developer (Codex)*. Part 2 says what must ship in the product so that any new user gets a working film on day one, with zero paid setup.

**Reference implementation** (working, code-rendered, free): `<approved-reference-workspace>/`. See `CAST.md` there for the module map. Example outputs:
- `review/film1-cast-v2-9x16.mp4`: the hand-timed reference cut;
- `review/clockin-kokoro-cast-9x16.mp4`: generic engine, free Kokoro voices;
- `review/cast/emotions-*.png`.

---

## Part 1: The recipe (what the agent does with the user)

### The format that works
- **Two presenters talking to each other.** Not a monologue and not an announcer. One has a real, relatable problem; the other shows the feature that solves it. They react, tease, finish each other's sentences, and say one word together near the end.
- **One feature per film.** One feature already helps people in many ways (clock-in alone covers home office, builders, developers, routines and XP).
- **Length.** 35–60 s. The hook lands in the first 2 seconds, spoken and on screen ("My to-do list is endless… and my AI just sits there.").
- **The presenters are on screen as characters.** The picture cuts between them, from changing camera angles, and the feature shots: real product screens, labelled "Illustration" when illustrative. The voice runs through the whole film; only the picture changes.
- **Balance.** Characters 40–50 % of the time, features 50–60 %. Cut every 1–3 s. A new camera angle on every character cut.
- **Captions.** Burned-in captions, coloured per speaker.
- **Ending.** On Instagram, "Comment KEYWORD" plus a free, topic-specific PDF guide sent by DM. On every other platform, "link in bio / website".
- **Lead with the solo user.** Most people use a product alone. Agents and teams only appear when the film is about them.

### Stage 0: Readiness check (silent, before talking to the user)
- Check that the bundled runtime exists:
  - ffmpeg;
  - the Python venv with numpy and Pillow;
  - the Kokoro model and `voices.bin`.
- Note optional upgrades (`gemini-tts check`), but **never block on them**. Kokoro is the default voice. A better voice is an upgrade the user can opt into later. Mention it once, at the end, not at the start (avoid setup paralysis).
- Read the project and its library: existing Cast, Sets, Elements (logo), Sound (voices), Kits and past corrections. **Reuse before you create.**

### Stage 1: Intent (short interview, multiple choice where possible)
- **Ask for the core pillars once per brand**: "What makes your product different? Which 2–4 ideas should every video remind people of, even when it's about one feature?" Propose answers from the product docs (for SocialAIA: everything earns XP · XP levels up your avatar, which evolves, and can level back down · you climb leaderboards with others · it's free). Save them as the brand profile (`src/brand.json`: `pillars` with the idea, words that count as saying it, shot types that show it, and the feelings it can carry) and in the itsends project memory. Verify each pillar against the docs.
1. What should this video achieve? (sign-ups / sales / followers / teach / announce)
2. Who is it for? (one sentence; offer 3 guesses based on the project)
3. Which **one** feature or idea? (offer 3–5 from the product facts)
4. Where will it go first? (Instagram Reels, TikTok, YouTube Shorts, LinkedIn, X) → sets aspect and CTA.
5. Language and tone (playful / warm / expert / hype-free).
6. What can viewers get for free in return for a comment? (guide, checklist, template, prompt pack). It must deliver real value about **this** film's topic.

Only state facts you can verify from the product's docs or site. No invented user counts, results, prices, dates or testimonials. Features that are not live yet are labelled "coming soon" or left out.

### Stage 2: Cast (ask how the characters should look; reuse if a cast exists)
If the project already has a cast, show the cast sheet and ask "same two?". Otherwise, interview the user:

| Question | Options to offer |
|---|---|
| How many presenters? | 2 (recommended: dialogue) · 1 (monologue to camera) |
| Who are they? | Fictional characters · a stylised cartoon of you (from your photo/reference) · a mascot |
| Roles | the one with the problem / the one with the fix (who is who?) |
| Look, per character | skin tone (6–8 swatches) · hair (short curly, fade, long wavy, bun, braids, bald, ponytail, bob) · facial hair (none, stubble, short beard, full beard, moustache) · eye colour · brows (straight, arched, thick) · top (tee, sweater, hoodie, shirt, blazer) + colour · accessory (necklace, glasses, earrings, cap, none) |
| Brand fit | pull clothing accents from the brand colours (e.g. SocialAIA rust/orange) |
| Voice | Kokoro voice per character (play 3 samples each) · later: Gemini/other premium voice |
| Where they live | their set: home office / living room / studio / café / workshop (Stage 3) |

Then:
- Render a **character sheet**: 8 poses with hands, and a portrait.
- Render an **emotion sheet**: 20 emotions.
- Fix what looks wrong. The person sees the sheets together with the storyboard (Stage 8) and says what to change (e.g. "hair longer", "warmer sweater"). Only when they want to design the cast with you, show the sheets first.
- Register each character in Library → Cast, with:
  - the parameter JSON (Part 2, Character builder);
  - the sheets;
  - the voice;
  - role and personality notes.

**Likeness rules:**
- Fictional characters must never be presented as real users, customers or testimonials.
- A stylised cartoon of the user, made at their request, is fine. They decide whether it is "stylised" or a "real-person likeness".
- Photo-real or face-trained likenesses need the owner's rights confirmation.

### Stage 3: Sets and cameras
- Each presenter gets a set that says something. In the reference, the problem character lives in a cluttered evening office with a wall of sticky notes. The fix character lives in a bright, calm living room.
- Every set offers five cameras:
  - `wide`: whole set, sharp;
  - `medium`: waist up;
  - `close`: face, background blurred;
  - `side`: character on a third;
  - `over`: high angle.
- Each camera can push in slowly during a shot.
- **Story props.** A set can change with the story. Example: the office's sticky notes come down (clutter 1 → 0) as the problem gets solved.
- Render a camera sheet per set. The person sees it together with the storyboard (Stage 8). Save the set they like in Library → Sets.

### Stage 4: Idea and script
**Hook formats that worked:**
- confession ("My to-do list is endless… and my AI just sits there.");
- quiz ("Quick question. How many hours did you ACTUALLY work today?");
- callout ("Day three of your new habit… again?").

**Attention hooks (sound + visual on the first frame): part of the kit** (`src/hooks.py`). A short sound lands 50 ms in, before the first word (which starts at about 0.17–0.25 s), with a matching visual accent. It has to be an instant hit: a riser or a slow swell would play over the first word.
- **House library: 12 hooks chosen by ear**, shipped to every new user as the defaults: `whoosh_in`, `swish_pop`, `levelup_chime`, `xp_coin`, `notif_pop`, `shutter`, `bass_drop`, `heartbeat`, `typewriter_ding`, `bubble_pop`, `level_down`, `clock_tick` (`hooks.HOUSE`). Each hook has moods (`hooks.MOODS`); for example, `heartbeat` suits fear, a partner or quitting, `clock_tick` suits hours or time, `level_down` suits "again" or a broken streak.
- **Rotate them across a series:** `python src/hooks.py --assign <film> <film> …` gives each film the best mood match for its first line and feature, and no hook repeats until all of them have been used once. It writes `"hook"` into each spec. The SocialAIA series uses all 12, one per film.
- **Users choose:** the house rotation (default), one fixed hook, their own sound, or none. Their own sound goes in `assets/hooks/<name>.wav` (+ optional `<name>.json` `{"visual", "gain", "label", "moods"}`) and is used as `"hook": "<name>"`, or inline as `{"file": "...", "visual": "punch", "gain": .8}`. For no hook, leave the field out or set `"hook": "none"`. Ask once in the Stage 1 interview and store the answer in the brand profile.
- **Visual accents:** `punch` (zoom + flash), `whip`, `glow`, `shake`, `glitch`, `pulse`, `freeze`, `dim`, or `none`. All of them are deterministic per frame, so parallel renders match.
- **Audition:** `python src/hook_reel.py <film>` (`HOOKS_ONLY=a,b REEL_TAG=-x` for a subset) renders a labelled reel of options on the film's real opening. Options that were rejected (the three snaps, cinematic boom, record scratch, glitch, hand clap) stay in `HOOKS` for users who want them, but aren't in the house rotation.
- **Loudness:** the mix is peak-normalised after the hook. Check that the voice level stays the same (it does for all 19 built-ins, about −20 dB mean) and give bass-heavy sounds a lower `gain`.

**Arc** (about 9 beats, 2–3 lines each):
1. hook;
2. **bridge: butter it up before the point**. After the hook and a reaction, the fixer *names* the feature and says it's free ("Did you know SocialAIA has a free partner feature?", "You need the free habit tracker in SocialAIA."); the other character asks or doubts ("A partner feature? What does it do?", "A habit tracker? I've tried those."). Only then explain. Never jump from "How's the habit going?" straight to "Track it daily…": the viewer doesn't know what is being talked about yet. The spec names it (`"feature": {"name": "habit tracker", "bridge": "br"}`) and `make_film` refuses a script without a proper bridge (`director.check_script`);
3. how it works, simply, and say the big free thing out loud (e.g. "You create it, you're the admin, invite your friends, it's all free");
4. surprise ("Wait. That's it?");
5. payoff, using a number or reward;
6. who it's for;
7. objection plus honest answer (e.g. privacy);
8. brand line said together;
9. CTA.

**Core pillars in every video (first exposure).** Assume the viewer has never heard of the brand. Besides its one feature, every film says and shows each core pillar at least briefly, woven into the story as a feeling or a stake, never as a list, and without making the film longer (swap lines, don't add a section). Example (Habits): "Every check-in earns you XP" → "And XP levels up your avatar. Look, it evolves." / "Wait, he grows up? I love him already." → "Skip your habits, though, and you lose XP." / "So he could level back down?" (fear) → staking: "Want to level up faster?" → "Then I'm not quitting. Hello, leaderboard!" (joy). `director.check_script` blocks a film where a pillar is never said and warns when it is never shown.

**Writing rules:**
- Short lines, 3–12 words.
- Questions and reactions between the facts.
- Real words a friend would say. No jargon, no hype words, no "revolutionary".
- Each line is either a fact the product really does or an emotion. Never filler.
- Spell brand names the way they should be **said** in the voice text (e.g. "Social layer dot com"), and the way they're **written** in the caption ("socialaia.com"). The script has separate `text` and `caption` fields.
- **Two CTA versions:**
  - `link`: "Start free, at social layer dot com." / "I'm in."
  - `keyword` (Instagram): "Comment CLOCK, and we'll DM you the free clock-in playbook: find your real hours in one week, then grow your focus without burning out." / "Commenting now."
- **The CTA always says what the guide does for the viewer**. A bare "Comment KEYWORD" goes in one ear and out the other.
  - Name 2–3 concrete wins from the guide's real contents, e.g. "what to hand off first, how to write the task so your AI nails it, and a seven-day plan".
  - Say it in the voice, show it on the end card (benefit line under the keyword) and put it in the post caption.
  - **Signpost the list.** The benefit line never starts straight with the first benefit; it opens with a short signpost so the viewer knows what's coming: "And here's what you get: …", "Here's what's inside: …", "What's in it? …", "Inside, you'll learn …". Vary the wording across films. When the other character says it, "And here's what…" makes it a hand-off. The signpost gets its own caption row (rows break after a colon). `director.check_script` blocks a keyword CTA whose benefit line (`cta.benefit_line`) has no signpost.
  - **The full ending, in order:** the CTA (keyword said as a word + the free guide + the free sign-up link) → the signposted benefit list → a closing line that repeats the keyword.

**Write the script as a table** (shot · picture · him · her). The person sees it together with the storyboard (Stage 8). The local voice is free, so it needs no yes first.

### Stage 5: Voice (voice first; the picture is timed to the voice)
- **Default: Kokoro**, local and free. It ships with the itsends companion. Use it **plain**, which was approved by ear (Appendix C).
  - 54 voices, female and male, US and UK English, plus Spanish, French, Hindi, Italian, Japanese, Portuguese and Chinese voices.
  - **The base pair, chosen by ear:** `am_michael` (him) + `af_heart` (her), plain Kokoro at speed 1.1 with natural conversation gaps.
    - Reference: `review/clockin-kokoro-plain-cast-9x16.mp4`.
    - Alternatives the user can audition: `am_puck`, `am_fenrir`, `bm_fable` · `af_kore`, `af_bella`, `bf_emma`.
  - Speed 1.05–1.15.
  - Kokoro has no style prompt, so put the emotion into the words and punctuation: "Wait… that's it?", "Oh! It reported back!".
  - Don't use ALL CAPS for emphasis; Kokoro spells capitals out. The tool lowercases them, except AI, XP, PDF, DM and MCP.
- **Upgrade: Gemini TTS** (`gemini-3.8-flash-tts`, the user's own key or Google Cloud project).
  - A global `tts_style` (two friends, close to the mic, no announcer tone), a style per speaker, and a `direction` per line (emotion, pace, the word to land).
  - Supports `<short pause>` and CAPS emphasis.
  - Directed Gemini reads run 15–25 % longer than Kokoro. That's fine, because the picture follows the voice.
  - Good pair: Puck (him) + Sulafat (her).
- **Output:**
  - `narration.wav`;
  - `caption-cues.json`, with real spoken start/end, speaker and caption text per line;
  - **`words.json`: measured word timings** (`src/words.py`, run automatically by `make_film`). Same principle as itsends clipping: word-timed JSON first, everything else after. It runs the itsends local faster-whisper model on each recorded line and aligns the heard words to the script words (the script spelling wins, whisper only gives timing; missed words are interpolated). Captions, word anchors and lip sync all read it. ~20 s per film, no network.
- **Other voices** (ElevenLabs, OpenAI, a recording of the user) just need to produce the same two files.

### Stage 6: Direction (who is on camera, from where, feeling what)
Write a `cam` block on each line that should show a presenter. Lines without one show the feature shot.

```json
{"id": "c10", "speaker": "him", "shot": 4, "text": "Wait. A personal best?",
 "cam": [{"camera": "close", "pose": ["type", "cheer", 0.5],
          "perf": [[0, "surprised"], [0.5, "excited"]], "until": 0.6}]}
```
- `until` < 1: the character for the first part of the line, then the feature for the rest. This gives the "show the reaction, then cut to the thing" rhythm. `until` is only a wish: the cut is moved to the nearest phrase boundary (below).
- **Editing rules, enforced by `castfilm._snap/_tidy` and checked by `qa_film.py`:**
  - **Never cut while a word is being said, and not while a phrase is still being said.** Every presenter ↔ app cut lands in a pause, preferably a sentence end (a comma or clear pause only if no sentence end is near). After a sentence the picture can move to the app while the same voice carries on over it.
  - **No flash cuts.** An app scene stays on screen at least 2 s and a presenter shot at least 0.8 s; a shorter app gap is absorbed by the presenter holding through it (unless a keyed word needs the app, then the shorter presenter shot goes).
  - **Pointing lines are voice-over.** "Look at that flame go", "See those dots?", "Watch it grow" play over the app scene they point at, never on a face (the director does this by default).
  - **Feelings stay on faces.** Emotional beats (delight, fear, relief, a pillar's stake: "Wait, he grows up?", "So he could level back down?") are marked `keep` so the balancer never trims them to the app.
  - **Lines that describe the app should end on the app.** Give explanation lines a short `until` (≈ .3) so the cut happens at their first sentence end.
- A list of shots changes the camera inside one line (e.g. `wide` until 0.5, then `close`).
- `"who": "her"` on a `him` line gives a **reaction shot** of the listener.
- `{"split": true}` puts both presenters in a split screen (for the line they say together).

**Acting rules. These make or break it:**
1. **Never one frozen face for a whole shot.** Give every shot a `perf` of 1–3 emotions: one emotion per *thought*.
2. **The reaction starts when the other line lands.** Surprise comes before delight. Worry comes before relief.
3. **Peaks are short.** Shocked or laughing faces last under 1 s, then settle into excited or happy.
4. **Match the body to the face:**
   - `headhands` (hands on face) for shock or overwhelm;
   - `prop` (hand at chin) for thinking or worry;
   - `cheer` for wins;
   - `point` for explaining;
   - `shrug` for "uh… like eight?";
   - `leanback` for relief.
5. **Arc per character:**
   - the problem character goes tired/overwhelmed → curious → surprised → impressed → happy/delighted;
   - the fix character goes amused/playful → confident → sincere on trust beats → proud → delighted.
6. **Micro-expressions are automatic.** Never turn them off:
   - natural blinks every 2–5 s, plus a blink on each change of thought;
   - small eye darts between fixations;
   - brows lifting on stressed words (from the voice);
   - slow smile drift.
7. **Lip sync = a mouth shape per sound (visemes), like studio animation** (`mouthkit.py`):
   - 10 shapes: X rest · A M/B/P (pressed) · B K/S/T/EE (teeth together) · C EH/AE/short i (open) · D AA/AY (wide) · E AW/ER/R (round-open) · F OO/W (pucker) · G F/V (lip under top teeth) · H L/TH (tongue up) · SH SH/CH/J (flared). Sheet: `review/cast/visemes-<character>.png` (`viseme_sheet.py`).
   - Every word in `words.json` → sounds (eSpeak NG, offline) → shapes spread over the word's measured time. Shapes blend with coarticulation: M/B/P and F/V always hit, vowels shape the rest; the picture leads the sound by 40 ms; loud syllables open wider; smiles widen and lift the corners while talking.
   - **Mouth micro-expressions** (like the eye micros): a small breath part before a line, a lip press after it, slow asymmetric corner drift, and listeners that now and then press, purse or pull a corner. The surprised/shocked "O" comes from the emotion.
   - Test any stretch with sound: `src/lipsync_test.py START END out.mp4`. Any rig gets it by drawing `mouthkit.draw(...)` when `mouthkit.visible(vis)`, else its own closed / grin mouth.
8. **Calm heads.** No head motion per syllable (that reads as shaking): a slow idle sway, a gentle body breath, and a small nod that follows the *phrase* stress (loudness smoothed over ~0.3 s, both directions so it doesn't lag).
9. **Sub-pixel placement.** Characters are drawn supersampled and placed with `face.place()` at the exact float position and scale (`resize(..., box=)`). Never round the position or the size to whole pixels: against a smoothly panning/zooming set that reads as a constant tiny side-to-side shake. Check: the head's frame-to-frame motion should change smoothly (no alternating ± half-pixel steps).
10. **Everything per frame must be deterministic across render processes.** Frames render in parallel workers, so any per-process randomness (Python's `hash()` of a string, unseeded random) gives neighbouring frames different values. That was the real head shake (±10 px between frames). Seed every random source and derive phases from stable values (e.g. `sum(map(ord, name))`). Always measure motion on the **final MP4**, not only on single frames from the renderer.

**The 27 emotions** (`acting.py`; sheet: `review/cast/emotions-*.png`):

| Use for | Emotions |
|---|---|
| Problem | tired, overwhelmed, frustrated, worried, sad |
| Discovery | curious, interested, thinking, surprised, shocked, disbelief, impressed, eager |
| Fix / confidence | calm, warm, confident, playful, amused, smug, sincere, reassuring, focused |
| Payoff | happy, delighted (laughing eyes), excited, relieved, proud |

### Stage 7: Feature shots
- Build feature shots from a typed shot library, never a screen recording faked as real. Shot types in the reference engine:
  - `bignum`
  - `button`
  - `log`
  - `summary`
  - `cards`
  - `quote`
  - `feed`
  - `avatar`
  - `tasks`
  - `streak`
  - `stake`
  - `report`
  - `lock`
  - `wordmark`
  - `end` (living S + CTA)
  - `evolution`, `lineup` (character lines), `prestige` (medallion), `tribute`
  - `install` (getapp / iphone / mac+windows), `tabs`, `group` (create → admin → invite → chat)
- Each one is data (titles, numbers, labels) in the film JSON.
- Example values in a screen (times, XP, streak days) are labelled "Illustration".
- Each feature shot starts 0.3 s before its first line.
- **Sync every on-screen change to its word: word anchors** (`src/beats.py`). Any shot parameter can be `"@<line>:<word>"` instead of seconds, e.g. an evolution `"at": ["@look:cub", "@c4:three", "@c4:five", "@c4:ten", "@c5:twenty", "@c6:twenty-eight"]`, a tap `"tap_at": "@c6:Add"`, a collapse `"at": "@c2:app"` (also `.end`, `#2`, `|+0.2`, and `null` list items spread evenly). If the voice says it, the picture shows it *at that moment*. Name what you show and show what you name (say the levels if the screen shows levels).
- **A feature never plays in the background.** Each shot has its own clock that only runs while it is on screen, and presenters are kept off screen from 0.35 s before to 1 s after every anchor (`beats.PROTECT`). So a cutaway can't eat a reveal, and the viewer always comes back to the right state.
- **Keep text out of the platform zones** (`kit.ZONES`, 9:16): nothing important above 9.5 % (header), feature text stops at 70 %, captions own 70–78 %, the platform UI owns everything below 80 %. The "Illustration" tag sits just below the header zone.
- **Use the real brand assets, never lookalikes:** the app icon is `icons/solar-bold-1024.png` with the platform's rounded mask (`app_icon(px, 'ios'|'mac')`: superellipse corners; a square icon looks wrong); prestige ranks use `badge.py` (the app's exact medallion SVG + rank colour + rank name); the end card plays the living SocialAIA S (`s_anim.py`, cached once).

### Stage 8: Storyboard, the one look before the film
- Render the cast storyboard: one frame per character shot and per feature shot, labelled with time, who and camera.
- Show it to the user once, together with the script table, the cast and the sets. The full render needs their yes to exactly this storyboard. It is the only yes before the film is made.

### Stage 9: Render and mix
- 9:16 first, 1080×1920 at 30 fps. Then 16:9 recomposed, not the portrait pasted on a panel.
- Score and foley are synthesised locally and ducked under the dialogue.
- Loudnorm to −16 LUFS, AAC 192k, faststart.
- About 7–10 minutes for a 50–60 s cast film on 10 cores.
- Make two versions per film: `link` (all platforms) and `keyword` (Instagram).
- **Platform versions** (`make_film --platform instagram|tiktok|youtube|x|linkedin`), all from one voice recording. Only the ending differs, and **every version ends with a CTA**:
  - **Instagram**, 9:16: the keyword version (comment → DM), only where that flow is proven to work. Otherwise leave `instagram` out of the storyboard, whose script check asks for the proof, and use the TikTok version on Instagram too.
  - **TikTok**, 9:16: no DM automation, so it uses the link CTA, with "Create your free account" plus "Follow for more".
  - **YouTube Shorts**, 9:16 (never 16:9): "Subscribe for more".
  - **X and LinkedIn**, 16:9: "The link is right below." It's recomposed for wide (logo left, text right, medium cameras, 58 px captions), not the portrait pasted on a panel.

### Stage 10: QA, before showing the user
- Every spoken fact is true and current. Nothing "coming soon" is shown as live.
- The hook works in under 2 s with the sound off: read the first caption.
- `qa_film.py` passes: no text clipped at the edges, no feature text in the caption band or platform zones, no line shrunk > 20 %.
- Captions are on every shot, the end card included (the spoken CTA must be captioned too).
- Hands look right in every pose used. No frozen faces. The emotions match the lines.
- Captions match the voice exactly; brand names are spelled correctly.
- The keyword in the voice, the caption, the end card and the PDF cover is the same word.

### Stage 11: The free guide behind the keyword
- One topic-specific PDF per film: 3–5 pages that teach the film's feature, plus genuinely useful tips. No padding.
- **Cover:** both presenters, the brand mark, "FREE GUIDE · you commented KEYWORD" and a two-line promise.
- **Pages:**
  1. how it works (true facts only);
  2. what to do first;
  3. a checklist or template;
  4. a first-week plan;
  5. "start free" with the link.
- Build it with `build_audience_pdf`, in brand colours, with fonts from the PDF kit.
- Check every page visually. Fix spill-over pages. No image directly after a callout.

### Stage 12: Package and plan the posts
Per platform, write a native caption. Never paste one caption everywhere (`src/post_captions.py` → `DELIVERY/captions/`).
- **Series rhythm:** one video idea per day, with every platform version of that idea posted the same day at the same time. Connect the accounts first: a post planned without an exact account waits, it doesn't go out by itself.
- **No @handles for in-app usernames.** "@sam23" tags whoever owns that handle on Instagram or X. Write the username without the @ unless you've confirmed it's the member's own account there.

| Platform | Media | Caption pattern |
|---|---|---|
| Instagram Reels | 9:16 keyword version | Line 1: "Comment KEYWORD and I'll send you the free <guide>". Line 2: the hook. 2–4 short lines of value. Then 3–5 specific hashtags. Pin a comment with the CTA. |
| TikTok | 9:16 link version | Hook as the first words; casual. "Link in bio". 3–5 hashtags, niche + broad. No comment-to-DM promise. |
| YouTube Shorts | 9:16 link version | Title under 60 characters, starting with the hook; a short description with the link; 2–3 hashtags. |
| X | 9:16 or 16:9 link version | One punchy line plus the link; at most 1–2 hashtags; under 280 weighted characters. |
| LinkedIn | 16:9 (or 9:16) link version | A professional angle: the problem in one line, what changed, one lesson. The link goes in the first comment if the user prefers. |
| Threads / Facebook | 9:16 link version | Conversational, one question to drive replies. |

- Hand off with `create_imported_media_package`, which includes:
  - the final files;
  - per-platform captions and ordered `assetIds`;
  - the source zip;
  - provenance: code-rendered, synthetic voice, illustrative UI;
  - the library item versions used.
- For Instagram comment-to-DM:
  - create the rule **inactive**, bound to the exact post, with the exact keyword, DM text and resource;
  - the human switches it on;
  - verify a real delivery before the caption promises a DM.
- Asking for the film and its posts is the go-ahead. Show the finished films, plan the posts (each with its own file as `assetId`, the first at least an hour from now), check each one with `validate_scheduled_post` and say when it goes out. They go out by themselves at their time, without a yes for each one; the person can switch any of them off in the Calendar to check it first. TikTok always waits for their own tap.
- Hold a post that promises a DM (`automaticPosting:false`) until its rule is on.
- Only with the person's own yes: spending money, recreating a real person's face or voice, turning on comment or message rules, sending messages.

---

## Part 2: What itsends must ship (for the developer)

### 2.1 The motion kit in the companion
Ship the reference kit as a versioned, local "motion kit" inside the itsends companion download, next to the existing Kokoro runtime and ffmpeg. It runs on the user's machine; the server never executes it.

| Module (reference file) | Purpose | Generalise to |
|---|---|---|
| `kit.py` | easing, type, shapes, sprites, backdrops, aspect switch | brand tokens from the project (colours, fonts, logo) |
| `character.py`, one file per person | two bespoke rigs | **one parametric character rig** (2.2) |
| `face.py`, `hands.py` | expressive eyes/brows/mouth; palm + fingers + thumb per pose | shared by every character |
| `acting.py` | 27 emotions, performances, micro-expressions | as is |
| `sets.py` | 2 sets × 5 cameras, story props | **set presets + parametric sets** (2.3) |
| `explainer.py` | typed feature shots from data | brand-themed shot library; user products as data |
| `castfilm.py` | the per-line `cam` directions → cast cut | as is |
| `voice_script.py` | dialogue voice: Kokoro (default) or `gemini-tts` | voice provider interface (Kokoro, Gemini, ElevenLabs, OpenAI, recording) |
| `audio_explainer.py`, `audio_lib.py` | synthesised score + foley, ducking | as is, with optional user music |
| `make_film.py` | one command: voice → shots → mix → storyboard → render → mux | `itsends film make <name> --voice kokoro --cta keyword --cast` |
| `render.py` | parallel frame render piped to ffmpeg | as is; report progress to the app |
| `guide_cover.py` + `build_audience_pdf` | PDF guide with the cast on the cover | as is |
| `words.py` | measured word timings (itsends local faster-whisper) aligned to the script → `words.json` | as is; install the model with the kit (`small` is used; fall back to `base`) |
| `captions.py` | word-timed captions in the itsends clip style, in the safe band | **one shared caption module** with `clip-render.py` (same rules, same look) |
| `beats.py` | word anchors (`"@c4:three"`) for feature keyframes; cutaway protection | as is |
| `mouthkit.py` | visemes per sound (eSpeak NG via phonemizer, already in the Kokoro runtime), coarticulation, mouth micros, drawer | as is; every character rig uses it |
| `director.py` | auto `cam` directions, `balance()`, `check_script()` (bridge rule) | as is |
| `qa_film.py` | edge clipping, platform zones, text shrink | run before every render; block on failure |
| `face.place()` | sub-pixel placement of characters | as is; plus the determinism rule (no per-process randomness) |
| `badge.py`, `s_anim.py`, `app_icon()` | the brand's real assets in code (medallions, living logo, rounded app icon) | per-brand asset hooks: real logo / icon / badges from the project, never lookalikes |
| `viseme_sheet.py`, `lipsync_test.py` | mouth-shape sheet; a with-sound test clip of any stretch | as is |

**Runtime:** Python venv with numpy, Pillow, soundfile and kokoro-onnx (already in `itsends-voice-runtime`), plus ffmpeg. No GPU and no paid API.

### 2.2 Character builder (so users can make their own cast)
- One rig function, `character(img, x, y, scale, pose, **expression, look=CharacterSpec)`. Every presenter is a JSON spec, stored in Library → Cast:

```json
{"name": "Mia", "body": {"skin": "#D6A07C", "shoulders": 0.94},
 "head": {"face": "soft-oval", "eyes": {"iris": "#52301C", "lashes": true}, "brows": {"style": "arched", "thickness": 8},
          "hair": {"style": "long-wavy", "part": "middle", "colour": "#28201A"}, "facial_hair": "none"},
 "outfit": {"top": "knit-sweater", "colour": "#B65C36", "accessory": "gold-necklace"},
 "voice": {"kokoro": "af_heart", "gemini": "Sulafat", "style": "warm, playful, confident"},
 "role": "the friend with the fix", "home_set": "lounge", "caption_colour": "#FFC478"}
```
- **Hair styles** to implement first: short curly + skin fade, long wavy, bun, ponytail, bob, braids, buzz, bald, afro.
- **Facial hair:** none, stubble, short beard, full beard, moustache.
- **Tops:** tee, sweater, hoodie, shirt, blazer.
- **Accessories:** glasses, necklace, earrings, cap.
- **Tools** (MCP or companion CLI):
  - `motion_kit_status`;
  - `preview_character {spec}` → character sheet + emotion sheet PNGs;
  - `save_character` → a Library item with the spec as data.
- **"Stylised cartoon of me" from a photo.** The agent proposes a spec by looking at the photo (hair, beard, skin, eye colour). The user corrects it. There's no face-model training and no photo-real output.
- **Likeness flag.** Stylised specs don't need a rights checkbox. Photo-real/face-trained items do. See the itsends feedback list, item 17.

### 2.3 Sets
- Presets: home office (evening), living room (day), studio desk, café, workshop, kitchen, outdoors.
- Each preset takes brand accents and a few props as data, plus optional story props (e.g. `clutter`).
- Five cameras per set, with a camera sheet PNG per set in Library → Sets. A structured `cameras[]` field would help (itsends feedback list, item 10).

### 2.4 Format and library integration
- A tenant-wide format "Two-presenter character explainer", with `agentRecipe` pointing to this document and `spec` = video, 9:16 + 16:9, 30–60 s.
- The format's `libraryKitId` points to the motion kit item.
- Handoffs record the cast, set and voice library item versions used.
- The **Library / "movie set" UI** shows cast on a stage, sets with their camera strips, elements, sound and kits, per project, with a project switcher.

### 2.5 Voice providers
- **Kokoro** is built in and the default. Male and female voices work out of the box, so the two-presenter format works on day one.
- **Optional upgrades:** Gemini TTS through the user's own API key or Google Cloud project, and later others. The UI wording is "Upgrade voice (optional)", never a setup step before the first film.
- Every provider returns the same two files: `narration.wav` and `caption-cues.json`.

### 2.6 Guardrails to keep
- Product facts only from the project's docs or live site. Illustrative screens are labelled.
- No paid generation without the user's own OK. The posts they asked for are planned and go out by themselves; any of them can be switched off in the Calendar (Stage 12).
- Comment-to-DM: Instagram only; rules created inactive; verify real delivery before promising.
- Cached voice lines are reused, so only changed lines cost anything.

---

## Appendix A: the film spec (complete shape)
```json
{
 "tts_style": "Two friends in a real, quick, natural conversation, close to the mic…",
 "speakers": {"him": {"voice": "Puck", "kokoro": "am_michael", "style": "…"},
              "her": {"voice": "Sulafat", "kokoro": "af_heart", "style": "…"}},
 "cast": {"him": {"character": "him", "set": "office"}, "her": {"character": "her", "set": "lounge"},
          "clutter": [[0, 1], [0.4, 0.6], [0.65, 0.3], [0.85, 0]]},
 "cta": {"keyword": "CLOCK", "what": "the free clock-in playbook",
         "keyword_lines": {"c19": {"text": "Comment CLOCK, and we'll send you the free clock-in playbook.",
                                   "caption": "Comment CLOCK for the free clock-in playbook"}}},
 "gap": 0.16, "tail": 2.2,
 "shots": [{"type": "bignum", "a": "8h", "b": "4h?", "sub": "Hours worked today"}, "…"],
 "cues": [{"id": "c1", "speaker": "her", "shot": 1, "text": "Quick question. How many hours did you ACTUALLY work today?",
           "direction": "Playful quiz, lean on ACTUALLY",
           "cam": [{"camera": "medium", "pose": ["talk", "point", 0.45], "perf": [[0, "curious"], [0.7, "playful"]], "until": 0.6}]},
          "…"]
}
```

## Appendix B: lessons learned (don't repeat these)
- **Voice first, picture second.** Fitting the voice to fixed slots needs speed-ups that sound rushed.
- **Separate the mouth from the eyes.** Tying "smile" to closed happy eyes produced the "neutral or super happy" look.
- **Hands drawn as blobs read as "no hands".** Draw a palm, fingers and thumb, sized about face height × 0.45, and draw hands *in front of* the face for face-touching poses.
- **Balance.** Characters under 35 % feels like a slideshow; over 60 % hides the product.
- **The DM promise.** Comment-to-DM only exists on Instagram. Other platforms need the link version of the end card *and* the voice line.
- **Brand pronunciation.** Spell it phonetically in the voice text, correctly in the caption.
- **Desktop files.** The MCP companion can't read `~/Desktop` on macOS. Stage uploads under `~/.local/share/…` until the companion has folder access.
- **Gemini's daily cap.** The AI Studio Tier 1 cap is 100 TTS requests/day per Google Cloud project. Google Cloud (Vertex) has no daily cap for the same model. Kokoro has no limit.

## Appendix C: getting the most out of Kokoro (the free default voice)
Measured on the film 1 dialogue, 2026-11-04 (`src/voice_metrics.py`: pitch variation, line-to-line contrast).

**Voice choice:**

| Role | Recommended | Notes |
|---|---|---|
| Male | `am_michael` (default), `am_puck` | The liveliest pitch of the good male voices (~6.5 semitones of variation). `am_fenrir` is clear but flatter. `bm_fable` is a decent UK option. Skip `am_adam` and `am_eric`: flat. |
| Female | `af_heart` (default, best quality) | Clean but fairly flat (~3 semitones), so directing matters most for her. `af_kore` is livelier but a bit lower quality. `af_bella` is very clean but the flattest. `af_nicole` is expressive but slow and breathy (ASMR-like). |
| Blends | `am_puck+am_michael`, `af_heart+af_kore` | Average two style vectors (`(style_a + style_b) / 2`). Gives a unique voice for a brand, often livelier than either alone. |

- Audition reels: `review/kokoro-audition-{male,female}.mp4`, with every English voice plus blends and the name on screen.
- **Let the user pick by ear in under a minute.** Play 3 male and 3 female options and pick a pair.

**Decision (after a listening test): plain Kokoro is the default.**
- In the A/B reel (`review/kokoro-AB-film1.mp4`), version A won: plain `am_michael` + `af_heart`, no pitch/pace direction and no polish. The female voice especially sounds best untouched.
- Ship plain as the default. Keep the conversation gaps: 0.08 s before short comebacks, 0.12 s after questions.
- "Directed Kokoro" below is an **optional, off-by-default** experiment (`"kokoro_direct": true`, `"kokoro_polish": true`). Don't enable it for new users.

**Directed Kokoro** (`voice_script.py`, off by default). Kokoro takes no style prompt, so the direction is turned into numbers:
- **Emotion per line.** Keywords in the line's `direction` set the pitch, pace and level of the whole line:

  | Emotion | Pitch | Pace |
  |---|---|---|
  | excited / disbelief | +2.2 semitones | +7 % |
  | playful / confident | +1 semitone | +4 % |
  | proud / warm | +0.4 semitone | |
  | sincere / reassuring | −1 semitone | −7 % |
  | worried | −1.6 semitones | |
  | tired / exasperated | −1.5 semitones | |

  This raised the male line-to-line contrast by about 30 % while keeping the natural melody inside each line.
- **Phrases.** Split only after an ellipsis or a 1–2 word interjection ("Wait." "Yep." "Oh!"). Questions lift +0.8 semitone, exclamations +0.7 and quicker. An ellipsis is slower and pauses 0.34 s. *Never split every sentence*: Kokoro's own sentence melody is better than stitched phrases.
- **Conversation timing.** 0.08 s before short comebacks, 0.12 s after a question, otherwise the script's gap. Reactions feel quick, like real talk.
- **Polish chain** (ffmpeg, portable):
  - high-pass at 75 Hz;
  - warmth at 220 Hz;
  - presence at +2.5 dB, 3.2 kHz;
  - light de-esser;
  - gentle compression;
  - a very short room echo, so both voices sit in the same room. A dry TTS voice sounds robotic.
- **Overrides per line:** `"kokoro_direct": {"pitch": 1.5, "speed": 1.05}`. Turn it all off with `"kokoro_direct": false, "kokoro_polish": false`.
- **Pitch shift** uses `asetrate + atempo` (works in any ffmpeg). Keep shifts within ±2.5 semitones or the voice sounds "chipmunk".

**Write for Kokoro:**
- Emotion lives in the words and punctuation. "Wait… that's it?" beats "That is it."
- Use interjections ("Oh!", "Yep.", "Hold on.") and short lines.
- No ALL CAPS (they get spelled out). The tool lowercases them except AI, XP, PDF, DM and MCP.
- Write numbers the way they're said ("thirty minutes").
- Spell brands phonetically in `text` ("social layer dot com") and correctly in `caption`.

## Appendix D: guardrails from the review of the first series
Each of these was a real problem in a draft. The engine now enforces or checks it, so it must never reach a user again.

1. **Say the keyword as a word.** In the voice `text`, write the keyword in normal case ("Comment Clock"). Use CAPS only in the caption and on the end card ("Comment CLOCK"). Gemini spells all-caps tokens letter by letter ("C-L-O-C-K"). The same goes for any ALL-CAPS word used as emphasis: prefer the voice `direction` for emphasis.
2. **The CTA is a complete offer, every time.** "Comment {Keyword}, and we'll DM you {the free guide}, plus a link to start {Brand} for free." Then one on-camera line naming 2–3 concrete wins from the guide, then a closing reaction that repeats the keyword ("Commenting Clock now!", "Already commented Partner."). Keep it consistent across all three places: voice, end card (keyword + benefit line + "sent to your DMs · start free") and post caption.
3. **Vary the series.** Across consecutive films:
   - alternate who opens;
   - swap the problem/fix roles in about a third of the films, and swap their sets with them;
   - rotate who delivers the CTA, who lists the benefits and the closing line. Patterns in `make_film`/spec `cta.keyword_lines`: fix→fix→problem, problem→fix→fix, fix→problem→fix, problem→problem→fix;
   - give every film its own music (`spec.music = {style, prog, key}`). Styles: warm-pop, lofi, bright-house, chill-pluck, cinematic; five progressions; key ±3.
4. **Let features breathe.**
   - `feature_hold` (0.5 s) adds room before each new feature shot, so its animation finishes before the next line.
   - Every film has at least one "look at this" line where a character points at the feature ("See those dots? People in focus, right now."). Show a quick face (`until` ≤ 0.3), then the feature carries the line.
   - Characters fill about 48 % of the film (`director.balance`).
5. **Text never leaves its frame or its card.**
   - `kit.text`/`kinetic` shrink any line to fit the safe frame (4.5 % margins).
   - Every `card()` registers its box, and text inside a card fits that card.
   - `src/qa_film.py` (run before every render) flags text touching the frame edge and lists any line shrunk by more than 20 %. Shorten those lines in the script rather than accepting tiny type.
6. **New feature films start from the code, not memory.**
   - Read the numbers, names and limits from the source files of the feature, and check what is not released yet.
   - Show real product art (avatars, icons) from the repo, and label illustrative screens.

**Pipeline per series:**
1. Script with `cast`, `roles`, `music`, `feature_hold`, `cta` and look lines.
2. `python src/director.py <film> --force`, then hand-correct any line the rules misread.
3. Voice and board: `make_film --board-only`.
4. `director.balance`.
5. `qa_film.py`.
6. Render.

`build/make_all_cast.sh` runs steps 3–6 for a list of films.

## Appendix E: captions, sync and story flow (second review round)
What was wrong, why, and what now prevents it. These are engine defaults, so new users get them without asking.

| Problem seen | Cause | Fix (where) |
|---|---|---|
| Captions looked unlike itsends clips and sat low in the frame | One static sentence box at 88 % height | **Dynamic word captions in the itsends clip style** (`captions.py`, same rules as `clip-render.py` / `render-interview-clips.py`): ≤ 4 words / 22 characters per row, new row on a pause > 1.2 s, a new line or a sentence end; the spoken word lit in orange, said words cream, coming words 50 %; heavy rounded type, dark outline + shadow; bottom of the row at 78 % (y 1500 of 1920). Display words: "Social layer" → SocialAIA, number words → digits, keyword in CAPS only in the CTA lines, `caption_subs` for handles ("Sam twenty-three" → @sam23). |
| No captions on the end card | Captions were skipped on `end` shots | Captions on every shot; the end card layout stays above the caption band |
| On-screen text could sit where the caption or the app's UI goes | No layout zones | `kit.ZONES` + content centre at 40 % height; QA fails a frame with feature text in a zone |
| Evolution flashed past, kept playing during cutaways, showed the final form while earlier forms were being named; levels not said | Animation ran on a fixed timer, unrelated to the words | Word anchors per form, the shot clock pauses during cutaways, presenters kept off screen around anchors, the levels said in the line ("Level three, Little Ember…") |
| Mouths not in sync, then not shaped per sound; heads shook | Mouth followed loudness + a sine wobble; head bobbed on every syllable; the character was snapped to whole pixels (±0.5 px jitter every frame) | The mouth kit (visemes per sound + mouth micros, Stage 6 rule 7), calm phrase-level head motion (rule 8), sub-pixel placement (rule 9) |
| Wrong prestige badge | Invented emblem | `badge.py` from the app's SVG, colours and names for ranks 1–10; registered in the itsends library ("Prestige medallions 1–10") |
| Square app icon | Raw full-bleed PNG | `app_icon()` with the OS mask (iOS squircle; Mac body + shadow) |
| The great code-rendered S wasn't used | End card blitted a still | Living S animation on every end card (`s_anim.py`) |
| A feature video left out what makes the brand special (XP, the evolving avatar, leaderboards) | Scripts covered only the one feature | Brand profile with core pillars (`src/brand.json`); every film says and shows each pillar, woven in as feelings and stakes; checked by `check_script`; asked once per brand in Stage 1 |
| The benefit list at the end started abruptly ("A habit plan that…") | No signpost before the list | Every benefit line opens with a signpost ("And here's what you get: …"), checked by `check_script`; own caption row |
| Cuts in the middle of a word or phrase; app scenes of only 1 s that showed nothing | Cut times were fractions of a line (`until`), blind to the words | Cuts snap to sentence ends / pauses, app scenes ≥ 2 s, presenter shots ≥ 0.8 s, pointing lines as voice-over (`castfilm._snap/_tidy`, checked by `qa_film.py`) |
| Scenes jumped into a feature ("Track it daily…") before saying what it is | No setup beat | The **bridge** beat (Stage 4) + `director.check_script` in `make_film`; `balance()` never trims the bridge off camera |
| Big free value not said (groups: anyone can create one, be the admin, invite, group chat) | The script listed mechanics, not the offer | Say the offer out loud in the explanation and show it (`group` shot: Create Group → You · Admin → invite → group chat, anchored to the words) |
| Same opening every film; first frame silent | No attention device; one snap felt repetitive | Hook library + rotation (`hooks.py --assign`): 12 approved hooks, mood-matched, no repeats until all used; custom sounds or none allowed (Stage 4) |
| A whole sentence's words squeezed into a split second: captions raced, mouths wrong, a cut landed mid-word | faster-whisper with the script as `initial_prompt` sometimes collapses a line's timestamps | `words.degenerate()` detects it and retries without the prompt (then falls back to timing by loudness); `qa_film` blocks a film with collapsed timing |
| A tag that would point at a stranger | "@sam23" (an in-app username) in a post caption | Captions use usernames without @ (Stage 12) |
| One ending for every platform | The Instagram DM CTA doesn't work on TikTok, YouTube, X or LinkedIn | Platform versions with their own closer, always a CTA (Stage 9) |
