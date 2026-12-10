# HLM Provision Delivery Dashboard

Marine Personnel Department dashboard for the **Provision Delivery Feedback Survey**. MPD uploads the survey PDFs that vessels email in, and the dashboard shows supplier scores, criteria, trends, rejections and crew comments, with tabs for **Overview**, **Trends**, **Compare periods**, **Surveys by…**, **Vessel scores**, **Analysis**, **Action taken** (MPD actions and supplier responses, read-only here), the **Jun–Aug evaluation** comparison, a monthly **Executive summary** and a **Custom summary** for any date range (both export to PowerPoint). **Export report** downloads an Excel workbook of the current selection.

It runs on Netlify as one static page plus one small serverless function. Data is kept in **Netlify Blobs**, so everyone who opens the site sees the same records.

## What is in this repository

| Path | What it is |
| --- | --- |
| `public/index.html` | The dashboard page |
| `public/runtime.js` | Connects the page to the API: shared data, passcode sign-in, downloads, backup and restore |
| `public/404.html`, `favicon.svg`, `robots.txt` | Supporting files (the site asks search engines not to index it) |
| `netlify/functions/api.mjs` | The data API, stored in Netlify Blobs |
| `netlify/functions/seed-data.json` | Data exported from the Claude dashboard: 26 surveys (added to the site when the file changes) and the MPD actions and supplier responses shown on the **Action taken** tab |
| `netlify.toml` | Netlify settings: publish folder, Node version, security headers |
| `package.json`, `package-lock.json`, `.nvmrc` | Dependencies for the API (`@netlify/blobs`, Node 22) |

The starting data in `seed-data.json` includes vessel names, crew names (Chief Cook and Master), delivery note numbers and comments. Anyone who can see the repository can read it, so make the repository private if that should stay within HLM.

## Who can do what

There are no passcodes by default. Anyone with the site link can view every tab, upload survey PDFs, download or restore a backup of the surveys, and clear all data.

**MPD actions are read-only here.** MPD records actions and supplier responses on the Claude dashboard only. This site shows them on the **Action taken** tab, with no way to add, edit, close or delete them; the API refuses any change. See "Updating the Action taken tab" below.

If you later want to restrict access, add one or both of these in Netlify (**Project configuration → Environment variables**) and redeploy. No file changes are needed.

| Variable | Effect |
| --- | --- |
| `EDIT_PASSCODE` | Uploading, backups and clearing data need this passcode (**Sign in to edit**). Viewing stays open. |
| `VIEW_PASSCODE` | The dashboard asks for this passcode before showing anything. |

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

The first time the site runs, it loads the 26 surveys from `netlify/functions/seed-data.json`; when a newer file is committed, any surveys not already on the site are added. There is nothing to import. The **Action taken** tab always reads directly from that file.

This happens once per site. Records you later edit or delete are not put back, and redeploying does not reload them. To load a later backup of the surveys, click **Data** at the top right, then **Restore from backup…**. MPD actions in a backup file are ignored.

## Day-to-day use

- **Upload surveys:** **Upload survey PDFs**, then drop the PDFs (or a zip) from the vessel emails. Surveys already uploaded are skipped.
- **Monthly report:** the **Executive summary** tab. Pick the month, optionally filter by supplier, vessel or port, then **Export PowerPoint** or **Copy summary text**.
- **Updating the data:** on the Claude dashboard click **Download data file**, replace `netlify/functions/seed-data.json` in GitHub with it and commit. Netlify redeploys: the Action taken tab shows the latest entries and new surveys are added. Survey records already on the site are not changed (a survey deleted here comes back if it is still in the file).
- **Back up:** click **Data** at the top right, then **Download backup (.json)**. Do this regularly, and before **Clear all data**. Backup files are blocked from being committed by `.gitignore`.
- **Other people's changes** appear within 30 seconds, or straight away on reload.

## Updating the dashboard

Edit the files in GitHub (or push changes). Netlify redeploys automatically, and the data in Netlify Blobs is kept across deploys.

## Relationship to the Claude version

This is a separate copy of the dashboard that started from the Claude artifact, with its data as of 9 December 2026. The two do **not** sync. MPD actions are entered on the Claude dashboard and copied here through `seed-data.json`. Survey uploads made on one dashboard do not appear on the other, so upload surveys to both, or pick one as the main copy.

## Technical notes

- API routes: `/api/auth`, `/api/data/<responses|actions>[/<id>]`, `/api/backup`, `/api/restore`. `actions` is read-only (403 on any write). With no passcodes set, other reads and writes are open. When set, writes need the `x-edit-passcode` header and reads need `x-view-passcode`.
- If passcodes are used, they are compared as SHA-256 hashes in constant time and kept in the browser's local storage after sign-in, so sign out on shared computers.
- The page loads JSZip and jsPDF from `cdnjs.cloudflare.com`. The Content-Security-Policy in `netlify.toml` allows that host and nothing else outside the site.
- Limits: 200 KB per record, 5,000 records per restore. The dashboard loads up to 1,000 surveys and 1,000 action entries.
