# AGENTS.md

## Work in this repo

FlatMap imports the existing Hashtag Property Studio Windows application. The React editor and visitor UI live in `src/`. Fastify, PostgreSQL access, media and auth live in `server/`. Shared types live in `shared/`. Use the project README for setup and packaging.

Use Node.js 24 or newer. On Windows run `npm.cmd ci` and `npm.cmd run build`. Run `npm.cmd run db:setup` and `npm.cmd run dev` for local development. With the isolated application database available, run `node scripts/audit-release.mjs`. Set `STUDIO_AUDIT_BROWSER` to a Chromium executable to include browser checks. Use fixture data for demonstrations.

Keep apartment IDs and availability consistent across all views and angles. Check inventory writes and request approvals against project membership and role permissions. Preserve transactional behavior when multiple requests target the same flat. Keep customer and attribution records within authorized routes.

Keep environment credentials, database clusters, local media, real project backups, real customer details, and unredacted session logs out of commits. Document model and reasoning effort only when verified. Keep original build work and challenge-period work identifiable in commit history and the evidence pack.
