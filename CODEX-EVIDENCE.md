# FlatMap Codex Evidence Pack

## Submission status

This pack documents the existing local Hashtag Property Studio baseline reviewed on 8 December 2026 for the proposed FlatMap entry. The original source folder contained no Git repository. The baseline commit dates the import and does not date the original development. Workshop attendance, the personal submission window, and the organizer's treatment of prior work remain unverified. Refer to the workshop materials for the exact names, order, and required artifacts for the eight stages. The working stage map below uses provisional names for the six middle stages.

## Lifecycle evidence

| Stage | Evidence in the baseline | Next evidence to collect during the challenge |
| --- | --- | --- |
| 1. Understand | [README](README.md) describes unit availability, role-specific requests, and buyer enquiries. The original user research is unavailable. | Record a real example of a stale availability update or disputed attribution and define success criteria. |
| 2. Plan | [Architecture](ARCHITECTURE.md) documents the authoring roadmap and a small acceptance project. | Capture the scope decision and acceptance criteria for booking and verified partner attribution. |
| 3. Design | [Schema](server/schema.sql), [shared model](shared/model.ts), and [architecture](ARCHITECTURE.md) document stable inventory records and per-render geometry. | Capture booking states, actor permissions, and the rule for resolving competing claims. |
| 4. Implement | [Editor](src/main.tsx), [API](server/index.ts), [viewer](server/viewer.ts), and [access controls](server/auth.ts) implement the local studio, public tour and request workflow. | Link challenge-period commits and the Codex turns used to implement the chosen scope. |
| 5. Test | [Release audit](scripts/audit-release.mjs) includes concurrent approval, sales visibility, media, and backup checks. [Browser audit](scripts/audit-browser.mjs) contains browser checks. A clean dependency install and production build passed with dependency annotation and bundle-size warnings. The full PostgreSQL and Chrome audit passed, including role and session checks, public tour navigation, enquiry attribution, competing admin approvals, release and rebooking, backup restore, and four responsive viewport sizes. | Attach challenge-period audit and demo results for the new workflow. |
| 6. Review | [Architecture and reference audit](ARCHITECTURE.md) is available. Original code review records are unavailable. | Record findings, fixes, and verification for authorization, inventory consistency, and customer-data handling. |
| 7. Ship | [Windows packaging script](scripts/build-windows.ps1) and [run instructions](README.md) exist. The original Windows executable passed its `--fresh-smoke-test` on 8 December 2026 with exit code 0. The test used a temporary profile and database. The renamed FlatMap Windows executable also passed first-launch smoke testing with exit code 0. | Attach the runnable preview in the submission and rerun the clean-profile check after challenge work. |
| 8. Automate | Existing scripts bootstrap PostgreSQL and run build and release checks. An automated hold expiry workflow is not demonstrated by the baseline. | Demonstrate one challenge-period automation and its verification. |

## Codex models and reasoning settings

The owner reports building the baseline with Codex. No matching original build-session metadata was verified in the accessible local records reviewed. Model IDs, reasoning settings and task-level capability usage for original development are **unverified**. An unrelated or current audit session cannot establish which models built the original app.

The 8 December 2026 preparation session records `gpt-6.2-sol` at `low` effort for repository inspection, build verification and evidence preparation. This entry documents the current audit only. The record does not expose the original model selection decisions.

For each new challenge task record the date, lifecycle stage, task, Codex capability, model ID, effort as shown by the session, reason for that choice, outcome, and links to the commit and verification artifact. Use a redacted excerpt or metadata record as provenance. Add historical entries only when original session evidence is available.

## Scope demonstrated by the existing app

The studio supports tower and floor authoring, linked flat status overlays, project-specific roles, visitor tours, salesperson-attributed enquiry links, and requests that an admin can approve to block available stock. The existing request form captures a channel-partner name. Verification of a unique partner code, commission accounting, an expiring hold, and a finalized sale workflow are separate product work. The original documentation mixes an architectural snapshot with newer local publishing behavior. Consult the implementation for current behavior.

## Verified Windows preview

The Windows x64 package includes Node.js and PostgreSQL. It was built from the renamed FlatMap source and tested with a fresh temporary profile and database. SHA-256 for FlatMap.exe is `9466f614acc27121d5f5a72c4b3a14c37be08b3b1affb0f1b50764da84696e62`.

## FlatMap 0.1.2 verification

The 9 December 2026 production build reduced the initial JavaScript chunk from 179.93 KiB to 147.86 KiB gzip by deferring the scene workspace. The PostgreSQL, Chrome, and Edge release audits passed. Browser checks covered phone, tablet, and desktop layouts at seven viewport sizes, alongside public navigation, admin approvals, and sales requests. Dependency auditing reported no known advisories for the locked dependency graph at the time of the check.

This release adds no-store API defaults with overrides for validated media caching, strips query strings from request logs, bounds rate-limit state, and rejects invalid video byte ranges. The Windows x64 executable passed a fresh-profile smoke test. SHA-256 for FlatMap-0.1.2.exe is 2e7517ee79fdfe7bb91cc875fc77fa98c7f71d9528bdb29dbb0d87d88ed4536e.
