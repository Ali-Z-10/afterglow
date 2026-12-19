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
function signedOut() { auth = null; localStorage.removeItem("ag.auth"); draw(); gate(); aiChanged(); }
// whether quizzes are available changes with sign in and out, when the shared Claude server is on
function aiChanged() { if (!cfg.sharedClaude) return; try { samplePromise = null; route(); } catch (x) {} }

/* ---------- quiz credits (shared Claude server) ---------- */
let credits = null;   // { total, left }
function showCredits() {
  const el = document.querySelector("[data-credits]");
  if (el) el.textContent = credits ? (credits.left > 0 ? `${credits.left} of ${credits.total} quiz credits left` : "No quiz credits left") : "";
}
async function loadCredits() {
  try { credits = await call("/rest/v1/rpc/ag_ai_my_credits", { method: "POST", token: await token(), body: {} }); showCredits(); } catch (x) {}
}
window.addEventListener("ag:credits", e => { credits = e.detail; showCredits(); });

/* ---------- what is on this device ---------- */
const FIELDS = ["id", "topic", "start", "end", "focusMs", "mode", "label", "subject", "segs", "device", "camera", "goalMin", "pomo", "completed", "thumb", "activity", "place"];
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
let mode = jget("ag.hadAccount") ? "in" : "up", pane = "me";   // pane: what the signed-in box shows (me, pw, plan)
const RULES = [["At least 8 characters", p => p.length >= 8], ["A lowercase letter", p => /[a-z]/.test(p)],
  ["An uppercase letter", p => /[A-Z]/.test(p)], ["A number", p => /[0-9]/.test(p)]];
const icon = d => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const LOCK = icon('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>');

/* bot check (Cloudflare Turnstile), only when a site key is set in config.js */
let proof = "", widget = null, loading = null;
function botCheck() {
  proof = ""; widget = null;
  if (!cfg.turnstileSiteKey) return;
  loading ||= new Promise((ok, bad) => { const el = document.createElement("script"); el.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    el.onload = ok; el.onerror = () => { loading = null; bad(); }; document.head.appendChild(el); });
  loading.then(() => { const box = q(".bot"); if (!box || box.firstChild) return;
    widget = window.turnstile.render(box, { sitekey: cfg.turnstileSiteKey, theme: "dark", size: "flexible",
      callback: t => { proof = t; }, "expired-callback": () => { proof = ""; }, "error-callback": () => { proof = ""; } });
  }).catch(() => { const err = q(".err"); if (err) err.textContent = "Couldn't load the security check. Check your internet or ad blocker."; });
}
function draw() {
  opener.textContent = auth ? "Account" : "Sign in";
  dlg.classList.toggle("full", !auth);
  if (!dlg.open) return;
  if (auth) {
    if (dlg.dataset.view !== pane) {
      dlg.dataset.view = pane;
      if (pane === "pw") {
        dlg.innerHTML = `<h2>Change password</h2>
          <form class="pwform" autocomplete="off"><div class="f"><label for="ac-new">New password</label><div class="pw"><input id="ac-new" name="password" type="password" autocomplete="new-password" autocapitalize="off" spellcheck="false" required>
            <button type="button" data-a="eye" aria-pressed="false" aria-controls="ac-new">Show</button></div></div>
          <ul class="rules">${RULES.map(r => `<li><span class="tick" aria-hidden="true"></span>${r[0]}<span class="sr"></span></li>`).join("")}</ul>
          <span class="err" role="alert"></span><p class="small" role="status"></p>
          <div class="btns"><button class="btn go" type="submit">Save password</button><button class="btn" type="button" data-a="back">Back</button></div></form>`;
        const form = q("form"); form.onsubmit = changePassword; form.password.oninput = rules; rules(); setTimeout(() => form.password.focus(), 0);
      } else if (pane === "settings") {
        const th = jget("ag.theme") || "dark", gl = jget("ag.goal") ?? 60;
        dlg.innerHTML = `<h2>Look and daily goal</h2>
          <fieldset class="seg"><legend>Appearance</legend>${[["dark", "Dark"], ["light", "Light"], ["auto", "Match my device"]].map(([v, n]) => `<label><input type="radio" name="theme" value="${v}"${th === v ? " checked" : ""}><span>${n}</span></label>`).join("")}</fieldset>
          <label class="f">Daily focus goal<select name="goal">${[...([0,15,30,60,90,120,180,240].includes(gl) ? [] : [[gl, gl + " minutes"]]), [0, "No goal"], [15, "15 minutes"], [30, "30 minutes"], [60, "1 hour"], [90, "1.5 hours"], [120, "2 hours"], [180, "3 hours"], [240, "4 hours"]].map(([v, n]) => `<option value="${v}"${gl === v ? " selected" : ""}>${n}</option>`).join("")}</select></label>
          <p class="small">The goal shows as a bar next to your focus time.</p>
          ${cfg.sharedClaude && auth ? `<p class="small" data-credits></p>
          <p class="small">Credits are used when you take a quiz, have a photo marked or build a course from files.</p>` : ""}
          <details class="own"><summary>Your own Claude server</summary>
          <p class="small">${cfg.sharedClaude ? "Optional. Runs quizzes on your own server, with your own API key, and uses no quiz credits." : "Turns on quizzes, photo marking and building a course from files. The server holds your API key."}</p>
          <label class="f">Server address<input name="svurl" type="url" placeholder="https://your-worker.workers.dev"></label>
          <label class="f">Access code<input name="svcode" type="password" autocomplete="off"></label>
          <div class="btns"><button class="btn" type="button" data-a="sv">Save</button><span class="small" role="status"></span></div></details>
          <div class="btns"><button class="btn" type="button" data-a="back">Back</button></div>`;
        dlg.querySelectorAll("[name=theme]").forEach(r => r.onchange = () => { jset("ag.theme", r.value); window.AG_THEME?.(); });
        const sv = jget("ag.server") || {}, say = q(".own [role=status]");
        if (cfg.sharedClaude && auth) { showCredits(); loadCredits(); }
        q("[name=svurl]").value = sv.url || ""; q("[name=svcode]").value = sv.code || "";
        if (sv.url) say.textContent = "Connected on this device";
        q("[data-a=sv]").onclick = () => {
          const url = q("[name=svurl]").value.trim(), code = q("[name=svcode]").value.trim();
          if (!url && !code) localStorage.removeItem("ag.server");
          else if (!/^https:\/\/\S+$/.test(url) || !code) { say.textContent = "Enter an https address and your access code"; return; }
          else jset("ag.server", { url, code });
          say.textContent = url ? "Saved" : "Removed";
          try { samplePromise = null; route(); } catch (x) {}
        };
        q("[name=goal]").onchange = e => { jset("ag.goal", +e.target.value); try { route(); } catch (x) {} };
      } else if (pane === "feedback") {
        dlg.innerHTML = `<h2>Send feedback</h2>
          <form class="fbform"><label class="f">What's working, what isn't, what's missing?<textarea name="m" rows="5" maxlength="2000" required></textarea></label>
          <span class="err" role="alert"></span><p class="small" role="status"></p>
          <div class="btns"><button class="btn go" type="submit">Send</button><button class="btn" type="button" data-a="back">Back</button></div></form>`;
        q("form").onsubmit = sendFeedback;
      } else if (pane === "del") {
        dlg.innerHTML = `<h2>Delete my account</h2>
          <p class="small">This permanently removes your account and everything synced to it: courses, focus sessions and friend details. It can't be undone. Videos and textbooks on this device are not touched. Download your data first if you want a copy.</p>
          <form class="delform"><label class="f">Type your email to confirm<input name="e" type="email" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>
          <span class="err" role="alert"></span>
          <div class="btns"><button class="btn danger" type="submit" disabled>Delete forever</button><button class="btn" type="button" data-a="back">Keep my account</button></div></form>`;
        const f = q("form"); f.e.oninput = () => { q("[type=submit]").disabled = f.e.value.trim().toLowerCase() !== auth.email.toLowerCase(); };
        f.onsubmit = deleteMe;
      } else if (pane === "email") {
        dlg.innerHTML = `<h2>Change email</h2>
          <form class="emform"><label class="f">New email<input name="email" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" required></label>
          <span class="err" role="alert"></span><p class="small" role="status">We'll send a confirmation link to the new address.</p>
          <div class="btns"><button class="btn go" type="submit">Send link</button><button class="btn" type="button" data-a="back">Back</button></div></form>`;
        q("form").onsubmit = changeEmail;
      } else if (pane === "plan") {
        const up = cfg.upgradeUrl;
        dlg.innerHTML = `<h2>Your plan</h2>
          <div class="plans"><div class="plan now"><b>Free</b><span class="small">Your current plan</span><p class="small">Courses, quizzes, focus time and the friends board.</p></div>
          <div class="plan"><b>Plus</b><span class="small">${up ? "Available now" : "Coming soon"}</span><p class="small">More room for videos and more quizzes.${up ? "" : " We'll post it here when it opens."}</p>
          ${up ? `<a class="btn go" href="${up.replace(/"/g, "&quot;")}" target="_blank" rel="noopener">Upgrade</a>` : ""}</div></div>
          <div class="btns"><button class="btn" type="button" data-a="back">Back</button></div>`;
      } else {
        const row = (a, t) => `<button type="button" data-a="${a}">${t}</button>`;
        const head = (t, sub) => `<h2>${t}</h2>${sub}<p class="small" role="status"></p>`;
        const done = `<div class="btns"><button class="btn" type="button" data-a="back">Back</button></div>`;
        if (pane === "login") dlg.innerHTML = head("Email and password", `<p class="who"></p>`) +
          `<div class="list">${row("email", "Change email")}${row("pw", "Change password")}${row("outall", "Sign out on every device")}</div>` + done;
        else if (pane === "data") dlg.innerHTML = head("Your data", `<p class="small">Courses and focus time follow your account. Videos and textbooks stay on this device.</p>`) +
          `<div class="list">${row("sync", "Sync now")}${row("export", "Download my data")}<a href="privacy.html" target="_blank" rel="noopener">Privacy</a>${row("del", "Delete my account")}</div>` + done;
        else dlg.innerHTML = head("Your account", `<p class="who"></p>`) +
          `<div class="list">${row("settings", "Look and daily goal")}${row("login", "Email and password")}${row("data", "Your data")}${row("plan", "Plan")}${row("tour", "Take the tour")}${row("feedback", "Send feedback")}</div>
          <div class="btns"><button class="btn go" data-a="close">Done</button><button class="btn" data-a="out">Sign out</button></div>`;
        if (q(".who")) q(".who").textContent = auth.email;
      }
    }
    const st = q("[role=status]");
    if (st && (pane === "me" || pane === "data")) st.textContent = running ? "Syncing..." : problem || (lastSync ? "Saved to your account" : "");
  } else if (dlg.dataset.view !== mode) {
    dlg.dataset.view = mode;
    const up = mode === "up";
    dlg.innerHTML = `<div class="page"><a class="lnk back" href="welcome.html"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5m7 7-7-7 7-7"/></svg>About Afterglow</a>
      <form><div class="mark">${document.querySelector("header.app .brand svg")?.outerHTML || ""}<span>Afterglow</span></div>
      <h2>${up ? "Create your account" : "Welcome back"}</h2>
      <p class="sub">${up ? "Free to join. Your courses and focus time follow you to every device." : "Sign in to pick up where you left off."}</p>
      <label class="f">Email<input name="email" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" required></label>
      <div class="f"><label for="ac-pw">Password</label><div class="pw"><input id="ac-pw" name="password" type="password" autocomplete="${up ? "new-password" : "current-password"}" autocapitalize="off" spellcheck="false" required>
        <button type="button" data-a="eye" aria-pressed="false" aria-controls="ac-pw">Show</button></div></div>
      ${up ? `<ul class="rules">${RULES.map(r => `<li><span class="tick" aria-hidden="true"></span>${r[0]}<span class="sr"></span></li>`).join("")}</ul>` : ""}
      <div class="bot"></div>
      <span class="err" role="alert"></span>
      <button class="btn go" type="submit">${up ? "Create account" : "Sign in"}</button>
      ${up ? "" : `<p class="swap"><button class="lnk" type="button" data-a="forgot">Forgot your password?</button></p>`}
      <p class="swap">${up ? "Already have an account?" : "New here?"} <button class="lnk" type="button" data-a="swap">${up ? "Sign in" : "Create an account"}</button></p>
      <div class="safe">${LOCK}<p>Sent over an encrypted connection. Your password is stored scrambled, never as text. We don't sell your email. <a href="privacy.html" target="_blank" rel="noopener">Privacy</a></p></div></form></div>`;
    const form = q("form");
    form.onsubmit = submit;
    if (up) { form.password.oninput = rules; rules(); }
    botCheck();
  }
}
// ticks the password list, and holds the button until every line is met
function rules() {
  const pw = q("[name=password]").value;
  q(".rules").querySelectorAll("li").forEach((li, i) => { const ok = RULES[i][1](pw); li.classList.toggle("ok", ok); li.querySelector(".sr").textContent = ok ? ", done" : ", not yet"; });
  q("[type=submit]").disabled = !RULES.every(r => r[1](pw));
}
async function submit(e) {
  e.preventDefault();
  const form = e.target, email = form.email.value.trim(), password = form.password.value, go = q("[type=submit]"), err = q(".err");
  if (cfg.turnstileSiteKey && !proof) { err.textContent = "Finish the security check first."; return; }
  go.disabled = true; err.textContent = "";
  try {
    const j = await call(mode === "up" ? "/auth/v1/signup" : "/auth/v1/token?grant_type=password", { method: "POST", body: { email, password, ...(proof && { gotrue_meta_security: { captcha_token: proof } }) } });
    if (!j.access_token) throw new Error("Check your email to confirm the account, then sign in.");
    const state = jget("ag.sync");
    if (state && state.uid !== j.user.id && !confirm("This device has study data from a different account. Add it to this account too?")) return;
    keep(j); jset("ag.hadAccount", 1); credits = null; draw(); dlg.close(); aiChanged();
    await sync();
    if (!jget("ag.tourSeen") && window.AG?.startTour) setTimeout(AG.startTour, 300);
  } catch (x) { err.textContent = x instanceof TypeError ? "Couldn't reach the server. Check your internet." : x.message; }
  finally {
    go.disabled = false;
    if (widget !== null) { proof = ""; window.turnstile.reset(widget); }   // each check works once
    if (mode === "up" && q(".rules")) rules();
  }
}
async function changePassword(e) {
  e.preventDefault();
  const form = e.target, go = q("[type=submit]"), err = q(".err"), st = q("[role=status]");
  go.disabled = true; err.textContent = ""; st.textContent = "";
  try {
    await call("/auth/v1/user", { method: "PUT", token: await token(), body: { password: form.password.value } });
    form.password.value = ""; rules(); st.textContent = "Password changed.";
  } catch (x) { err.textContent = x instanceof TypeError ? "Couldn't reach the server. Check your internet." : x.message; }
  finally { rules(); }
}
async function changeEmail(e) {
  e.preventDefault();
  const form = e.target, go = q("[type=submit]"), err = q(".err"), st = q("[role=status]");
  go.disabled = true; err.textContent = "";
  try { await call("/auth/v1/user", { method: "PUT", token: await token(), body: { email: form.email.value.trim() } }); st.textContent = "Check the new address for a confirmation link."; }
  catch (x) { err.textContent = x instanceof TypeError ? "Couldn't reach the server. Check your internet." : x.message; }
  finally { go.disabled = false; }
}
async function sendFeedback(e) {
  e.preventDefault();
  const form = e.target, go = q("[type=submit]"), err = q(".err"), st = q("[role=status]");
  go.disabled = true; err.textContent = "";
  try { await call("/rest/v1/ag_feedback", { method: "POST", token: await token(), prefer: "return=minimal", body: { message: form.m.value.trim() } }); form.m.value = ""; st.textContent = "Sent. Thank you."; }
  catch (x) { err.textContent = x.status === 404 ? "Feedback isn't switched on yet." : x instanceof TypeError ? "Couldn't reach the server. Check your internet." : x.message; }
  finally { go.disabled = false; }
}
async function deleteMe(e) {
  e.preventDefault();
  const go = q("[type=submit]"), err = q(".err"); go.disabled = true; err.textContent = "";
  try {
    await call("/rest/v1/rpc/ag_delete_me", { method: "POST", token: await token(), body: {} });
    for (const k of ["ag.sync", "ag.hadAccount"]) localStorage.removeItem(k);
    signedOut();
  } catch (x) { err.textContent = x.status === 404 ? "Account deletion isn't switched on yet." : x instanceof TypeError ? "Couldn't reach the server. Check your internet." : x.message; go.disabled = false; }
}
async function forgot() {
  const err = q(".err"), email = q("[name=email]").value.trim();
  if (!email) { err.textContent = "Type your email above first, then press Forgot your password."; return; }
  if (cfg.turnstileSiteKey && !proof) { err.textContent = "Finish the security check first."; return; }
  try {
    await call("/auth/v1/recover?redirect_to=" + encodeURIComponent(location.origin + location.pathname), { method: "POST", body: { email, ...(proof && { gotrue_meta_security: { captcha_token: proof } }) } });
    err.textContent = "If that email has an account, a reset link is on its way.";
  } catch (x) { err.textContent = x instanceof TypeError ? "Couldn't reach the server. Check your internet." : x.message; }
  finally { if (widget !== null) { proof = ""; window.turnstile.reset(widget); } }
}
async function exportData() {
  const db = await openDB(), items = await localItems(db); db.close();
  const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), email: auth.email, items: Object.fromEntries(items) }, null, 2)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "afterglow-my-data.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// arriving from a password-reset email: the link carries a one-time session in the address
(async () => {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get("type") !== "recovery" || !h.get("access_token")) return;
  history.replaceState(null, "", location.pathname + location.search);
  try {
    const user = await call("/auth/v1/user", { token: h.get("access_token") });
    keep({ access_token: h.get("access_token"), refresh_token: h.get("refresh_token"), expires_in: +h.get("expires_in") || 3600, user });
    jset("ag.hadAccount", 1); pane = "pw"; dlg.dataset.view = ""; if (dlg.open) dlg.close(); dlg.showModal(); draw(); sync();
  } catch (x) { console.warn("recovery", x); }
})();
dlg.onclick = async e => {
  const a = e.target.dataset.a;
  if (a === "close" || (e.target === dlg && auth)) { if (auth) dlg.close(); }
  else if (["pw", "email", "plan", "settings", "feedback", "del", "login", "data"].includes(a) || a === "back") { pane = a === "back" ? "me" : a; dlg.dataset.view = ""; draw(); }
  else if (a === "tour") { dlg.close(); window.AG?.startTour?.(); }
  else if (a === "eye") {
    const i = q("[name=password]"), show = i.type === "password";
    i.type = show ? "text" : "password"; e.target.textContent = show ? "Hide" : "Show"; e.target.setAttribute("aria-pressed", show);
  }
  else if (a === "swap") { mode = mode === "in" ? "up" : "in"; draw(); }
  else if (a === "forgot") forgot();
  else if (a === "export") exportData();
  else if (a === "outall") { const t = auth && auth.access; await sync().catch(() => {}); signedOut(); if (t) call("/auth/v1/logout?scope=global", { method: "POST", token: t }).catch(() => {}); }
  else if (a === "sync") sync();
  else if (a === "out") {
    await sync().catch(() => {});
    const t = auth && auth.access; signedOut();
    if (t) call("/auth/v1/logout?scope=local", { method: "POST", token: t }).catch(() => {});
  }
};
opener.onclick = () => { dlg.dataset.view = ""; pane = "me"; if (!dlg.open) dlg.showModal(); draw(); if (auth) sync(); };
// nothing works until you're signed in, so the sign-in screen can't be closed
dlg.addEventListener("cancel", e => { if (!auth) e.preventDefault(); });
function gate() { if (auth || dlg.open) return; dlg.dataset.view = ""; mode = /[?&]join=/.test(location.search) ? "up" : /[?&]in=/.test(location.search) ? "in" : jget("ag.hadAccount") ? "in" : "up"; dlg.showModal(); draw(); }
gate();
draw();
if (auth) sync();
window.AGA = { sync, token };
})();
