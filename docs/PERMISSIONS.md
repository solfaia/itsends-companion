# What an AI may do, and what happens when a permission is missing

Companion 0.89.0. Tests: `test/permissions.test.mjs`, `test/clip-calendar.test.mjs`.

A person chooses what each AI may do: *Create & publish*, *Create & plan*, *Autopilot*, *Read only*, or single permissions. Many start carefully with *Read only*. When they later say "post my new clips", the AI must know what is wrong and make it easy to change.

## Who can change it

Only a signed-in person, in Connections (`PUT /api/connectors/:id/scopes`). An AI's key can't change its own permissions, and the online connection can't either. A change counts at once: nothing is installed, no key is replaced and no app is restarted.

## What the AI knows

- `get_content_machine_status` returns `access`: `posting` is "not allowed", "each post waits for the person's yes" or "posts go out by themselves", with the link to change it.
- `get_clips_to_post` returns `cannotPlanYet` before anybody writes a caption.
- Every refused tool answers `connector_scope_required` with `message` (plain words), `missingScopes` (everything that is missing, not only the first), `permissionsUrl` and `next` (what the AI does now). The server gives the same answer, so older companions and the online connection have it too.

An AI that may plan but not publish is a choice, not an error. Its posts wait for the person's yes, and the AI is told not to push.

## The link

`<app>/app#connections?ai=<id>&allow=<permissions>`

1. It opens Connections with that AI and lists what it asks for. Opening it changes nothing.
2. The person presses **Allow**, **Allow, but I check each post** (plans, never publishes) or **Not now**.
3. The window says: go back to your AI and say "Try again".

It asks for everything the same job needs, so the person is asked once. It never asks for the right to connect or change accounts (`connections:admin`); unknown words are ignored. When an account has to be connected, the AI links to the Connections page instead, because that is always the person's own step. A link without `allow` opens the normal permissions of that AI, also to take some away. A person who is not signed in signs in first, and the request is still there: it is kept in that browser for one hour, only the AI's id and the permission names. A link for an AI that is not in this workspace says so.

The link holds no key and no secret. Somebody who sends it to a stranger achieves nothing: the id belongs to one workspace, and only its signed-in person can press Allow.

## Checked

In the real app with the real server code and made-up data (2026-12-23): phone 375 px and desktop 1440 px, dark and light, keyboard, reduced motion, signed in and signed out. Not yet with a real person who started with *Read only*.
