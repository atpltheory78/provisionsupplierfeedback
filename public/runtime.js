/* HLM Provision Delivery Dashboard — Netlify runtime adapter.
 *
 * The dashboard was first built as a Claude artifact, where it used a small runtime
 * (window.claude.use('db' | 'user' | 'downloads')). This file provides the same calls
 * on Netlify, backed by the /api function and Netlify Blobs, so the dashboard code
 * itself does not need to change.
 *
 *   db        shared records, refreshed every 30 s and straight after every change
 *   user      anyone can edit unless the site sets EDIT_PASSCODE; entries are signed with the name you give
 *   downloads saves CSV / PDF exports to the computer
 */
(function () {
  "use strict";
  const LS = {
    get(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } },
    set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} },
  };
  const K_EDIT = "hlm.editPasscode", K_VIEW = "hlm.viewPasscode", K_NAME = "hlm.name", K_SUP = "hlm.supplierToken", K_SUPNAME = "hlm.supplierName";
  const POLL_MS = 30000;

  const headers = (extra) => {
    const h = Object.assign({ "content-type": "application/json" }, extra || {});
    const e = LS.get(K_EDIT), v = LS.get(K_VIEW);
    if (e) h["x-edit-passcode"] = e;
    if (v) h["x-view-passcode"] = v;
    return h;
  };
  async function api(method, path, body) {
    const res = await fetch("/api/" + path, { method, headers: headers(), body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store" });
    let data = null; try { data = await res.json(); } catch (e) {}
    if (!res.ok) {
      const err = new Error((data && data.error) || ("Request failed (" + res.status + ")"));
      err.status = res.status; throw err;
    }
    return data;
  }

  /* ---------- auth state ---------- */
  let auth = { view: false, edit: false, viewRequired: false, editRequired: false };
  async function checkAuth() { auth = await api("GET", "auth"); return auth; }

  /* ---------- db: collections with live-ish snapshots ---------- */
  const subs = new Map(); // collection -> Set of {cb, err, order, limit}
  const cache = new Map(); // collection -> docs
  const inflight = new Map();

  function snapshotFor(sub, docs) {
    let list = docs.slice();
    if (sub.order) {
      const [f, dir] = sub.order;
      list.sort((a, b) => {
        const x = a.data[f], y = b.data[f];
        const c = x == null ? (y == null ? 0 : -1) : y == null ? 1 : String(x).localeCompare(String(y));
        return dir === "desc" ? -c : c;
      });
    }
    if (sub.limit) list = list.slice(0, sub.limit);
    return { docs: list.map((d) => ({ id: d.id, data: () => d.data })), size: list.length, empty: !list.length };
  }
  function refresh(collection) {
    if (inflight.has(collection)) return inflight.get(collection);
    const p = api("GET", "data/" + collection)
      .then((r) => {
        cache.set(collection, r.docs || []);
        (subs.get(collection) || []).forEach((s) => { try { s.cb(snapshotFor(s, r.docs || [])); } catch (e) { console.error(e); } });
      })
      .catch((e) => { (subs.get(collection) || []).forEach((s) => s.err && s.err(e)); })
      .finally(() => inflight.delete(collection));
    inflight.set(collection, p);
    return p;
  }
  function randomId() {
    const a = "abcdefghijklmnopqrstuvwxyz0123456789"; let s = "";
    const r = crypto.getRandomValues(new Uint8Array(20));
    r.forEach((n) => (s += a[n % a.length]));
    return s;
  }
  function docRef(collection, id) {
    id = id || randomId();
    const after = () => refresh(collection);
    return {
      id,
      async set(data) { await api("PUT", "data/" + collection + "/" + encodeURIComponent(id), data); after(); },
      async update(data) { await api("PATCH", "data/" + collection + "/" + encodeURIComponent(id), data); after(); },
      async delete() { await api("DELETE", "data/" + collection + "/" + encodeURIComponent(id)); after(); },
    };
  }
  function query(collection, order, limit) {
    return {
      orderBy(field, dir) { return query(collection, [field, dir || "asc"], limit); },
      limit(n) { return query(collection, order, n); },
      doc(id) { return docRef(collection, id); },
      onSnapshot(cb, err) {
        const s = { cb, err, order, limit };
        if (!subs.has(collection)) subs.set(collection, new Set());
        subs.get(collection).add(s);
        if (cache.has(collection)) setTimeout(() => cb(snapshotFor(s, cache.get(collection))), 0);
        refresh(collection);
        return () => subs.get(collection).delete(s);
      },
    };
  }
  const db = {
    collection: (name) => query(name),
    doc: (path) => { const [c, id] = String(path).split("/"); return docRef(c, id); },
  };
  setInterval(() => { if (!document.hidden) subs.forEach((_, c) => refresh(c)); }, POLL_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) subs.forEach((_, c) => refresh(c)); });

  /* ---------- user ---------- */
  const user = {
    // View-only copy: no uploads, data file downloads or clearing here.
    async canEdit() { return false; },
    // MPD actions are recorded on the Claude dashboard only, so the actions log is read-only here.
    async can(perm) { return false; },
    async id() { return auth.edit ? "name:" + (LS.get(K_NAME) || "MPD") : null; },
    async profiles(ids) {
      const out = {};
      (ids || []).forEach((i) => { out[i] = { name: String(i).startsWith("name:") ? String(i).slice(5) : "MPD" }; });
      return out;
    },
  };

  /* ---------- downloads ---------- */
  const downloads = {
    async save({ filename, data, mimeType }) {
      const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType || (/\.csv$/i.test(filename) ? "text/csv;charset=utf-8" : /\.pptx$/i.test(filename) ? "application/vnd.openxmlformats-officedocument.presentationml.presentation" : /\.pdf$/i.test(filename) ? "application/pdf" : "application/octet-stream") });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = filename || "download"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return { ok: true };
    },
  };

  /* ---------- small UI: sign-in, backup, restore ---------- */
  const css = `
  .rt-bd{position:fixed;inset:0;background:rgba(10,16,28,.55);display:flex;align-items:center;justify-content:center;padding:16px;z-index:80}
  .rt-box{background:var(--surface,#fff);color:var(--text,#1A1F29);border:1px solid var(--line,#D8DEE9);border-top:4px solid var(--steel,#2E75B6);border-radius:12px;max-width:420px;width:100%;padding:18px;display:grid;gap:10px;font:14px/1.45 var(--font,system-ui,sans-serif);box-shadow:0 14px 40px rgba(0,0,0,.35)}
  .rt-box h2{margin:0;font-size:16px}.rt-box p{margin:0;color:var(--muted,#5B6472);font-size:13px}
  .rt-box label{display:grid;gap:4px;font-size:12px;font-weight:600;color:var(--muted,#5B6472)}
  .rt-box input{font:inherit;color:inherit;background:var(--bg,#F2F5FA);border:1px solid var(--line,#D8DEE9);border-radius:8px;padding:8px 10px}
  .rt-row{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;align-items:center}
  .rt-err{color:var(--bad,#C62828);font-size:13px;font-weight:600;margin-right:auto}
  .rt-btn{border:1px solid var(--line,#D8DEE9);background:var(--surface,#fff);color:inherit;border-radius:8px;padding:7px 12px;cursor:pointer;font-weight:600;font:inherit}
  .rt-btn.go{background:var(--steel,#2E75B6);border-color:var(--steel,#2E75B6);color:#fff}
  .rt-menu{position:relative}.rt-pop{position:absolute;right:0;top:calc(100% + 6px);background:var(--surface,#fff);color:var(--text,#1A1F29);border:1px solid var(--line,#D8DEE9);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.2);min-width:220px;padding:6px;display:grid;z-index:70}
  .rt-pop button{background:none;border:0;text-align:left;padding:8px 10px;border-radius:7px;cursor:pointer;font:inherit;color:inherit}
  .rt-pop button:hover{background:var(--soft,#E9EEF6)}.rt-pop small{padding:6px 10px;color:var(--muted,#5B6472)}`;
  function el(t, a, ...kids) {
    const e = document.createElement(t);
    Object.entries(a || {}).forEach(([k, v]) => { if (v == null) return; if (k === "text") e.textContent = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); });
    kids.flat().forEach((c) => c != null && e.append(c));
    return e;
  }
  function dialog({ title, text, fields, ok, onOk, cancel = true }) {
    return new Promise((resolve) => {
      const err = el("span", { class: "rt-err", role: "status" });
      const inputs = fields.map((f) => el("input", { type: f.type || "text", id: "rt-" + f.k, autocomplete: f.ac || "off", value: f.v || "" }));
      const close = (v) => { bd.remove(); resolve(v); };
      const submit = async (ev) => {
        ev && ev.preventDefault();
        const vals = Object.fromEntries(fields.map((f, i) => [f.k, inputs[i].value.trim()]));
        err.textContent = "";
        try { const r = await onOk(vals); if (r !== false) close(vals); }
        catch (e) { err.textContent = e.message || "Something went wrong."; }
      };
      const form = el("form", { class: "rt-box", role: "dialog", "aria-modal": "true", onsubmit: submit },
        el("h2", { text: title }), text ? el("p", { text }) : null,
        fields.map((f, i) => el("label", { for: "rt-" + f.k }, f.l, inputs[i])),
        el("div", { class: "rt-row" }, err, cancel ? el("button", { type: "button", class: "rt-btn", onclick: () => close(null) }, "Cancel") : null,
          el("button", { type: "submit", class: "rt-btn go" }, ok)));
      const bd = el("div", { class: "rt-bd" }, form);
      document.body.append(bd);
      setTimeout(() => inputs[0] && inputs[0].focus(), 0);
    });
  }
  async function askName() {
    await dialog({
      title: "Your name",
      text: "Shown as “Entered by” on the MPD action entries you add. Saved in this browser only.",
      fields: [{ k: "name", l: "Name", v: LS.get(K_NAME), ac: "name" }],
      ok: "Save",
      onOk: async ({ name }) => { if (!name) throw new Error("Enter your name."); LS.set(K_NAME, name.slice(0, 80)); location.reload(); },
    });
  }
  async function signIn() {
    if (!auth.editRequired) return askName();
    await dialog({
      title: "Sign in to edit",
      text: "Needed to upload surveys, record MPD actions or clear data. Ask MPD for the edit passcode.",
      fields: [{ k: "name", l: "Your name (shown on MPD action entries)", v: LS.get(K_NAME), ac: "name" }, { k: "pass", l: "Edit passcode", type: "password", ac: "current-password" }],
      ok: "Sign in",
      onOk: async ({ name, pass }) => {
        if (!name) throw new Error("Enter your name.");
        if (!pass) throw new Error("Enter the edit passcode.");
        const prev = LS.get(K_EDIT); LS.set(K_EDIT, pass);
        const a = await checkAuth().catch(() => ({ edit: false }));
        if (!a.edit) { LS.set(K_EDIT, prev); throw new Error("That passcode is not correct."); }
        LS.set(K_NAME, name.slice(0, 80));
        location.reload();
      },
    });
  }
  function signOut() { LS.set(K_EDIT, ""); location.reload(); }
  async function backup() {
    const data = await api("GET", "backup");
    await downloads.save({ filename: "HLM_dashboard_backup_" + new Date().toISOString().slice(0, 10) + ".json", data: JSON.stringify(data, null, 1), mimeType: "application/json" });
  }
  function restore() {
    const inp = el("input", { type: "file", accept: ".json,application/json" });
    inp.addEventListener("change", async () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      try {
        const body = JSON.parse(await f.text());
        const n = Object.keys(body.responses || {}).length;
        if (!confirm(`Restore ${n} survey record(s) from ${f.name}?\n\nRecords with the same ID are overwritten; other records are kept. MPD actions are not restored here: they come from the Claude dashboard.`)) return;
        const r = await api("POST", "restore", body);
        alert(`Restored ${r.restored} survey record(s).`);
        location.reload();
      } catch (e) { alert("Could not restore: " + (e.message || e)); }
    });
    inp.click();
  }
  function mountMenu() {
    const host = document.querySelector("header.top .wrap"); if (!host) return;
    const wrap = el("div", { class: "rt-menu" });
    const nm = LS.get(K_NAME);
    const label = !auth.edit ? "Sign in to edit" : auth.editRequired ? "Signed in: " + (nm || "MPD") + " ▾" : "Data ▾";
    const btn = el("button", { type: "button", class: "hbtn", "aria-haspopup": "menu", "aria-expanded": "false" }, label);
    let pop = null;
    const closePop = () => { if (pop) { pop.remove(); pop = null; btn.setAttribute("aria-expanded", "false"); } };
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!auth.edit) return signIn();
      if (pop) return closePop();
      pop = el("div", { class: "rt-pop", role: "menu" },
        auth.editRequired ? el("small", { text: "Signed in as " + (nm || "MPD") }) : null,
        el("button", { type: "button", role: "menuitem", onclick: () => { closePop(); backup().catch((er) => alert(er.message)); } }, "Download backup (.json)"),
        el("button", { type: "button", role: "menuitem", onclick: () => { closePop(); restore(); } }, "Restore from backup…"),
        auth.editRequired ? el("button", { type: "button", role: "menuitem", onclick: signOut }, "Sign out") : null);
      wrap.append(pop); btn.setAttribute("aria-expanded", "true");
    });
    document.addEventListener("click", (e) => { if (pop && !wrap.contains(e.target)) closePop(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePop(); });
    wrap.append(btn); host.append(wrap);
  }
  async function viewGate() {
    await dialog({
      title: "HLM Provision Delivery Dashboard",
      text: "Enter the viewing passcode to open the dashboard.",
      fields: [{ k: "pass", l: "Viewing passcode", type: "password", ac: "current-password" }],
      ok: "Open dashboard", cancel: false,
      onOk: async ({ pass }) => {
        LS.set(K_VIEW, pass);
        const a = await checkAuth().catch(() => ({ view: false }));
        if (!a.view) { LS.set(K_VIEW, ""); throw new Error("That passcode is not correct."); }
      },
    });
  }

  /* ---------- supplier entry (Remedial action taken by supplier tab) ---------- */
  window.hlmSupplier = {
    // No passcode: the supplier just gives a name. A random token kept in this browser
    // lets the same browser remove its own entries.
    get enabled() { return true; },
    get signedIn() { return !!LS.get(K_SUPNAME); },
    name() { return LS.get(K_SUPNAME); },
    async signIn(_pass, name) { if (!name) throw new Error("Enter your name and company."); LS.set(K_SUPNAME, name); },
    signOut() { LS.set(K_SUPNAME, ""); },
    token() {
      let t = LS.get(K_SUP);
      if (!t) { const a = new Uint8Array(24); crypto.getRandomValues(a); t = Array.from(a, (b) => b.toString(16).padStart(2, "0")).join(""); LS.set(K_SUP, t); }
      return t;
    },
    async add(rec) {
      const res = await fetch("/api/remedial", { method: "POST", headers: headers({ "x-supplier-token": this.token() }), body: JSON.stringify(Object.assign({}, rec, { name: LS.get(K_SUPNAME) })), cache: "no-store" });
      const d = await res.json().catch(() => null); if (!res.ok) { const e = new Error((d && d.error) || "Request failed (" + res.status + ")"); e.status = res.status; throw e; }
      refresh("remedial"); return d;
    },
    async remove(id) {
      const res = await fetch("/api/remedial/" + encodeURIComponent(id), { method: "DELETE", headers: headers({ "x-supplier-token": this.token() }), cache: "no-store" });
      const d = await res.json().catch(() => null); if (!res.ok) throw new Error((d && d.error) || "Request failed (" + res.status + ")");
      refresh("remedial");
    },
  };

  /* ---------- boot ---------- */
  const ready = (async () => {
    await new Promise((r) => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", r, { once: true }) : r()));
    document.head.append(el("style", {}, css));
    try { await checkAuth(); } catch (e) { console.error("Auth check failed", e); }
    if (auth.viewRequired && !auth.view) await viewGate();
    // Data menu (backup / restore) removed: this copy is view-only.
  })();

  window.claude = {
    async use(name) {
      await ready;
      if (name === "db") return db;
      if (name === "user") return user;
      if (name === "downloads") return downloads;
      return null;
    },
  };
})();
