# FlatMap

Created by Prashant Nighojakar.

[Windows judge release](https://github.com/prashantcreates1/FlatMap/releases/tag/v0.3.1-preview) · [Judge guide](JUDGE-GUIDE.md) · [Codex Evidence Pack](CODEX-EVIDENCE.md)

New to FlatMap? Select **Getting started** after signing in. Administrators can choose **Open sample project** to import the bundled Juniper Court example with fictional floor plans and inventory.

FlatMap is a property marketing and sales studio. Build the visitor journey from an opening image or video through animated connectivity maps, categorized landmarks, photo galleries, and rotating tower renders. Connect that presentation to flat enquiries, salesperson attribution, and admin block approvals. The editor uses React, TypeScript and Vite. Fastify serves the API, PostgreSQL stores projects and hotspots, and uploaded media is stored on disk.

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


## Project structure and flat inventory

1. Enter a project name and choose **Set up project**. Set the tower count, then enter each tower name, its floor count, its starting level number, and the typical flats per level. Expand **Edit, renumber or skip individual floors** for layouts with basements, podiums, skipped numbers or other exceptions. A level with zero flats still has its own scene. Use **Add floor** above the canvas to create a floor after setup. From a saved outline, **Create a new floor for this outline** links the new floor before you save the hotspot. Flat identifiers are generated from the floor number and the two-digit flat position, such as 1203 for the third flat on floor 12.
2. Choose **Generate project structure**. The studio creates Site overview, tower scenes, floor scenes and flat records. In the editor, choose **Site overview** or a building, then select a floor or flat only if you want to edit that level. **Close project** returns to the project list and keeps saved work.
3. Draw a hotspot and use **Link to**. The studio fills the name and type and links the destination. The overview opens towers, a tower or tower angle opens floors, and a floor plan opens apartments. The preview can navigate to generated records through its side menu before their outlines are drawn.
4. New flats start as Available unless you choose another setup preset. In **Apartment inventory**, select apartment tiles or a floor and apply the chosen status. Linked polygons use that record's status wherever the flat appears. A floor shows Available when any of its flats is Available. When all flats share another status the floor uses that status, and mixed statuses with no Available flats display as Unspecified. Each polygon can override the status color independently. Choose the polygon in the editor before changing or resetting its color.

For an older project, open **Set up towers, floors and apartments** and explicitly select any saved tower or floor scene to reuse. Its image, hotspot outlines, angles, and existing links are retained. Reuse each scene once. Unassigned scenes remain available as custom scenes. Existing manually entered hotspots can be linked to the new records by editing them, and old polygon statuses are kept on their original hotspots.

## Apply a typical floor

Set up one floor with its plan, linked apartment outlines, and apartment render images. Open **Apply typical floor**, select matching floors in the same tower, and apply. Geometry and renders are matched by apartment slot. Each floor keeps its own apartment records and inventory. Existing outlines and custom images are preserved.

## Apartment images and block requests

Open an apartment with an uploaded image and choose **Reuse this apartment image**. Select matching apartments in the same tower. Each destination can still have its own replacement image.

In an apartment preview, **Browse apartments** lets visitors jump between towers, floors, and apartments. **Block now** in the public tour saves an enquiry. In the Sales inventory, **Block now** submits a request for approval. An administrator can review it under **Block Now forms → Enquiries**. Approving an available apartment sets its inventory status to **Blocked** and rejects other pending requests for that apartment.

## Optional city and area views

In **Project settings → Visitor starting view**, enter a city name, an area or road name, or both. Choose the opening view and save. Open each map from the settings panel and upload its render. On a map, draw a hotspot and choose **Opens view** to link it to another stage. The viewer also provides a forward button and breadcrumbs. Map stages with no uploaded image are skipped at launch. Choose **Draw road** to trace an open line, set its color and description, and animate or reverse the arrows. Categorize map hotspots in the inspector. The visitor’s **Map legend** filters and describes the items drawn on that map.

## Create a preview

Use **Explore project**, the breadcrumbs, or **Explore towers** to move between views. Use the side arrows to switch between uploaded angles. **Filters** has apartment type buttons and sliders for size and price. A numeric price range matches when it overlaps the selected range. In tower and floor views, **Show all** under **Markings** reveals matching outlines and **Hide** clears the overlays while keeping hotspots clickable. Open **Floors** in a tower view to jump to a floor plan.

In **Project settings**, save an **Amenities or VR tour URL** to show the tour button in the visitor preview. **Hide controls** clears the navigation and panels for a cleaner view. **Fullscreen** expands the preview.


1. Create a project with its hierarchy. The studio adds a **Site overview** section.
2. Upload a PNG, JPEG, or WebP image up to 20 MiB.
3. Select **Draw hotspot**, click to place vertices, then click near the starting vertex or choose **Close outline**. Grid snap is optional.
4. Name the hotspot and select Tower, Floor, Unit, or Other. Save the hotspot. Reopen a saved hotspot to drag vertices, change its settings, or delete it.
5. Add sections and upload a separate image for each. Link a hotspot to a section using **Opens section**. For example, link a tower outline to a tower render, then link a floor outline to a floor plan.
6. Select **Preview project** to start at Site overview, or at the building if the project has one building and no site render. Choose a hotspot to follow its link or see its name and type. Use the scene breadcrumbs to go back.

Use **+** and **−** to zoom, **Fit** to reset, and **Pan** to drag around a zoomed render. Close a polygon and select **Add another shape to this hotspot** to add a disconnected region. Use **Save & draw next** to start a separate hotspot of the same type. Use the color picker to override the status color.

Coordinates are stored relative to the image and rendered as SVG paths. Replacing an image retains the hotspot coordinates, so check the outlines against the replacement. Save an in-progress hotspot before changing projects, sections, or modes.


## Render angles and availability

- Upload the full render to **Site overview**. Draw a separate **Tower** hotspot for each tower and assign it to the matching tower record. On the tower scene, use **Tower details** under Scene settings to save flat types, area range, and description. Preview hover shows those details and the tower’s inventory counts. Visitors can also select a tower from the side panel.
- In the tower section, draw its floor hotspots and link them to sections with floor plans. Use **Unit** hotspots on floor plans to show apartment availability.
- Add the main tower image first. Choose **Upload render angles** and select the remaining images together. They are added in natural filename order. In preview, use the angle arrows or drag across the image to step through the sequence. Trace each viewpoint and assign its outlines to the same floor or flat records so inventory changes stay in sync.


### Manage availability from the apartment map

1. Open **Apartment inventory** and select a tower.
2. Click apartment numbers, or click a floor name to select all its apartments.
3. Choose the new status and click **Apply status**. Changes appear on linked outlines across all tower angles.
4. Select one apartment to edit its type or open its scene.

### Link the visitor views

On **Site overview**, draw one outline for each building and link it to the corresponding tower. Hover over a tower or focus it with the keyboard to reveal its saved inventory outlines in preview. Site overview opens the tower, while floor navigation lives inside the tower.

Open the tower scene and upload its main render, then upload five alternate angle images for a six-view rotation. Create floor outlines on those angles and link them to floor plans.

### Divide a building outline into floors

Choose **Divide outline into floors**, trace the full occupied area, and click **Close outline**. Pick the highest and lowest visible floors and check the preview. You can also open a saved single-shape tower outline and choose **Divide this outline**. Save the floor rows after checking the preview.

After closing the outline, choose the top and bottom floor. Rows follow the outline’s top and bottom edges. Put a point at the building corner on both edges so the preview can follow the turn. Check the preview before saving. If the floor range already has saved outlines, turn on **Replace saved rows for these floors** only if you want to update them.

Use **Add point** on a saved outline to insert a corner. Shift-click several points to move them together, press **Delete** to remove the selected points, and use **Ctrl+Z** or **Ctrl+Y** for geometry changes in the current draft.

Under **Apartment inventory**, enter or choose an apartment type such as 2BHK or 3BHK and press Enter or leave the field to save it. Types appear in the tower hover card and the apartment preview.

## Local data and security

The studio and PostgreSQL bind to loopback. The API enforces account roles, project access, and publication status, and validates origins, upload formats, and project ownership of section links. Public deployment still needs HTTPS, a production host configuration, and a publishing review.

Keep `.env` private. Git ignores it, the database, and the media files. For backups, stop the studio and PostgreSQL before copying `.local` and `.env` together. Media access goes through a storage interface with a local disk implementation so a future adapter can use cloud storage.

## Planned milestones

- Bézier pen handles and additional snapping for curved outlines.
- Editable SVG path import and color-ID mask tracing.
- Reusable floor templates and Excel inventory import.
- Hashtag Immersive tour package integration.
- Offline and static publishing with packaged media and inventory snapshots, followed by online publishing with live inventory.

