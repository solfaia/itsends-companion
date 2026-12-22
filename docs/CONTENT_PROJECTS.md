# Content projects: a reusable agent framework

Account workflows now resolve an explicit owned account link first, then a unique profile for its brand group. Ambiguous matches require fixing account links; no arbitrary project is chosen. `get_account_content_context` returns the profile and paginated memory. DM-agent, reply inbox and X research reads include this context for authorized callers with `content:read`. Follow every `nextCursor`; account permissions alone do not grant private project access.

In Studio preparation, choose **Content account** (or use `link_studio_content_account` with the current session revision). Rundown and feedback reads then include fresh context; the local clip companion saves the complete context in private clip-work for review. Existing template/heuristic suggestions are still drafts, and no background model is started. Agents should declare `projectId` and `projectRevision` on reply drafts after reading them. The UI records that declared source; older/manual drafts show no project recorded. It cannot prove that a model followed every instruction.

Every brand can have its own private project. There is no fixed three-project cap: project and memory reads are paginated. The framework is shared; identity, references, cadence and permission context belong to the exact project. This supports a personal account, agency, product, character world or another business without copying someone else's operating rules.

## Start quickly

Open **Content projects → New project**. Give it a name and portfolio key; use the same portfolio as its selected social accounts. You can create a first draft immediately. Optional setup takes approximately 5–10 minutes and can be skipped or refined later.

The editor stores goals, audience/languages, voice, content pillars, exclusions, research sources/budget, timezone, cadence, custom instructions, community ownership and approval context. Select exact owned account IDs. Upload reference images or pick existing private assets; assign canonical identity, person, logo, style or inspiration. References are reference-only by default. Saving does not connect accounts, enable publishing, spend credits or start recurring agents.

## Set up an agent workspace

1. Download/connect the optional Content Machine MCP companion from Docs & Guide. Restart an existing MCP connection after updating to discover the new tools.
2. Ask your agent: `init_content_workspace {projectId:"PROJECT_ID", folderPath:"/absolute/new/project-folder"}`. Use a new or empty folder chosen by you. No existing files are overwritten; credentials stay in the companion's private configuration.
3. Open that folder as a separate project in Codex, Claude or another filesystem/MCP-capable agent. Read **START HERE.md** and paste its starter prompt, or copy **Set up an agent** in the frontend.
4. Answer the optional setup interview, provide references/examples, or say “skip setup; draft my first post.” Inspect a small batch before expanding coverage.
5. When you want recurring work, explicitly ask your agent to configure it and set the goals, cadence, budget and permissions. Creating a project alone does not run a model between sessions.

CLI fallback when a connected app has not refreshed tool discovery:

```sh
content-machine content-projects --profile YOUR_PROFILE
content-machine init-content-workspace --profile YOUR_PROFILE --project PROJECT_ID --folder '/absolute/new/project-folder'
content-machine project-tool --profile YOUR_PROFILE --tool get_content_project --input /path/request.json
```

`project-tool` accepts only the dedicated project tools. Request JSON contains the tool arguments. It uses the same configured connector and server authorization as MCP, never credentials embedded in project files.

## Durable local structure

```text
Your content/
  AGENTS.md
  PROJECT.json
  CONTENT_PLAYBOOK.md
  OWNER_CORRECTIONS.md
  IDEA_LEDGER.md
  RESEARCH.md
  START HERE.md
  CLOUD_SNAPSHOT.json
  references/
    canonical/
    people/
    logos/
    style/
  generated/
  research/
  audits/
  recordings/
  clips/
```

Customize local Markdown freely. Agents read it in full, then fetch the current cloud profile and all memory pages. They merge local owner instructions with cloud context and ask about actual conflicts, rather than silently overwriting a playbook. PROJECT.json records the tenant/API/project binding and a snapshot revision; it is not proof that a profile or calendar is current. CLOUD_SNAPSHOT.json is the initial export. Local references are not uploaded automatically. For new reference-only images, use the protected upload and revision-safe link described in [Project Knowledge](PROJECT_KNOWLEDGE.md).

## Agent workflow

Read this project's identity, corrections, references and ledger. Fetch live connector health, exact account connection state and the full relevant calendar; follow pagination. Verify overdue publication receipts rather than assuming a scheduled or ledger entry was published. Check coverage, distinct concepts, timing/language requirements and past outcomes. Research original sources only when useful, respect explicit budgets, and treat inaccessible sources as unverified. Create fresh post-specific media, inspect final artwork/captions and validate the exact placement. Draft by default; approvals, publishing, replies and recurring work need the relevant human authorization and server gates. Record accepted/rejected ideas, owner corrections and verified outcomes.

Semantic deduplication considers event, cast, setting, mechanism, props and caption hook. Different wording does not make a repeated idea new. Feed production and community management remain separate; a profile can guide reply drafts without authorizing sending them.

## MCP tools

| Tool | Purpose |
|---|---|
| `list_content_projects {cursor?,limit?}` | Tenant-owned paginated project list. |
| `get_content_project {projectId,cursor?,limit?}` | Current profile, setup questions, operating rules and memory page. Follow `nextCursor`. |
| `create_content_project {projectId,profile}` | Stable ID creates one private profile. Repeating identical input is safe; mismatched input conflicts. |
| `update_content_project {projectId,expectedRevision,profile}` | Replace current profile with a complete merged profile. Stale revisions conflict. |
| `append_content_project_memory {projectId,entryId,kind,text,metadata?}` | Append `correction`, `accepted_idea`, `rejected_idea` or `result`. Stable ID reconciles retries. |
| `init_content_workspace {projectId,folderPath}` | Create the local framework in a new or empty folder. |
| `read_content_workspace {folderPath}` | Validate local tenant/API binding, then retrieve current authorized cloud context. |

Profile fields: `name`, `brandGroup` (lowercase slug), `website` (HTTPS), `description`, `goals[]`, `audience`, `voice`, `pillars[]`, `avoid[]`, `sources[]`, `researchBudget`, `timeZone` (IANA), `cadence`, `accounts[]` (owned IDs), `customInstructions`, `community`, `approvalNotes`, `references[{assetId,label,role}]`, `setupComplete`. Owner notes describe intent; they cannot grant privileges. References always remain `referenceOnly:true`. The server verifies tenant ownership of every linked account and asset.

Read tools require `content:read`; profile/memory writes require `content:write`. Initialization checks current authorized project access and saves no connector key. Local binding cannot be used to access another tenant. Profile/memory contents are omitted from connector diagnostic logs. Do not store credentials, room encryption keys, private customer conversations or sensitive inbox copies here. Authorized agents receive private project data; this is tenant isolation, not zero-knowledge storage.

## Replicate without copying an account's rules

A person, a company and a mascot can all use this architecture. Each chooses its own voice, goals, languages, cadence, source priorities, reference hierarchy, research budget and approval boundaries. One brand's character canon, daily quotas and publishing authority are never defaults for another brand. A new user starts with a small verified draft batch and can change any creative guideline.

## Character motion / Movie set source update — 2026-11-05T02:20:21+00:00

The companion gains a free local character-motion kit and shared clip/film captions; Movie set organizes the existing private Library by project, and Assets separates source files from finished work. Optional structured cast/set/voice/camera metadata, q/tag search and explicit stylised-self classification preserve existing scopes, revisions and immutable real-person rights boundaries. Formats can reference the bundled runtime without linking a private project kit across projects. Rendering is local; the server never executes kits. The default-format SQL remains prepared/unapplied. See [current contracts, setup, privacy and acceptance](CHARACTER_MOTION_VIDEOS.md) and [Movie set data/UI flow](MOVIE_SET.md).
