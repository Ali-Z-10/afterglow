/* Afterglow accounts: email and password sign-in (Supabase), and sync of courses, focus sessions
   and friend details. Videos and textbooks stay on the device. Runs after ag.js. */
(() => {
"use strict";
const cfg = window.AG_CONFIG || {};
if (!cfg.supabaseUrl || !cfg.supabaseKey) return;
const BASE = cfg.supabaseUrl.replace(/\/+$/, "");
const jget = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
// the database reorders object keys, so compare with keys sorted
const stable = v => Array.isArray(v) ? `[${v.map(stable).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ":" + stable(v[k])).join(",")}}`
  : JSON.stringify(v ?? null);
const hash = v => { const s = stable(v); let a = 0x811c9dc5; for (let i = 0; i < s.length; i++) a = Math.imul(a ^ s.charCodeAt(i), 16777619); return (a >>> 0).toString(36) + "." + s.length; };

/* ---------- sign-in ---------- */
let auth = jget("ag.auth");   // { access, refresh, expires, id, email }
async function call(path, { method = "GET", body, token, prefer } = {}) {
  const headers = { apikey: cfg.supabaseKey };
  if (token) headers.Authorization = "Bearer " + token;
  if (body) headers["Content-Type"] = "application/json";
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(BASE + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await r.text(); let j = null; try { j = text ? JSON.parse(text) : null; } catch (e) {}
  if (!r.ok) throw Object.assign(new Error((j && (j.msg || j.error_description || j.message)) || "Error " + r.status), { status: r.status });
  return j;
}
const keep = j => { auth = { access: j.access_token, refresh: j.refresh_token, expires: Date.now() + (j.expires_in || 3600) * 1000, id: j.user.id, email: j.user.email }; jset("ag.auth", auth); };
async function token() {
  if (!auth) throw new Error("Signed out");
  if (Date.now() < auth.expires - 60000) return auth.access;
  const newer = jget("ag.auth");   // another tab may have refreshed already
  if (newer && newer.expires - 60000 > Date.now()) { auth = newer; return auth.access; }
  try { keep(await call("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: auth.refresh } })); }
  catch (e) { if (e.status === 400 || e.status === 401 || e.status === 403) { signedOut(); throw new Error("Please sign in again"); } throw e; }
  return auth.access;
}
function signedOut() { auth = null; localStorage.removeItem("ag.auth"); draw(); }

/* ---------- what is on this device ---------- */
const FIELDS = ["id", "topic", "start", "end", "focusMs", "mode", "label", "subject", "segs", "device", "camera", "goalMin", "pomo", "completed", "thumb", "activity"];
const openDB = () => new Promise((ok, bad) => {
  const r = indexedDB.open("lockin", 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("sessions", { keyPath: "id" }); r.result.createObjectStore("clips"); };
  r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error);
});
const req = q => new Promise((ok, bad) => { q.onsuccess = () => ok(q.result); q.onerror = () => bad(q.error); });
async function localItems(db) {
  const items = new Map();
  for (const [id, c] of Object.entries(store.courses)) if (id !== "example") items.set("course/" + id, c);
  for (const s of await req(db.transaction("sessions").objectStore("sessions").getAll())) {
    const d = {}; for (const k of FIELDS) if (s[k] !== undefined) d[k] = s[k];
    items.set("session/" + s.id, d);
  }
  const friend = jget("ag.friend"); if (friend) items.set("pref/friend", friend);
  return items;
}

/* ---------- sync: compare this device, the account, and what both held last time ---------- */
async function remoteRows() {
  const rows = [], t = await token();
  for (let at = 0; ; at += 500) {
    const page = await call(`/rest/v1/ag_items?select=kind,id,data,deleted&order=kind,id&limit=500&offset=${at}`, { token: t });
    rows.push(...page); if (page.length < 500) return rows;
  }
}
// never swap data out from under a quiz or a running focus session
const busy = () => location.hash === "#focus" || !!document.querySelector("#quizBox .q, #focusWrap");
let running = null, lastSync = 0, problem = "";
function sync() { return running || (running = doSync().finally(() => { running = null; draw(); })); }
async function doSync() {
  if (!auth) return;
  try {
    const user = auth.id;
    let state = jget("ag.sync"); if (!state || state.uid !== user) state = { uid: user, at: {} };
    const rows = await remoteRows(), db = await openDB();
    const local = await localItems(db), remote = new Map(rows.map(r => [r.kind + "/" + r.id, r]));
    const sessionsHere = [...local.keys()].filter(k => k.startsWith("session/")).length;
    // the browser may have cleared the session database: fetch it again, don't delete it from the account
    const wiped = !sessionsHere && Object.keys(state.at).filter(k => k.startsWith("session/")).length > 1;
    const push = [], drop = [], pull = [];
    for (const key of new Set([...local.keys(), ...remote.keys(), ...Object.keys(state.at)])) {
      const cut = key.indexOf("/"), kind = key.slice(0, cut), id = key.slice(cut + 1), r = remote.get(key);
      const L = local.has(key) ? hash(local.get(key)) : null, R = r && !r.deleted ? hash(r.data) : null;
      let B = state.at[key] ?? null;
      if (wiped && kind === "session") B = null;
      if (L === R) { if (L) state.at[key] = L; else delete state.at[key]; continue; }
      const gone = r && r.deleted;
      if (R === B && L) push.push({ kind, id, data: local.get(key), deleted: false, key, h: L });
      else if (R === B && !L) drop.push({ kind, id, deleted: true, key });
      else if (L === B || !L) { if (R || gone) pull.push({ kind, id, key, data: R ? r.data : null, h: R }); else push.push({ kind, id, data: local.get(key), deleted: false, key, h: L }); }
      else if (gone) push.push({ kind, id, data: local.get(key), deleted: false, key, h: L });   // edited here after deleted elsewhere
      else if (B === null) pull.push({ kind, id, key, data: r.data, h: R });                      // first sign-in here: the account wins
      else push.push({ kind, id, data: local.get(key), deleted: false, key, h: L });              // both changed: keep what's on screen
    }
    if (!auth || auth.id !== user) return;
    const t = await token();
    for (const list of [push, drop]) for (let i = 0; i < list.length; i += 100) {
      const part = list.slice(i, i + 100), now = new Date().toISOString();
      await call("/rest/v1/ag_items?on_conflict=user_id,kind,id", { method: "POST", token: t, prefer: "resolution=merge-duplicates,return=minimal",
        body: part.map(({ key, h, ...row }) => ({ ...row, updated: now })) });
      for (const p of part) if (p.deleted) delete state.at[p.key]; else state.at[p.key] = p.h;
    }
    let changed = false;
    if (pull.length && !busy()) { await apply(db, pull, state); changed = true; }
    db.close();
    jset("ag.sync", state);
    lastSync = Date.now(); problem = "";
    if (changed) refresh();
  } catch (e) {
    problem = e.status === 404 ? "Your account works, but the database isn't set up yet." : "Couldn't sync just now.";
    console.warn("sync", e);
  }
}
async function apply(db, pull, state) {
  for (const p of pull) {
    if (p.kind === "course") {
      if (p.data) store.courses[p.id] = p.data; else delete store.courses[p.id];
    } else if (p.kind === "session") {
      const os = () => db.transaction("sessions", "readwrite").objectStore("sessions");
      const old = await req(os().get(p.id));
      if (p.data) await req(os().put({ ...old, ...p.data, id: p.id }));
      else {
        await req(os().delete(p.id));
        if (old && old.clip && old.clip.kind === "local") await req(db.transaction("clips", "readwrite").objectStore("clips").delete(old.clip.id));
      }
    } else if (p.id === "friend" && p.data) jset("ag.friend", p.data);
    if (p.data) state.at[p.key] = p.h; else delete state.at[p.key];
  }
  const ids = Object.keys(store.courses);
  if (!store.courses[store.current] || (store.current === "example" && ids.some(i => i !== "example"))) store.current = ids.find(i => i !== "example") || ids[0] || null;
  save();
}
function refresh() {
  if (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !dlg.contains(document.activeElement)) return;
  route();
}
async function localChanged() {
  const state = jget("ag.sync"); if (!state || state.uid !== auth.id) return true;
  const db = await openDB(), local = await localItems(db); db.close();
  const known = Object.keys(state.at).filter(k => k !== "course/example");
  return local.size !== known.length || [...local].some(([k, v]) => state.at[k] !== hash(v));
}
setInterval(async () => { if (auth && !document.hidden && await localChanged().catch(() => false)) sync(); }, 30000);
addEventListener("visibilitychange", () => { if (auth && !document.hidden && Date.now() - lastSync > 60000) sync(); });
addEventListener("hashchange", () => { if (auth && !busy() && Date.now() - lastSync > 60000) sync(); });

/* ---------- the button and the box ---------- */
const opener = document.createElement("button");
opener.className = "btn acct-open"; opener.type = "button";
const dlg = document.createElement("dialog");
dlg.className = "acct"; dlg.setAttribute("aria-label", "Your account");
document.querySelector("header.app .bar1").appendChild(opener);
document.body.appendChild(dlg);
const q = s => dlg.querySelector(s);
let mode = "in";
function draw() {
  opener.textContent = auth ? "Account" : "Sign in";
  if (!dlg.open) return;
  if (auth) {
    if (dlg.dataset.view !== "me") {
      dlg.dataset.view = "me";
      dlg.innerHTML = `<h2>Your account</h2><p class="who"></p><p class="small" role="status"></p>
        <p class="small">Courses and focus time follow your account. Videos and textbooks stay on this device.</p>
        <div class="btns"><button class="btn go" data-a="close">Done</button><button class="btn" data-a="sync">Sync now</button><button class="btn" data-a="out">Sign out</button></div>`;
      q(".who").textContent = auth.email;
    }
    q("[role=status]").textContent = running ? "Syncing..." : problem || (lastSync ? "Saved to your account" : "");
  } else if (dlg.dataset.view !== mode) {
    dlg.dataset.view = mode;
    const up = mode === "up";
    dlg.innerHTML = `<form><h2>${up ? "Create your account" : "Sign in"}</h2>
      <label class="f">Email<input name="email" type="email" autocomplete="email" required></label>
      <label class="f">Password<input name="password" type="password" autocomplete="${up ? "new-password" : "current-password"}" minlength="${up ? 8 : 1}" required></label>
      ${up ? `<p class="small">At least 8 characters. Password reset isn't ready yet, so save it somewhere.</p>` : ""}
      <span class="err" role="alert"></span>
      <div class="btns"><button class="btn go" type="submit">${up ? "Create account" : "Sign in"}</button><button class="btn" type="button" data-a="close">Not now</button></div>
      <button class="lnk" type="button" data-a="swap">${up ? "I already have an account" : "Create an account"}</button></form>`;
    q("form").onsubmit = submit;
  }
}
async function submit(e) {
  e.preventDefault();
  const form = e.target, email = form.email.value.trim(), password = form.password.value, go = q("[type=submit]"), err = q(".err");
  go.disabled = true; err.textContent = "";
  try {
    const j = await call(mode === "up" ? "/auth/v1/signup" : "/auth/v1/token?grant_type=password", { method: "POST", body: { email, password } });
    if (!j.access_token) throw new Error("Check your email to confirm the account, then sign in.");
    const state = jget("ag.sync");
    if (state && state.uid !== j.user.id && !confirm("This device has study data from a different account. Add it to this account too?")) return;
    keep(j); draw(); await sync();
  } catch (x) { err.textContent = x instanceof TypeError ? "Couldn't reach the server. Check your internet." : x.message; }
  finally { go.disabled = false; }
}
dlg.onclick = async e => {
  const a = e.target.dataset.a;
  if (a === "close" || e.target === dlg) dlg.close();
  else if (a === "swap") { mode = mode === "in" ? "up" : "in"; draw(); }
  else if (a === "sync") sync();
  else if (a === "out") {
    await sync().catch(() => {});
    const t = auth && auth.access; signedOut();
    if (t) call("/auth/v1/logout?scope=local", { method: "POST", token: t }).catch(() => {});
  }
};
opener.onclick = () => { dlg.dataset.view = ""; mode = "in"; dlg.showModal(); draw(); if (auth) sync(); };
draw();
if (auth) sync();
window.AGA = { sync };
})();
