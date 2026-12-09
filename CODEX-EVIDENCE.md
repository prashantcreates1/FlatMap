# FlatMap Codex Evidence Pack

**Creator** Prashant Nighojakar

**Project** Property marketing tours, flat availability and sales approvals

**Review date** 9 December 2026, India time

Start with the [judge guide](JUDGE-GUIDE.md), [public commit history](https://github.com/prashantcreates1/FlatMap/commits/main/), and [published runnable Windows preview 0.3.4](https://github.com/prashantcreates1/FlatMap/releases/tag/v0.3.4-preview).

## Eligibility and provenance

The owner built the original studio locally using Codex, according to the owner. The supplied folder had no Git history. [Baseline import](https://github.com/prashantcreates1/FlatMap/commit/424a3af) records the point at which existing source entered the public history. Subsequent commits record branding, performance, security, and judge-demo work. Workshop attendance, the entrant's one-month window, and the organizer's treatment of pre-existing code are unverified. The first and last lifecycle names come from the challenge material provided by the entrant. The six intermediate labels are provisional until the workshop guide is available.

## Submission requirements

| Requirement | Evidence |
| --- | --- |
| Solo project during the month from the workshop | The entrant reports a solo build with Codex. The workshop date, deadline and treatment of the imported baseline remain unverified. |
| Public repo with commit history and AGENTS.md | [Public source and history](https://github.com/prashantcreates1/FlatMap/commits/main/) and [AGENTS.md](AGENTS.md). |
| Codex Evidence Pack covering stages and models | This document links the working artifacts and records the model information found in session metadata. |
| Live URL or runnable release | The Windows preview packages the studio and a fictional sample. See the release and its SHA-256 below. Hosting the visitor tour for remote clients is outside this build. |

## Lifecycle coverage and depth · 30 points

| Stage | Decision and linked evidence |
| --- | --- |
| 1. Understand | Developers, sales teams, and buyers need a shared view of availability. Sales also need a traceable request when two people want the same flat. The problem comes from the entrant's description. The [public README](README.md#why-build-it) cites buyer research on connectivity, unit layout and tour preferences. First-party interviews, incident counts and measured time savings are unavailable. |
| 2. Plan | Scope the judged journey to one apartment. Start with location and gallery content, explore tower angles, choose a flat and trace its request into admin approval. The [judge guide](JUDGE-GUIDE.md) describes the observable outcome. |
| 3. Design | Keep stable apartment records separate from per-render outlines so the same flat status can appear on multiple views. The approval transaction locks the unit before reviewing the request to serialize competing approvals. See the [architecture](ARCHITECTURE.md), [schema](server/schema.sql), and [API](server/index.ts). |
| 4. Implement | The [viewer](server/viewer.ts), [editor](src/workspace.tsx), and [access controls](server/auth.ts) work together. The [performance and hardening commit](https://github.com/prashantcreates1/FlatMap/commit/7535808) shows the later work. The [marketing workflow commit](https://github.com/prashantcreates1/FlatMap/commit/fca77b8) connects tour setup and request IDs. The [demo generator](scripts/demo-project.mjs) builds a fictional location map, gallery, tower and inventory through the standard APIs. |
| 5. Test | The [release audit](scripts/audit-release.mjs) covers role permissions, media, enquiry attribution, two competing approvals, release and rebooking, and backup restore. The [browser audit](scripts/audit-browser.mjs) exercises user flows at seven viewport sizes. Current release checks cover the browser enquiry receipt, reopening the form, and an already open visitor tour reflecting an inventory update. Earlier Chrome and Edge audits passed on 0.1.2. The synthetic project also passed export, re-import, anonymous manifest, status, outline, and media checks. |
| 6. Review | Review found that the scene editor loaded during sign-in, API response caching needed a default, and the video range parser accepted oversized numerical bounds. The [hardening commit](https://github.com/prashantcreates1/FlatMap/commit/7535808) shows the changes and regression checks. |
| 7. Ship | The [Windows packaging script](scripts/build-windows.ps1) documents the build. The 0.3.1 Windows x64 executable passed the fresh-profile smoke test. SHA-256 of `FlatMap-0.3.1.exe` is `c3d118dca79d1974f55834552d9443a75aa5e29e4e2de75a27a6c8bead6a954a`. |
| 8. Automate | The [release audit](scripts/audit-release.mjs) starts an isolated app, exercises it, and cleans up the test schema. With `STUDIO_DEMO_OUTPUT` set to a new file path, it also generates and verifies the [synthetic judge scenario](scripts/demo-project.mjs) before writing the backup. |

## Codex capability use and fit · 25 points

| Capability used | Task and result |
| --- | --- |
| Repository inspection and terminal execution | Traced the app's routes, permissions, data model, and packaging. Ran dependency audits, production builds, isolated PostgreSQL checks, and Chromium checks. |
| Code editing and debugging | Split the heavier scene workspace into an on-demand chunk. Hardened private API responses, request logging, session cookie handling, and byte-range validation. |
| Browser verification and release tooling | Used Chrome and Edge automation to exercise visitor, sales, and admin flows. Verified the Windows preview through a clean-profile executable launch. |
| Repeatable fixture generation | Generated fictional drawings and created a demo through the standard project APIs, then re-imported its backup and checked public availability and outlines before delivery. |

## Model and reasoning-effort discipline · 20 points

The accessible Codex `turn_context` records for the repository import, packaging, audit, security and optimization follow-ups use **`gpt-6.2-sol` with `low` reasoning effort**. The recorded tasks involved focused edits and inspecting executable checks whose results could be verified with a build, test, or checksum. That explains why the chosen effort fit the work. It is a retrospective rationale. We have no contemporaneous model comparison or reasoned escalation record. The original build's model and effort remain unverified, and no historical values were inferred from source files.

## What to show a judge first

1. Open the [supplied Demo Tour](https://github.com/prashantcreates1/FlatMap/releases/download/v0.3.1-preview/Demo-Tour.tour-project.zip) to see the location, towers and availability overlays. Its import and published visitor manifest passed in an isolated test database.
2. Use the [judge walkthrough](JUDGE-GUIDE.md) to follow an available flat through enquiry, attribution and admin approval.
3. Compare the [existing-app import](https://github.com/prashantcreates1/FlatMap/commit/424a3af) with the [visitor and sales workflow changes](https://github.com/prashantcreates1/FlatMap/commit/fca77b8) and the [availability and enquiry regression checks](https://github.com/prashantcreates1/FlatMap/commit/73dcb96). These commits establish when the work entered the public repository. Workshop dates are needed to establish contest-window eligibility.

## Working result and engineering craft · 15 points

The initial JavaScript chunk decreased from 179.93 to 147.86 kB gzip, about 18%, after deferring the workspace until a scene opens. Production build, PostgreSQL integration checks, Chrome and Edge flow checks, and Windows first-launch smoke testing passed. Phone and tablet layouts were checked using emulation. The app runs locally on Windows. See the [judge guide](JUDGE-GUIDE.md) for the installed demo and the acceptance sequence.

The current executable bundles Node.js, the PostgreSQL runtime, and a synthetic project. The visitor refresh exchanges only apartment IDs and statuses. Buyer details and salesperson attribution remain in the authorized request workflow.

## Problem worth solving and originality · 10 points

FlatMap connects a property presentation to the flat-level sales workflow. Editors can configure the opening scene, show animated roads and photo landmarks, and build a gallery and rotating tower views. Buyers explore those views and enquire about a specific flat. Sales staff and admins use the same inventory when requesting, reviewing and blocking a flat. The demo shows how a decision on one record updates the visual inventory and how the competing approval check prevents conflicting results. The demo is fictional and establishes functional behavior. Commercial adoption and field outcomes remain unverified.

FlatMap stores salesperson attribution and the typed partner name today. Automated hold expiry, verified partner codes, commission accounting, and finalized sale workflows remain outside this preview.
