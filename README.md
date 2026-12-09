# FlatMap

**Property marketing and sales studio for residential developers.** Created by Prashant Nighojakar.

Take a buyer from an opening video or neighborhood map to a specific flat. Show how to reach the project, present amenities and tower views, display availability on the floor plan, and carry the buyer's enquiry or salesperson's block request into the same studio.

[Try the demo](#try-the-demo) · [Product guide](USER-GUIDE.md) · [Judge walkthrough](JUDGE-GUIDE.md) · [Codex Evidence Pack](CODEX-EVIDENCE.md) · [Run from source](DEVELOPMENT.md)

![FlatMap Demo Tour showing two tower renders with color-coded availability over the facade](docs/demo-tour.webp)

## Why build it?

A project presentation can show how a property looks while leaving the buyer to ask which flat the image refers to, whether it is still available, and whom to contact. If sales checks and approvals happen separately, the team has to keep them in sync. FlatMap links each visual outline to a flat record and brings requests for that flat into the same workflow.

In Colliers' 2026 India homebuying survey, roughly 75–80% of respondents highlighted unit size and layout, or social infrastructure and connectivity, as top considerations. Zillow's 2025 U.S. prospective-buyer research also found that 33% ranked the floor plan as the most important listing feature, and 20% ranked a 3D or virtual tour first. These are buyer-preference signals. FlatMap's impact on enquiry volume or conversion has yet to be measured. [Colliers India](https://www.colliers.com/en-in/research/homebuying-sentiment-survey-2026) · [Zillow Research](https://www.zillow.com/research/prospective-buyers-consumer-housing-trends-2025/)

## The workflow

| Step | What FlatMap does |
| --- | --- |
| **Set up the property** | Add a project logo and define towers, levels, flat configuration, area and indicative pricing. |
| **Tell the location story** | Build an opening sequence using images or video. Draw animated approach roads and add categorized landmarks, photos and project highlights. |
| **Build the interactive tour** | Link site, tower, floor and apartment outlines. Add render angles, galleries, compass settings and optional VR tours. |
| **Show and update availability** | Apply inventory statuses once and show them on linked views. Buyers can explore and enquire about a specific available flat. |
| **Review the sales handoff** | Attribute enquiries through a sales link. Assigned salespeople can submit block requests. Admins find requests by ID and review competing requests for the same apartment. |

## Try the demo

**[Download Demo Tour (.zip)](https://github.com/prashantcreates1/FlatMap/releases/download/v0.3.1-preview/Demo-Tour.tour-project.zip)**

1. In FlatMap, sign in as an administrator and select **Open project backup** in the Projects sidebar.
2. Choose the ZIP as downloaded, then open **Demo Tour → Preview project**.
3. Explore the opening media and Pune location scenes, follow the connectivity roads, then open **Site overview** and choose a tower to see availability overlays and floor navigation.

- **Bundled practice project**. Follow the [development setup](DEVELOPMENT.md). Sign in as an administrator and choose **Getting started → Open sample project → Preview project**. Juniper Court opens with a fictional connectivity map and gallery, then leads into tower rotation, floor plans and inventory.
- **Published Windows build**. Download the verified 0.1.2 executable and its matching sample ZIP. Open the ZIP from **Open project backup**. The current source contains newer branding and sales improvements. [Windows executable and matching sample](https://github.com/prashantcreates1/FlatMap/releases/tag/v0.1.2-preview)
- **Competition walkthrough**. Follow one flat from the opening map through an enquiry, sales attribution and admin approval. [Judge guide](JUDGE-GUIDE.md)

The Windows studio runs locally. A published tour can be previewed from a separate browser profile on the same machine. Sharing it with remote buyers requires a hosted deployment.
