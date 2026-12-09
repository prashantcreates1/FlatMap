# FlatMap judge guide

FlatMap is a property marketing and sales studio by Prashant Nighojakar. It brings location and amenities, interactive tower views, flat availability, and sales requests into one workflow.

## Open the demo

The [downloadable Demo Tour](https://github.com/prashantcreates1/FlatMap/releases/download/v0.3.1-preview/Demo-Tour.tour-project.zip) is the project shown in the README. Import it using **Open project backup**, then choose **Preview project** to explore its location scenes, tower renders and availability overlays. The steps below use the bundled Juniper Court project for a repeatable request and approval walkthrough.

1. To follow this guide with the current features, use the [development setup](DEVELOPMENT.md) or a Windows build of the current source. The [published 0.1.2 preview](https://github.com/prashantcreates1/FlatMap/releases/tag/v0.1.2-preview) includes a runnable executable and matching ZIP for an earlier inventory and approval demo. For that version, import the ZIP using **Open project backup**. Windows builds require 64-bit Windows, .NET Framework 4.8 and the x64 Visual C++ runtime.
2. If using a Windows executable, run it and keep the launcher window open. Create the first administrator if prompted. Click **Getting started → Open sample project** to import Juniper Court. The sample contains fictional diagrams, landmarks, and unit states.
3. Open **Tour setup** to see how the opening sequence, map library, gallery, and appearance are configured. Click **Preview project** to see the visitor version.

## Follow one flat from marketing to approval

1. Open the location scene. Use **Location & Connectivity** to explore the transit landmark and animated approach road. Open **Gallery** to browse the neighborhood and project images.
2. Open Juniper Court, choose **Juniper Tower**, and change the render angle. Open **Level 12** and compare **1201 Available**, **1202 Hold**, and **1203 Sold**.
3. Publish the tour in **Project settings**. In **Team access**, create a Sales account and assign it to the project. Open that account in a separate browser profile. Use its tour link to submit a fictional enquiry or use **Block now** from Sales inventory to request a block. Keep the request ID from the receipt.
4. In the admin window, open **Block Now forms → Enquiries**. Search by request ID and verify the sales attribution. Approve the block and check the visitor view updates without reopening the tour. A visible tour refreshes availability every 15 seconds and on focus.

The Windows release runs on the judge's computer. Its visitor link is local to that computer. The release audit also stages two competing approvals and checks that only one succeeds, then verifies that the apartment can receive requests again when released. See the [Codex Evidence Pack](CODEX-EVIDENCE.md) for technical evidence and eligibility details.
