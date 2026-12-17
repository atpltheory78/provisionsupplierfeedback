// HLM Provision Delivery Dashboard — data API (Netlify Function + Netlify Blobs)
//
// View-only: anyone with the link can view; nothing can be uploaded, changed or cleared here.
// The one exception: the supplier can enter remedial actions on the "Remedial action taken by supplier" tab.
// No passcode is needed; an entry can only be removed from the browser that made it.
// Surveys and MPD actions come from seed-data.json (downloaded from the Claude dashboard).
// Optional locks: set EDIT_PASSCODE to require a passcode for changes, VIEW_PASSCODE for viewing.
//
// Routes (all under /api):
//   GET    /api/auth                    -> { viewRequired, view, supplierEnabled, supplier }
//   POST   /api/remedial                -> supplier adds a remedial action      (x-supplier-token identifies the browser)
//   DELETE /api/remedial/:id            -> removes an entry made with the same x-supplier-token
//   GET    /api/data/:collection        -> { docs: [{ id, data }] }      (view passcode if set)
//   PUT    /api/data/:collection/:id    -> replace a record              (edit passcode)
//   PATCH  /api/data/:collection/:id    -> merge fields into a record    (edit passcode)
//   DELETE /api/data/:collection/:id    -> delete a record               (edit passcode)
//   GET    /api/backup                  -> every record, as one JSON     (edit passcode)
//   POST   /api/restore                 -> load survey records from a backup file (MPD actions are skipped)
//
// Environment variables (Netlify > Site configuration > Environment variables):
// MPD actions are read-only here: they are recorded on the Claude dashboard and served
// from seed-data.json, so they update when that file is refreshed and the site redeploys.
//
//   EDIT_PASSCODE  optional. If set, uploading surveys, recording MPD actions, backups and clearing data need it.
//   VIEW_PASSCODE  optional. If set, the dashboard can only be opened with this passcode.

import { getStore } from "@netlify/blobs";
import { createHash, timingSafeEqual, randomBytes } from "node:crypto";
// seed-data.json sits at the top level of the repo, where GitHub's "Upload files" puts it.
import seed from "../../seed-data.json" with { type: "json" };

const COLLECTIONS = new Set(["responses", "actions", "remedial"]);
const MAX_REMEDIAL = 3000;
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_DOC_BYTES = 200_000;
const MAX_RESTORE_DOCS = 5000;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

function same(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !b) return false;
  const x = createHash("sha256").update(a).digest();
  const y = createHash("sha256").update(b).digest();
  return timingSafeEqual(x, y);
}

function access(req) {
  const editRequired = !!process.env.EDIT_PASSCODE;
  const editPass = editRequired && same(req.headers.get("x-edit-passcode") || "", process.env.EDIT_PASSCODE);
  const viewRequired = !!process.env.VIEW_PASSCODE;
  const view = !viewRequired || editPass || same(req.headers.get("x-view-passcode") || "", process.env.VIEW_PASSCODE);
  // With no EDIT_PASSCODE, anyone who can view can also edit.
  const edit = view && (!editRequired || editPass);
  const supplierEnabled = true;
  const supplier = view;
  return { viewRequired, view, editRequired, edit, supplierEnabled, supplier };
}

async function readBody(req) {
  const text = await req.text();
  if (text.length > MAX_DOC_BYTES * 50) throw Object.assign(new Error("Request too large"), { status: 413 });
  try { return JSON.parse(text || "null"); }
  catch { throw Object.assign(new Error("Invalid JSON"), { status: 400 }); }
}

function checkDoc(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw Object.assign(new Error("Record must be a JSON object"), { status: 400 });
  if (JSON.stringify(data).length > MAX_DOC_BYTES) throw Object.assign(new Error("Record too large"), { status: 413 });
}

const READ_ONLY = new Set(["responses", "actions"]);
const seedDocs = (c) => Object.entries((seed && seed[c]) || {}).map(([id, data]) => ({ id, data }));

async function listCollection(store, collection) {
  if (READ_ONLY.has(collection)) return seedDocs(collection);
  const { blobs } = await store.list({ prefix: collection + "/" });
  const docs = [];
  for (let i = 0; i < blobs.length; i += 50) {
    const chunk = blobs.slice(i, i + 50);
    const got = await Promise.all(chunk.map((b) => store.get(b.key, { type: "json" })));
    got.forEach((data, j) => { if (data) docs.push({ id: chunk[j].key.slice(collection.length + 1), data }); });
  }
  return docs;
}

// Load the survey records bundled in seed-data.json. Runs on the first request after each new
// seed-data.json (its exportedAt changes); only surveys not already stored are added, none are overwritten.
const SEED_KEY = "meta/seeded";
let seeded = false;
async function ensureSeeded(store) {
  if (seeded) return;
  const mark = await store.get(SEED_KEY, { type: "json" });
  if (mark && mark.source === (seed && seed.exportedAt)) { seeded = true; return; }
  let n = 0;
  for (const [id, data] of Object.entries((seed && seed.responses) || {})) {
    if (!ID_RE.test(id)) continue;
    if (await store.get(`responses/${id}`, { type: "json" })) continue;
    await store.setJSON(`responses/${id}`, data); n++;
  }
  await store.setJSON(SEED_KEY, { at: new Date().toISOString(), loaded: n, source: seed && seed.exportedAt });
  seeded = true;
}

// Core handler, separated from Netlify wiring so it can be tested with any store.
export async function handle(req, store) {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/(\.netlify\/functions\/)?api\/?/, "").split("/").filter(Boolean);
  const a = access(req);

  try {
    await ensureSeeded(store);
    if (parts[0] === "auth" && req.method === "GET") return json(a);

    if (parts[0] === "data") {
      const [, collection, id] = parts;
      if (!COLLECTIONS.has(collection)) return json({ error: "Unknown collection" }, 404);

      if (req.method === "GET" && !id) {
        if (!a.view) return json({ error: "View passcode required" }, 401);
        const docs = await listCollection(store, collection);
      if (collection === "remedial") docs.forEach((d) => { if (d.data) delete d.data.tokenHash; });
      return json({ docs });
      }
      if (READ_ONLY.has(collection) || collection === "remedial")
        return json({ error: "This dashboard is view-only. Surveys and MPD actions are managed on the Claude dashboard." }, 403);
      if (!id || !ID_RE.test(id)) return json({ error: "Invalid record id" }, 400);
      if (!a.edit) return json({ error: a.view ? "Edit passcode required" : "View passcode required" }, 401);
      const key = `${collection}/${id}`;

      if (req.method === "PUT") {
        const data = await readBody(req); checkDoc(data);
        await store.setJSON(key, data);
        return json({ ok: true, id });
      }
      if (req.method === "PATCH") {
        const patch = await readBody(req); checkDoc(patch);
        const cur = await store.get(key, { type: "json" });
        if (!cur) return json({ error: "Record not found" }, 404);
        const next = { ...cur, ...patch }; checkDoc(next);
        await store.setJSON(key, next);
        return json({ ok: true, id });
      }
      if (req.method === "DELETE") {
        await store.delete(key);
        return json({ ok: true, id });
      }
      return json({ error: "Method not allowed" }, 405);
    }

    if (parts[0] === "remedial") {
      if (!a.supplier) return json({ error: "View passcode required" }, 401);
      const token = String(req.headers.get("x-supplier-token") || "");
      if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return json({ error: "Missing browser token" }, 400);
      const tokenHash = createHash("sha256").update(token).digest("hex");
      if (req.method === "POST" && !parts[1]) {
        const b = await readBody(req) || {};
        const str = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
        const vessel = str(b.vessel, 60), ddate = str(b.ddate, 10), date = str(b.date, 10), text = str(b.text, 2000), name = str(b.name, 80);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(ddate) || (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))) return json({ error: "Invalid date" }, 400);
        if (!vessel || !text) return json({ error: "Vessel and remedial action are required" }, 400);
        // the entry must belong to a survey on this site
        const resp = seedDocs("responses").find((d) => d.id === str(b.respId, 80));
        if (!resp || !resp.data || resp.data.ddate !== ddate) return json({ error: "No survey for that vessel and delivery date" }, 400);
        const { blobs } = await store.list({ prefix: "remedial/" });
        if (blobs.length >= MAX_REMEDIAL) return json({ error: "Too many entries" }, 413);
        const id = randomBytes(10).toString("hex"), now = new Date().toISOString();
        const rec = { type: "supplier", parentId: "", respId: resp.id, vessel, ddate, date: date || now.slice(0, 10), via: "Entered by the supplier", text, by: "name:" + (name || "Supplier"), at: now, updatedAt: now, fromSupplier: true, tokenHash };
        await store.setJSON("remedial/" + id, rec);
        return json({ ok: true, id });
      }
      if (req.method === "DELETE" && parts[1] && ID_RE.test(parts[1]) && !parts[2]) {
        const cur = await store.get("remedial/" + parts[1], { type: "json" });
        if (!cur) return json({ error: "Entry not found" }, 404);
        if (cur.tokenHash !== tokenHash) return json({ error: "Only the browser that made this entry can remove it." }, 403);
        await store.delete("remedial/" + parts[1]);
        return json({ ok: true });
      }
      return json({ error: "Method not allowed" }, 405);
    }

    if (parts[0] === "backup" || parts[0] === "restore")
      return json({ error: "This dashboard is view-only. Surveys and MPD actions are managed on the Claude dashboard." }, 403);

    if (parts[0] === "backup" && req.method === "GET") {
      if (!a.edit) return json({ error: "Edit passcode required" }, 401);
      const out = { format: "hlm-dashboard-backup", version: 1, exportedAt: new Date().toISOString() };
      for (const c of COLLECTIONS) out[c] = Object.fromEntries((await listCollection(store, c)).map((d) => [d.id, d.data]));
      return json(out);
    }

    if (parts[0] === "restore" && req.method === "POST") {
      if (!a.edit) return json({ error: "Edit passcode required" }, 401);
      const body = await readBody(req);
      if (!body || body.format !== "hlm-dashboard-backup") return json({ error: "Not a dashboard backup file" }, 400);
      let n = 0, skipped = 0;
      for (const c of COLLECTIONS) {
        const entries = Object.entries(body[c] || {});
        if (n + entries.length > MAX_RESTORE_DOCS) return json({ error: "Backup has too many records" }, 413);
        for (const [id, data] of entries) {
          if (READ_ONLY.has(c) || !ID_RE.test(id)) { skipped++; continue; }
          try { checkDoc(data); } catch { skipped++; continue; }
          await store.setJSON(`${c}/${id}`, data); n++;
        }
      }
      return json({ ok: true, restored: n, skipped });
    }

    return json({ error: "Not found" }, 404);
  } catch (e) {
    return json({ error: e.message || "Server error" }, e.status || 500);
  }
}

export default async (req) => handle(req, getStore({ name: "hlm-dashboard", consistency: "strong" }));

export const config = { path: ["/api", "/api/*"] };
