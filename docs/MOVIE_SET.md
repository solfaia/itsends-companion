# Movie set: project-scoped creative workspace

The November 5 scope update authorizes a dedicated Movie set sidebar page and Assets cleanup in the character-motion implementation. This supersedes the earlier plan's deferral of the movie-set UI. No additional design approval is required to implement this requested direction.

The design uses a warm charcoal/gold stage, restrained spotlights, a physical cast lineup, an optional selected set, camera controls and backstage category shelves. It reuses approved artwork and existing private signed previews. Selecting a project replaces the entire scene; no All projects stage or silent fallback cast is provided. A compact selector carries into Library/review/Assets within the signed-in page session. Unassigned historical files stay explicit. Users inspect a piece in a keyboard-accessible native dialog, audition attached sound, see camera references, and manage its durable version through Library. Scene selection is visual browsing, not a renderer or model invocation.

Data remains in existing creative_library_items / immutable creative_library_versions / usage links. The project selector is presentation state; backend tenant/project checks remain authoritative. Movie set uses /api/content-projects and project-filtered /api/creative-library?previews=true, follows all pages, and fetches signed exact-item files on inspection. Stale responses are discarded on project change/disposal. An image error/missing camera stays unavailable; a library source file is never executed. HTML and notes are escaped, no autoplay audio or paid previews.

The Assets source filter derives associations from explicit project metadata, production JSON, Library membership and unique stored brand groups. It neither guesses from filenames nor moves or relabels stored data. Library source files stay out of the normal finished-work grid and can be intentionally viewed under the source filter or item inspector. The existing 160-file latest-assets bound is visible when truncated, rather than claiming a complete all-time inventory.

Phone layout uses compact shelves, horizontal cast/category browsing and 44px controls. Desktop shows the stage with backstage shelving. Reduced-motion removes hover movement; reduced-transparency/contrast settings have independent fallbacks. Dialog close/Escape restores focus to the selected performer/item. All navigation also appears in the mobile More workspace list; the existing primary tabs are retained.

Browser fixture verification: project swap Fern → Harbor replaced 2 characters/2 sets with Harbor's 1 character/0 sets, with no Fern character remaining. Maya inspector opened; Escape closed it and returned focus to Meet Maya. At measured CSS 390×844, document scrollWidth was 390 (no horizontal overflow). These are isolated fixture checks with fictional project records, not production data changes or physical-phone acceptance. Source: frontend/src/movie-set.js, frontend/movie-set.css, frontend/src/project-selection.js, frontend/src/app.js, src/asset-projects.js, src/creative-workspace.js and src/worker.js.

Reproduce the isolated browser fixture with the motion runtime Python: `python scripts/preview-movie-set.py --port 4876`. It draws fictional sample cast/sets locally and serves an exact static allowlist on loopback; no saved credentials or production calls are used. The fixture is a UI verification aid, not the authenticated application shell.

## 3D Movie set — 2026-11-11T00:27:48+00:00

**How it looks and works** (`frontend/src/movie-set.js`, `frontend/movie-set.css`).
- **Projects:** the project dropdown is gone. Projects sit on a 3D row (`accounts-row.js`), with an account picture when one is set for the same name. **+ New project** opens Content projects.
- **The stage** is code-drawn: velvet curtains and valance, two moving spotlights, a perspective floor, and an "On stage" marquee.
  - The chosen **set** is the backdrop. With no set, the backdrop is "+ Add a set".
  - Up to five **cast** members stand on the floor, kept around the one in the spotlight. With no cast there is a ghost "+ Add your cast".
  - The chosen prop, style, sound or kit stands in front.
  - The camera buttons under the stage show the set's saved angles, as before.
- **Departments:** Cast, Sets, Props, Sound, Styles and Kits are 3D icons on an arc, with counts.
- **Pieces:** the chosen department's pieces sit on a 3D arc ending in **+ Add**. The piece in the middle steps onto the stage: a cast member is lit, a set becomes the backdrop, a prop drops in.
- **Inspecting:** tapping the piece in the middle, or a lit cast member, opens the inspector with files, sound, camera angles, tags, creative direction and *Edit in Library*.
- **+ Add** offers *Ask your AI*, which copies a prompt naming the project and the right kind and asks you for the files first, or *Add it yourself*, which opens the Library.
- **Mascot:** it stands on the lit cast member, flips when you change department, nods on inspect and cheers on copy. It explains empty projects or departments in a speech bubble.
- **Footer:** *Open the Library* and *Ready for review* are quiet links.
- Nothing here generates, schedules or publishes.

**For agents.** New MCP tool `get_movie_set {projectId}` (content:read, read-only).
- It follows every Library page and returns the project's cast, sets (with camera names), props, sound, styles and kits: ids, names, revisions, element types, tags and file counts, plus `counts`.
- Read it before and after adding or editing pieces.
- It lives in `creative-workspace.cjs`; the companion catalogue now has 323 tools.
- The agent tour and guide text are updated (`frontend/src/movie-set-guide.js`).

**Verified locally** on a seeded test project (two cast members, one set, one prop) at 1400×900 and a narrow width: stage, department switch, prop arrival, add panel and inspector. 928 tests pass.
