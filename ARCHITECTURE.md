# Studio architecture and reference audit

## What the reference shows

[ONE DXP Inventory](https://master.d1aoujptwglt7e.amplifyapp.com/india/delhi/dwarka-expressway/smart-world) presents a site render, tower hover highlights and summary, a tower view with angle navigation and inventory colors, and floor plans with apartment outlines. The public HTML returned HTTP 200 and advertised one JavaScript bundle. That bundle contains React DOM and polygon-related strings. Those signals do not establish its renderer, authoring method, asset format for any particular tower, or backend implementation. A public search for the deployment hostname and project name did not locate a matching repository.

## Authoring decisions

1. **Site overview.** Upload the site render and draw a single selectable outline for each tower. Hover reveals details from inventory. Floors are navigable from the tower's sidebar as soon as their records exist. Floor images appear after upload.
2. **Tower views.** Upload rendered angles in order. The same floors and apartments are used in every view. Use **Divide outline into floors** only on views that need clickable overlays. Each still image owns its projected geometry. The render sequence provides ordered viewpoints.
3. **Floor plans.** Upload a plan, draw apartment outlines when needed, and link them to apartment records. Manage types and availability under **Apartment inventory**.
4. **Bulk authoring.** Treat render-derived region IDs as a future input format. A renderer can export registered masks for identifiable objects, which avoids guessing where a floor falls from finished RGB images. This requires the original scene, stable object IDs, and matching cameras. [Blender render passes](https://docs.blender.org/manual/en/latest/render/layers/passes.html)

## Implemented boundaries

| Area | Responsibility |
| --- | --- |
| React authoring | Projects, hierarchy setup, image assignment, outline editing, outline division, and inventory |
| React preview | Read a project manifest, load geometry for the active view, show inventory and navigate between views |
| Fastify author API | Validate and persist changes, enforce project membership, and manage image uploads |
| Fastify viewer API | Serve read-only project manifests and view geometry, with scene membership checked on each request |
| PostgreSQL | Store the project hierarchy, inventory and stable scene links |
| Media adapter | Read and write local image assets behind a storage interface |

The current tables preserve existing project data. Given a project, a section record identifies the site, tower, floor, apartment, or custom scene. A tower angle refers to its base scene. An outline belongs to the specific render it was drawn on and can target a hierarchy record. Availability and apartment type live on apartment records. Changing apartment availability therefore updates the derived floor and tower summaries across all angles.

The viewer first requests `GET /api/viewer/projects/:project`, then requests `GET /api/viewer/projects/:project/scenes/:section` when a scene opens. The manifest and scene geometry use the same persisted IDs as the editor. Requests are local to the same workstation. Media is still served by the existing local path. Current routes do not provide an internet-facing publish or access-control boundary.

## Remaining architecture work

- Establish the export format for a registered render plus named geometry and verify it against a representative 3D source project.
- Add a packaged, read-only viewer for offline and static deployment, with a versioned manifest and media references.
- Extend inventory import and later provision a separately authenticated live inventory service. Keep developer and editor write access out of the public viewer.

A practical acceptance project is one site render, one tower with two angles, one floor plan and two apartment records. Changing one apartment status should update that tower on both angles, and site → tower → floor → apartment should also work via the sidebar without authored floor highlights.
