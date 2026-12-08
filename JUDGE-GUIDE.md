# FlatMap judge guide

FlatMap lets property sales teams manage flat availability on the same interactive plans buyers use to explore a project. A salesperson's request carries their attribution. An administrator can approve a request and block the apartment atomically, even when two people have requested the same flat.

## Start the preview

1. Download **FlatMap-0.1.2-Compact.exe** and **Juniper-Court-Demo.tour-project.zip** from the [GitHub preview release](https://github.com/prashantcreates1/FlatMap/releases/tag/v0.1.2-preview).
2. Run the executable on 64-bit Windows with .NET Framework 4.8 and the x64 Visual C++ runtime. Keep the launcher window open. Create the first administrator if prompted.
3. On the project list, select **Open project backup** and choose the ZIP. Open **Juniper Court Demo**, then select **Preview project**. The backup contains fictional diagrams and unit states. It has no user accounts or enquiries.
4. Open **Juniper Tower**, **Level 12**, then **1201**. Compare it with **1202**, which is on hold, and **1203**, which is sold. The colored outlines come from each apartment's inventory record.
5. Return to the editor. Open **Apartment inventory**, select **1201**, and set it to **Blocked**. Reopen the preview and check the updated outline. Set it back to **Available** before exercising requests.

## Show sales and buyer views

From **Team access**, create a Sales account and assign it to Juniper Court Demo. Sign in as that account in a separate browser profile. Open the project's Sales inventory, then use **Block now** on **1201** with explicitly fictional buyer details, such as `buyer@example.invalid`. In the admin window, open **Block Now forms → Enquiries**, review attribution, and approve the request.

Use **Project settings → Publish tour** to open the visitor link in a private browser window on the same computer. Visitors can see availability and use the enquiry form. Sales accounts and private request details stay behind sign-in. The preview uses the local Windows studio, so the visitor URL points to this computer.

For repeatable evidence of two competing approvals, run `node scripts/audit-release.mjs` after starting the development database and building the app. The audit expects one approval to succeed and the other to return a conflict, then checks that the apartment is blocked and can be requested again after release. The main Evidence Pack links the implementation and release results.
