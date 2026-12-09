# HLM Provision Delivery Dashboard

Marine Personnel Department dashboard for the **Provision Delivery Feedback Survey**. MPD uploads the survey PDFs that vessels email in, and the dashboard shows supplier scores, criteria, trends, rejections and crew comments, with tabs for **Analysis**, **MPD actions** (including supplier responses recorded by MPD), the **Comparison with the Jun–Aug 2026 evaluation** and a monthly **Executive summary** that exports to PowerPoint.

It runs on Netlify as one static page plus one small serverless function. Data is kept in **Netlify Blobs**, so everyone who opens the site sees the same records.

## What is in this repository

| Path | What it is |
| --- | --- |
| `public/index.html` | The dashboard page |
| `public/runtime.js` | Connects the page to the API: shared data, passcode sign-in, downloads, backup and restore |
| `public/404.html`, `favicon.svg`, `robots.txt` | Supporting files (the site asks search engines not to index it) |
| `netlify/functions/api.mjs` | The data API, stored in Netlify Blobs |
| `netlify/functions/seed-data.json` | Starting data: 26 surveys and 7 MPD action entries, loaded automatically the first time the site runs |
| `netlify.toml` | Netlify settings: publish folder, Node version, security headers |
| `package.json`, `package-lock.json`, `.nvmrc` | Dependencies for the API (`@netlify/blobs`, Node 22) |

The starting data in `seed-data.json` includes vessel names, crew names (Chief Cook and Master), delivery note numbers and comments. Anyone who can see the repository can read it, so make the repository private if that should stay within HLM.

## Who can do what

| | Anyone with the link | Signed in with the edit passcode |
| --- | --- | --- |
| View all tabs, filter, export CSV/PDF | Yes | Yes |
| Upload survey PDFs | No | Yes |
| Record MPD actions and supplier responses | No | Yes |
| Clear all data, download or restore a backup | No | Yes |

Viewing is open to anyone with the link. To require a passcode for viewing as well, set `VIEW_PASSCODE` (see step 3).

Signing in asks for a name, which is shown on MPD action entries as "Entered by …". The passcode and name are remembered in that browser until **Sign out**.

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
3. Deploy.

Netlify Blobs needs no separate setup; it is available to every Netlify site.

### 3. Set the passcodes

In Netlify go to **Project configuration → Environment variables** and add:

| Variable | Required | Purpose |
| --- | --- | --- |
| `EDIT_PASSCODE` | Yes | Unlocks uploading, MPD actions, clearing and backups. Until it is set, the site is view-only. |
| `VIEW_PASSCODE` | No | If set, the dashboard asks for this passcode before showing anything. |

Use long passcodes (at least 12 characters) and share them only with MPD staff. After adding or changing a variable, go to **Deploys → Trigger deploy → Deploy site** so it takes effect.

### 4. Data

The first time the site runs, it loads the 26 surveys and 7 MPD action entries from `netlify/functions/seed-data.json`. There is nothing to import.

This happens once per site. Records you later edit or delete are not put back, and redeploying does not reload them. To load a later backup, sign in, click your name, then **Restore from backup…**.

## Day-to-day use

- **Upload surveys:** **Upload survey PDFs**, then drop the PDFs (or a zip) from the vessel emails. Surveys already uploaded are skipped.
- **Monthly report:** **Executive summary** (button at the top or the last tab). Pick the month, optionally filter by supplier, vessel or port, then **Export PowerPoint** or **Copy summary text**.
- **Record follow-up:** **MPD actions** tab. Use **Record action** next to a flagged delivery, then **Add supplier response** on the action when the supplier replies.
- **Back up:** click your name, then **Download backup (.json)**. Do this regularly, and before **Clear all data**. Backup files are blocked from being committed by `.gitignore`.
- **Other people's changes** appear within 30 seconds, or straight away on reload.

## Updating the dashboard

Edit the files in GitHub (or push changes). Netlify redeploys automatically, and the data in Netlify Blobs is kept across deploys.

## Relationship to the Claude version

This is a separate copy of the dashboard that started from the Claude artifact, with its data as of 9 December 2026. The two do **not** sync. Choose one as the working copy, so surveys and MPD actions are only entered in one place.

## Technical notes

- API routes: `/api/auth`, `/api/data/<responses|actions>[/<id>]`, `/api/backup`, `/api/restore`. Writes need the `x-edit-passcode` header; reads need `x-view-passcode` when `VIEW_PASSCODE` is set.
- Passcodes are compared as SHA-256 hashes in constant time. They are kept in the browser's local storage after sign-in, so sign out on shared computers.
- The page loads JSZip and jsPDF from `cdnjs.cloudflare.com`. The Content-Security-Policy in `netlify.toml` allows that host and nothing else outside the site.
- Limits: 200 KB per record, 5,000 records per restore. The dashboard loads up to 1,000 surveys and 1,000 action entries.
