# HLM Provision Delivery Dashboard

Marine Personnel Department dashboard for the **Provision Delivery Feedback Survey**. This is the **view-only** copy for sharing: it shows supplier scores, criteria, trends, rejections and crew comments, with tabs for **Overview**, **Trends**, **Compare periods**, **Surveys by…**, **Vessel scores**, **Analysis**, **Remedial action taken by supplier**, **Previous remedial action taken** (MPD actions and supplier responses), the **Jun–Aug evaluation** comparison, a monthly **Executive summary** and a **Custom summary** for any date range (both export to PowerPoint). **Export report** downloads an Excel workbook of the current selection.

It runs on Netlify as one static page plus one small serverless function. Data is kept in **Netlify Blobs**, so everyone who opens the site sees the same records.

## What is in this repository

| Path | What it is |
| --- | --- |
| `public/index.html` | The dashboard page |
| `public/runtime.js` | Connects the page to the API (read-only data) and handles file downloads |
| `public/404.html`, `favicon.svg`, `robots.txt` | Supporting files (the site asks search engines not to index it) |
| `netlify/functions/api.mjs` | The data API, stored in Netlify Blobs |
| `netlify/functions/seed-data.json` | Data exported from the Claude dashboard: 26 surveys (added to the site when the file changes) and the MPD actions and supplier responses shown on the **Previous remedial action taken** tab |
| `netlify.toml` | Netlify settings: publish folder, Node version, security headers |
| `package.json`, `package-lock.json`, `.nvmrc` | Dependencies for the API (`@netlify/blobs`, Node 22) |

The starting data in `seed-data.json` includes vessel names, crew names (Chief Cook and Master), delivery note numbers and comments. Anyone who can see the repository can read it, so make the repository private if that should stay within HLM.

## Who can do what

**This site is view-only, except for supplier entry (below).** Anyone with the link can open every tab and export the Excel report, CSV, PDF and PowerPoint summaries. There is no **Upload survey PDFs**, **Download data file** or **Clear all data**, and no backup or restore menu; the API refuses every other change (403).

All surveys, MPD actions and supplier responses are managed on the Claude dashboard and reach this site through `seed-data.json` (see "Updating the data" below).

### Supplier entry

The supplier (Wrist Far East) records its remedial actions on the **Remedial action taken by supplier** tab. No passcode or setup is needed: they open the site, enter their name and company, and type the remedial action for each delivery waiting for a response.

Entries show straight away to everyone who opens the site, marked "Entered by" with the name given. An entry can only be removed from the browser that made it. Because no passcode is needed, anyone with the link could add an entry; check the names shown.

Supplier entries are kept on this site only (in Netlify Blobs). They do not reach the Claude dashboard.

To require a passcode before anything is shown, add `VIEW_PASSCODE` in Netlify (**Project configuration → Environment variables**) and redeploy.

## Set up

### 1. Put the files on GitHub

1. Create a repository on GitHub, for example `hlm-provision-dashboard` (private if the data should stay within HLM; see above).
2. Upload the contents of this folder (everything except `node_modules`, if present). On github.com you can drag the files and folders into **Add file → Upload files**, or with Git:

   ```bash
   git init
   git add .
   git commit -m "HLM Provision Delivery Dashboard"
   git branch -M main
   git remote add origin https://github.com/<your-account>/hlm-provision-dashboard.git
   git push -u origin main
   ```

### 2. Connect the repository to Netlify

1. In Netlify, choose **Add new project → Import an existing project → GitHub**, and pick the repository.
2. Leave the build settings as they are. They are read from `netlify.toml` (publish directory `public`, functions `netlify/functions`).
3. Deploy. The dashboard is ready as soon as the deploy finishes; there is nothing to configure.

Netlify Blobs needs no separate setup; it is available to every Netlify site.

### 3. Data

The first time the site runs, it loads the 26 surveys from `netlify/functions/seed-data.json`; when a newer file is committed, any surveys not already on the site are added. There is nothing to import. The remedial action tabs always read directly from that file.

## Day-to-day use

- **Monthly report:** the **Executive summary** tab. Pick the month, optionally filter by supplier, vessel or port, then **Export PowerPoint** or **Copy summary text**.
- **Updating the data:** on the Claude dashboard click **Download data file**, replace `netlify/functions/seed-data.json` in GitHub with it and commit. Netlify redeploys: the remedial action tabs shows the latest entries and new surveys are added. Survey records already on the site are not changed.

## Updating the dashboard

Edit the files in GitHub (or push changes). Netlify redeploys automatically, and the data in Netlify Blobs is kept across deploys.

## Relationship to the Claude version

This is a separate copy of the dashboard that started from the Claude artifact, with its data as of 9 December 2026. The two do **not** sync. Surveys are uploaded and MPD actions entered on the Claude dashboard, then copied here through `seed-data.json`.

## Technical notes

- API routes: `/api/auth`, `/api/data/<responses|actions>[/<id>]`, `/api/backup`, `/api/restore`. Every write, backup and restore returns 403. If `VIEW_PASSCODE` is set, reads need the `x-view-passcode` header.
- A view passcode, if used, is compared as a SHA-256 hash in constant time and kept in the browser's local storage.
- The page loads JSZip and jsPDF from `cdnjs.cloudflare.com`. The Content-Security-Policy in `netlify.toml` allows that host and nothing else outside the site.
- The dashboard loads up to 1,000 surveys and 1,000 action entries.
