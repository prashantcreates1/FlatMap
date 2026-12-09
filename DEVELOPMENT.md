# FlatMap development

React, TypeScript and Vite power the UI. Fastify serves the API, PostgreSQL stores records, and media is stored on disk. See the [product guide](USER-GUIDE.md) for usage.

## Windows executable

Run `./scripts/build-windows.ps1` on the Windows build machine to create `release/FlatMap.exe`. The executable bundles the production site, Node.js and PostgreSQL. Use 64-bit Windows with .NET Framework 4.8, the x64 Visual C++ runtime, and a browser. Double-click the executable to open the studio in your default browser and leave its console open while you work.

Use `--smoke-test` to verify startup with the standard data location. Use `--fresh-smoke-test` to verify initialization with a temporary profile and database on separate local ports.

The executable stores projects in `%LOCALAPPDATA%\DM Hashtag Interactive\Studio`. To bring an existing development project into the desktop studio, use **Save project backup** in the editor and **Open project backup** in the executable. The desktop edition uses local ports 4320, 4321 and 55433 so it can run alongside the development environment.

See [Architecture and reference audit](ARCHITECTURE.md) for the data model, viewer API and publishing roadmap.

## Run locally

Open PowerShell in this folder. Use Node.js 24 or newer and a locally installed PostgreSQL server. This workspace was built with Node.js 26 and PostgreSQL 19.

```powershell
npm.cmd ci
npm.cmd run db:setup
npm.cmd run dev
```

Open [the local studio](http://127.0.0.1:5173). Use the numeric loopback address. Vite listens on port 5173 and proxies API requests to Fastify on port 4310. Run `npm.cmd run db:setup` again if the local database has stopped. If PostgreSQL is installed in a different location, set `$env:POSTGRES_BIN` to the full path to its `bin` folder first.

A fresh install starts with an empty workspace. The optional Juniper Court sample demonstrates a fictional location map, gallery, rotating tower views, and flat availability. The executable contains the app, fictional sample assets, Node.js, and PostgreSQL. Your projects and customer data are stored in the local studio profile.

On first sign-in, create the administrator. Existing projects appear in that account automatically. Use **Team access** to create Editor and Sales accounts and assign projects. **Project settings → Publish tour** enables the public tour link. Sales accounts get a separate project link that attributes enquiries to their sales ID. Published tours load the current project when opened. A visible tour refreshes apartment availability every 15 seconds and when the window regains focus. Reload the tour after changing scenes or media.

### Release checks

After `npm run build`, run `node scripts/audit-release.mjs` with the local database running. The checks use a disposable database schema and media directory. To include headless Chromium checks, set `STUDIO_AUDIT_BROWSER` to the path of a Chrome or Chromium executable before running the script.

The database setup creates a dedicated, password-protected PostgreSQL cluster in `.local/postgres` on port 55432. It generates credentials in `.env` and provisions the `dm_hashtag` database with the non-superuser owner `dm_app`. Fastify creates the initial tables on startup. To inspect data in DBeaver, connect to host `127.0.0.1`, port `55432`, database `dm_hashtag`, user `dm_app`. Use the application password from `DATABASE_URL` in the local `.env` file.

Stop the studio with Ctrl+C. To stop the database, run:

```powershell
& 'C:/Program Files/PostgreSQL/19/bin/pg_ctl.exe' stop -D .local/postgres -m fast
```

To build and serve the bundled studio, stop the development server and run:

```powershell
npm.cmd run build
npm.cmd start
```

The bundled studio runs at [127.0.0.1:4310](http://127.0.0.1:4310).

## Local data and security

The studio and PostgreSQL bind to loopback. The API enforces account roles, project access, and publication status, and validates origins, upload formats, and project ownership of section links. Public deployment still needs HTTPS, a production host configuration, and a publishing review.

Keep `.env` private. Git ignores it, the database, and the media files. For backups, stop the studio and PostgreSQL before copying `.local` and `.env` together. Media access goes through a storage interface with a local disk implementation so a future adapter can use cloud storage.
