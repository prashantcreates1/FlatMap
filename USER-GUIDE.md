# FlatMap product guide

## Try a sample project

1. Run the [Windows preview](https://github.com/prashantcreates1/FlatMap/releases/tag/v0.3.4-preview), leave the launcher open, and create an administrator if prompted. See the [Windows requirements](DEVELOPMENT.md#windows-executable).
2. Download the [Demo Tour ZIP](https://github.com/prashantcreates1/FlatMap/releases/download/v0.3.1-preview/Demo-Tour.tour-project.zip), import it with **Open project backup**, and select **Preview project**. Explore the location map, approach roads, tower views and availability overlays.
3. To practice the sales workflow with fictional data, choose **Getting started → Open sample project**. In Juniper Court, open **Juniper Tower → Level 12** and compare flats **1201**, **1202** and **1203**. Use the sales and admin steps below to try an enquiry or block request.

## 1. Create the project and set up team access

1. Sign in as an administrator or editor. Enter the project name and choose **Set up project**.
2. Enter tower names, starting levels, floor counts and typical flats per level. Use the individual floor settings for basements, podiums, skipped numbers or levels with no flats. Generate the structure to create the site overview, towers, floors and apartment records.
3. Add a project logo during setup or later under **Project settings**. Use that tab to rename the project, add towers and manage publication.
4. An admin can open **Team access**, create user accounts and assign projects.

| Role | Typical tasks |
| --- | --- |
| Administrator | Manage the team, create and edit projects, publish tours, review block requests and handle project backups. |
| Editor | Author assigned projects, maintain their inventory and publish their tours. |
| Sales | View assigned inventory, share a salesperson-specific tour link, submit a block request and see their own attributed requests. |
| Visitor | Explore a published tour and enquire about an available flat. |

## 2. Build the opening and neighborhood story

- In **Tour setup → Visitor starting view**, create or select opening scenes and arrange their order. Save the sequence before uploading visuals to a newly created scene. Use an opening image, a video or a location map. Video settings let you choose what happens when it ends.
- Open the scene in the **Scene editor**. Choose **Draw road** to trace an approach route. Set the color, direction, arrow style and animation. Add connected paths or lanes where appropriate.
- Use **Map library and project highlight** to manage reusable map items and place the project's entry point. Add landmark categories such as transit, school, mall or a custom category. The marker can use an icon, photo or gallery thumbnail. Add a description, photos and an optional animated connection arrow. Link the project highlight to the site overview.
- In **Visitor gallery and panels**, organize images and supported video links into categories. Set gallery and connectivity visibility, placement and default panel behavior by scene. Use the visitor's **Location & Connectivity** panel to filter the visible map items.
- In **Tour appearance**, choose panel style, colors, road arrows, landmark icons, compass and transitions. The studio’s Dark/Light switch is a separate viewing preference.

## 3. Link site, tower, floor and flat

1. Upload the site render to **Site overview**. Choose **Draw hotspot**, place the vertices, close the outline and choose **Link to**. Link each tower outline to its tower scene.
2. On the tower scene, upload its lead render. In **Tower details**, add configurations, area range and a description. **Upload render angles** adds alternate viewpoints in filename order. In the visitor view, use the angle controls or drag to rotate through uploaded stills. Draw each view’s outlines against its own render and link them to the same floor records.
3. Use **Divide outline into floors** for a multi-storey facade. Trace the occupied face, choose the visible top and bottom floors and check the preview before saving. Add individual floors using **Add floor** or create one directly from an outline.
4. Upload a floor plan, draw apartment outlines and link each to its flat. A hotspot can contain disconnected shapes. Saved outlines support vertex editing, custom appearance and color overrides. Check alignment after replacing an image.
5. Use **Apply typical tower**, **Apply typical or refuge floor plan** and **Reuse this apartment image** where layouts repeat. Review destination selections and replacement options before applying. The target floor retains its own apartments and inventory.
6. Set **North direction** per relevant scene. Where applicable, calibrate the step between render angles or apply it to linked scenes. The compass in the visitor tour uses those settings.

## 4. Configure flats and optional VR tours

- In **Apartment inventory**, select flats or a floor, apply a status, and set details such as 2 BHK or 3 BHK, area and indicative price. The palette controls how inventory appears. Updating a flat's status updates its linked outlines.
- For a flat, add a render and a separate 2D plan when useful. The flat's form settings can include facing, image layout, a heading, a note and contact details.
- Add an **Amenities or VR tour URL** under **Project settings** or a VR link on a specific scene or apartment. **Upload or choose a VR tour ZIP** integrates a compatible packaged tour. Tower rotation uses the render images uploaded to FlatMap.

## 5. Preview, publish and follow an enquiry

1. Use **Preview project** to test the opening, location filters, gallery, site, tower angles, floor and flat. Try availability filters, breadcrumbs, floor browsing and fullscreen where relevant.
2. Use **Project settings → Publish tour** to enable visitor access. In the Windows build, open the visitor link in a separate browser profile on the same computer. A visible tour refreshes flat statuses periodically and on focus. Reload the tour after editing media or scenes.
3. Visitors use **Enquire about this flat**. An assigned salesperson can send a **Block now** request from the Sales inventory. A salesperson's published tour link carries their referral code. New submissions return a reference ID, and the form accepts a typed channel-partner name.
4. An administrator opens **Block Now forms → Enquiries**, finds the request by ID or attribution, and approves or rejects it. Approval marks an available flat as **Blocked** and rejects competing pending requests. The app records enquiries, attribution and block decisions. Commission payouts and finalized sale records are outside this preview.
5. An admin can save a project backup from **Project actions** and reopen it from the Projects sidebar. Use the bundled Juniper Court sample for sharing or demonstration. Real backups can contain customer details and property media.

For setup, testing and packaging, see the [development guide](DEVELOPMENT.md).
