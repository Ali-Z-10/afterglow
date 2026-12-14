/* Afterglow site extras: focus sessions (Lockin), study time, how-to, your own Claude server,
   courses from a list, and the friends board. Runs after the main app script. */
(() => {
"use strict";
const AG = window.AG = {};
const HOUR = 3600000, MIN = 60000;
const jget = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const dur = ms => { if (ms > 0 && ms < MIN) return "under 1m"; const m = Math.round(ms / MIN), h = Math.floor(m / 60); return h ? `${h}h ${m % 60}m` : `${m}m`; };
const keyFor = (c, id) => `${c.title}|${id}`;

/* ---------- study time: read Lockin's sessions on this device ---------- */
let study = new Map(), today = 0, week = 0, streak = 0, studySig = "";
const openDB = () => new Promise((ok, bad) => {
  const r = indexedDB.open("lockin", 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("sessions", { keyPath: "id" }); r.result.createObjectStore("clips"); };
  r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error);
});
async function loadStudy() {
  let list = [];
  try {
    const db = await openDB();
    list = await new Promise((ok, bad) => { const q = db.transaction("sessions").objectStore("sessions").getAll(); q.onsuccess = () => ok(q.result); q.onerror = () => bad(q.error); });
    db.close();
  } catch (e) { return; }
  const by = new Map(), days = new Map();
  for (const s of list) {
    if (s.topic) by.set(s.topic, (by.get(s.topic) || 0) + (+s.focusMs || 0));
    for (let [a, b] of (s.segs && s.segs.length ? s.segs : [[s.end - s.focusMs, s.end]])) {
      while (a < b) { const next = sod(a); next.setDate(next.getDate() + 1); const e = Math.min(b, next.getTime()); days.set(ymd(a), (days.get(ymd(a)) || 0) + e - a); a = e; }
    }
  }
  const has = d => (days.get(ymd(d)) || 0) >= MIN, d = sod(Date.now());
  let n = 0; if (!has(d)) d.setDate(d.getDate() - 1); while (has(d)) { n++; d.setDate(d.getDate() - 1); }
  const mon = monday(); let w = 0; for (let i = 0; i < 7; i++) { const x = new Date(mon); x.setDate(x.getDate() + i); w += days.get(ymd(x)) || 0; }
  study = by; today = days.get(ymd(Date.now())) || 0; week = w; streak = n;
  const sig = JSON.stringify([[...by], Math.round(today / MIN), Math.round(week / MIN), streak]);
  if (sig !== studySig) { studySig = sig; redraw(); publish(); }
}
function monday() { const d = sod(Date.now()); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; }
AG.studyMs = id => { const c = course(); return c ? study.get(keyFor(c, id)) || 0 : 0; };
// how complete the ring around a star is: two hours fills it
AG.studyFrac = id => { const ms = AG.studyMs(id); return ms ? Math.min(1, .35 + .65 * ms / (2 * HOUR)) : 0; };

/* ---------- the focus screen ---------- */
let wrap = null, pill = null, pending = null, backTo = "today";
const lock = () => wrap && wrap.firstChild.contentWindow;
const busy = () => { try { return !!lock().agBusy(); } catch (e) { return false; } };
function giveTopic() { if (pending === null) return; const w = lock(); if (w && w.agSetTopic) { w.agSetTopic(pending); pending = null; } }
function running() {
  const on = wrap && wrap.classList.contains("away") && busy();
  if (on && !pill) { pill = document.createElement("button"); pill.className = "running"; pill.textContent = "Focus session running. Return"; pill.onclick = () => go("focus"); document.body.appendChild(pill); }
  if (on) { let saving = false; try { saving = lock().agSaving(); } catch (e) {} pill.textContent = saving ? "Saving your video. Return" : "Focus session running. Return"; }
  if (!on && pill) { pill.remove(); pill = null; }
}
AG.route = r => {
  if (r === "focus") {
    if (!wrap) {
      wrap = document.createElement("div"); wrap.id = "focusWrap";
      const f = document.createElement("iframe"); f.title = "Focus session"; f.allow = "camera; screen-wake-lock; autoplay"; f.src = "lock/index.html#focus"; f.onload = giveTopic;
      wrap.appendChild(f); document.body.appendChild(wrap);
    }
    wrap.classList.remove("away"); wrap.inert = false; document.documentElement.style.overflow = "hidden";
    try { lock().agShow(); } catch (e) {}  // coming back shouldn't land on the dark screen
    giveTopic(); running(); return true;
  }
  backTo = r || "today";
  document.documentElement.style.overflow = "";
  try { lock().agLeave(); } catch (e) {}  // close any box in the focus screen; a running session is untouched
  if (wrap) { if (busy()) { wrap.classList.add("away"); wrap.inert = true; } else { wrap.remove(); wrap = null; } }  // removing it turns the camera off
  running(); return false;
};
AG.focusOn = id => {
  const c = course(), t = c && c.topics.find(x => x.id === id);
  pending = t ? { key: keyFor(c, t.id), name: `${t.id} ${t.name}`.slice(0, 60) } : false;
  go("focus");
};
addEventListener("message", e => {
  if (e.origin !== location.origin || !wrap || e.source !== lock() || !e.data) return;
  if (e.data.type === "ag:back") go(backTo === "focus" ? "today" : backTo);
  if (e.data.type === "ag:saved") { loadStudy(); running(); }
  if (e.data.type === "ag:check") {
    const i = String(e.data.topic).lastIndexOf("|"), title = String(e.data.topic).slice(0, i), id = String(e.data.topic).slice(i + 1);
    const hit = Object.entries(store.courses).find(([, c]) => c.title === title && c.topics.some(t => t.id === id));
    if (!hit) { go("today"); return; }
    store.current = hit[0]; save(); quizTopic = id; quizKind = "check"; go("quiz"); loadStudy();
  }
});

/* ---------- your own Claude server (the public site has no Claude of its own) ---------- */
const server = () => { const s = jget("ag.server"); return s && s.url && s.code ? s : null; };
AG.server = server;
async function toPayload(file) {
  const bm = await createImageBitmap(file), sc = Math.min(1, 1568 / Math.max(bm.width, bm.height)), c = document.createElement("canvas");
  c.width = Math.round(bm.width * sc); c.height = Math.round(bm.height * sc); c.getContext("2d").drawImage(bm, 0, 0, c.width, c.height); bm.close();
  return { type: "image/jpeg", data: c.toDataURL("image/jpeg", .85).split(",")[1] };
}
async function ask(prompt, images, signal) {
  const s = server(); if (!s) throw { code: "no_server" };
  let payload; try { payload = await Promise.all((images || []).map(toPayload)); } catch (e) { throw { code: "image_rejected" }; }
  let r, j;
  try { r = await fetch(s.url, { method: "POST", signal, headers: { "Content-Type": "application/json", "X-Access-Code": s.code }, body: JSON.stringify({ prompt, images: payload }) }); j = await r.json(); }
  catch (e) { throw { code: e && e.name === "AbortError" ? "cancelled" : "unreachable" }; }
  if (!r.ok) throw { code: r.status === 401 ? "bad_code" : j.error || "server" };
  return String(j.text || "");
}
const parseJson = text => {
  const t = text.replace(/```(?:json)?/g, ""), a = t.search(/[\[{]/), b = Math.max(t.lastIndexOf("]"), t.lastIndexOf("}"));
  if (a < 0 || b < a) throw { code: "invalid_json" };
  const body = t.slice(a, b + 1);
  try { return JSON.parse(body); } catch (e) {}
  try { return JSON.parse(body.replace(/\\(?![\\"\/])/g, "\\\\")); } catch (e) { throw { code: "invalid_json" }; }  // lone LaTeX backslashes
};
const sample = async (prompt, o = {}) => { const text = await ask(prompt, o.images, o.signal); if (o.onText) o.onText({ text }); return text; };
sample.json = async (prompt, o = {}) => parseJson(await ask(prompt, o.images, o.signal));
sample.limits = async () => ({ images: { maxCount: 8 } });
AG.sample = () => server() ? sample : null;
Object.assign(ERR, { bad_code: "Your server didn't accept the access code. Check it under Courses.", unreachable: "Couldn't reach your server. Check the address under Courses.", server: "Your server had a problem. Try again in a moment." });

/* ---------- friends board (needs the free backend in config.js) ---------- */
const cfg = window.AG_CONFIG || {}, boardOn = !!(cfg.supabaseUrl && cfg.supabaseKey);
const me = () => jget("ag.friend");
const rand = (n, abc) => [...crypto.getRandomValues(new Uint8Array(n))].map(x => abc[x % abc.length]).join("");
async function rpc(name, body) {
  const r = await fetch(`${cfg.supabaseUrl.replace(/\/+$/, "")}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: cfg.supabaseKey, Authorization: "Bearer " + cfg.supabaseKey, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(r.status);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
let sent = "";
async function publish() {
  const m = me(); if (!boardOn || !m) return;
  const body = { p_code: m.code, p_secret: m.secret, p_name: m.name, p_week: ymd(monday()), p_week_ms: Math.round(week), p_streak: streak };
  const sig = JSON.stringify(body); if (sig === sent) return;
  try { await rpc("ag_publish", body); sent = sig; } catch (e) {}
}
async function drawBoard() {
  const box = $("friends"); if (!box) return;
  if (!boardOn) { box.innerHTML = `<p class="small">The friends board isn't switched on yet.</p>`; return; }
  const m = me();
  if (!m) {
    box.innerHTML = `<p class="small">Friends who have your code see your name, focus hours this week and streak. Never marks or videos.</p>
      <div class="inline"><input id="fr-name" maxlength="24" placeholder="Your name" aria-label="Your name"><button class="btn" id="fr-join">Join</button></div>`;
    $("fr-join").onclick = async () => { const name = $("fr-name").value.trim(); if (!name) return;
      jset("ag.friend", { name, code: rand(10, "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"), secret: rand(32, "abcdefghijklmnopqrstuvwxyz0123456789"), friends: [] }); await publish(); drawBoard(); };
    return;
  }
  box.innerHTML = `<p class="small">Your friend code: <span class="code">${esc(m.code)}</span></p><div class="board" id="fr-list"><p class="small">Loading...</p></div>
    <div class="inline"><input id="fr-code" maxlength="10" placeholder="A friend's code" aria-label="A friend's code" autocapitalize="characters"><button class="btn" id="fr-add">Add</button></div><span class="err" id="fr-err"></span>`;
  $("fr-add").onclick = () => { const code = $("fr-code").value.trim().toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(code) || code === m.code) { $("fr-err").textContent = "That isn't a friend's code"; return; }
    if (!m.friends.includes(code)) m.friends.push(code); jset("ag.friend", m); drawBoard(); };
  try {
    await publish();
    const rows = await rpc("ag_board", { p_codes: [m.code, ...m.friends] }), wk = ymd(monday());
    if (!$("fr-list")) return;
    $("fr-list").innerHTML = rows.map(r => ({ ...r, ms: r.week === wk ? +r.week_ms : 0 })).sort((a, b) => b.ms - a.ms)
      .map(r => `<div><b>${esc(r.name)}${r.code === m.code ? " (you)" : ""}</b><span>${dur(r.ms)} this week</span><span>${r.week === wk ? +r.streak : 0} day streak</span></div>`).join("");
  } catch (e) { if ($("fr-list")) $("fr-list").innerHTML = `<p class="small">Couldn't load the board just now.</p>`; }
}

/* ---------- additions to the app's own pages ---------- */
const starFor = (l, cls) => starHtml(l, cls);
function ring(root) {
  root.querySelectorAll("[data-t]").forEach(b => { const s = b.querySelector(".star"); if (s && AG.studyMs(b.dataset.t)) { s.classList.add("studied"); s.title = `${dur(AG.studyMs(b.dataset.t))} of focus`; } });
}
function addToday() {
  const main = $("main"), stage = $("stage"); if (!stage) return;
  const d = document.createElement("details"); d.className = "howto"; d.open = !jget("ag.howtoSeen");
  d.innerHTML = `<summary>How this works</summary><ul>
    <li>${starFor(0)}<span>Each star is one topic. A dim star hasn't been tested yet.</span></li>
    <li>${starFor(2)}<span>The brighter the star, the better your quiz results show you know it.</span></li>
    <li>${starFor(5)}<span>A four-point star is mastered.</span></li>
    <li>${starFor(2, "studied")}<span>A ring is time you've focused on it. Time never makes a star brighter, only results do.</span></li>
    <li>${starFor(3)}<span>Start the next topic, or focus on it first and check yourself after.</span></li>
  </ul>`;
  d.ontoggle = () => { if (!d.open) jset("ag.howtoSeen", 1); };
  stage.after(d);
  const c = course(), nx = nextOf(c, compute(c).st), col = main.querySelector(".today .tcol:last-child"); if (!col) return;
  const sec = document.createElement("div"); sec.className = "pgrp";
  sec.innerHTML = `<span class="lbl">Your focus</span>
    <div class="figs"><div><b>${streak}</b><span>day streak</span></div><div><b>${dur(today)}</b><span>focused today</span></div><div><b>${dur(week)}</b><span>this week</span></div></div>
    <div class="btns">${nx ? `<button class="btn go" id="f-next">Focus on ${esc(nx.id)}</button>` : ""}<button class="btn" id="f-free">Open the focus timer</button></div>
    <span class="lbl">Friends</span><div class="pgrp" id="friends"></div>`;
  col.appendChild(sec);
  if (nx) $("f-next").onclick = () => AG.focusOn(nx.id);
  $("f-free").onclick = () => AG.focusOn(null);
  drawBoard();
}
function addTopic() {
  const panel = $("aiPanel"), c = course(), t = c && c.topics.find(x => x.id === quizTopic); if (!panel || !t) return;
  const ms = AG.studyMs(t.id), d = document.createElement("div"); d.className = "panel";
  d.innerHTML = `<h3 class="pt">Focus</h3><p class="small">${ms ? `${dur(ms)} focused on this topic so far.` : "No focus time on this topic yet."}</p><div class="btns"><button class="btn" id="f-topic">Focus on this topic</button></div>`;
  panel.before(d);
  $("f-topic").onclick = () => AG.focusOn(t.id);
  if (ms) { const s = document.querySelector("#main .th .star"); if (s) s.classList.add("studied"); }
  if (!window.claude && !server()) { $("aiMsg").textContent = "Quizzes are off until you connect your own Claude server under Courses. You can still log paper practice below."; const det = document.querySelector("#main details.small"); if (det) det.open = true; }
}
function addCourses() {
  const wrapEl = document.querySelector("#main .setupwrap"); if (!wrapEl) return;
  const a = document.createElement("section"); a.className = "panel";
  a.innerHTML = `<h2>Make a course from a list</h2><p class="small">No Claude needed. One topic on each line. Start a line with # to begin a new unit.</p>
    <label class="f" for="l-title">Course name<input id="l-title" maxlength="60"></label>
    <label class="f" for="l-topics">Topics<textarea id="l-topics" placeholder="# Unit 1&#10;Cell structure&#10;Membranes and transport&#10;# Unit 2&#10;Enzymes"></textarea></label>
    <div class="btns"><button class="btn go" id="l-make">Make course</button></div><span class="err" id="l-err"></span>`;
  wrapEl.appendChild(a);
  $("l-make").onclick = () => {
    const groups = [], topics = [];
    $("l-topics").value.split("\n").map(x => x.trim()).filter(Boolean).forEach(line => {
      if (line.startsWith("#")) { groups.push({ id: "g" + (groups.length + 1), name: line.replace(/^#+\s*/, "").slice(0, 40) || "Unit", note: "" }); return; }
      if (!groups.length) groups.push({ id: "g1", name: "Unit 1", note: "" });
      const g = groups[groups.length - 1];
      topics.push({ id: "T" + (topics.length + 1), name: line.slice(0, 60), group: g.id, chapter: g.id, needs: [], problems: "" });
    });
    const title = $("l-title").value.trim();
    if (!title || !topics.length) { $("l-err").textContent = "Add a course name and at least one topic"; return; }
    if (Object.values(store.courses).some(c => c.title === title)) { $("l-err").textContent = "You already have a course with that name"; return; }
    const id = "c" + uid();
    store.courses[id] = { title, level: "", groups: groups.filter(g => topics.some(t => t.group === g.id)), chapters: Object.fromEntries(groups.map(g => [g.id, g.name])), topics: topics.slice(0, 80), events: [], mode: "practice" };
    store.current = id; save(); go("today");
  };
  const s = server(), p = document.createElement("section"); p.className = "panel";
  p.innerHTML = `<h2>Claude on this site</h2><p class="small">Quizzes, photo marking and building a course from files use your own small server. It holds your API key, so the key is never in this page.</p>
    <label class="f" for="sv-url">Server address<input id="sv-url" type="url" placeholder="https://your-worker.workers.dev" value="${esc(s ? s.url : "")}"></label>
    <label class="f" for="sv-code">Access code<input id="sv-code" type="password" autocomplete="off" value="${esc(s ? s.code : "")}"></label>
    <div class="btns"><button class="btn" id="sv-save">Save</button><span class="small" id="sv-msg">${s ? "Connected on this device" : ""}</span></div><span class="err" id="sv-err"></span>`;
  wrapEl.appendChild(p);
  $("sv-save").onclick = () => {
    const url = $("sv-url").value.trim(), code = $("sv-code").value.trim();
    if (!url && !code) { localStorage.removeItem("ag.server"); }
    else if (!/^https:\/\/[^\s]+$/.test(url) || !code) { $("sv-err").textContent = "Enter an https address and your access code"; return; }
    else jset("ag.server", { url, code });
    samplePromise = null; renderCourses();
  };
}
function decorate(add) { return () => { add.base(); add.more(); ring($("main")); }; }
const baseToday = renderToday, baseSky = renderSky, baseQuiz = renderQuiz, baseCourses = renderCourses;
renderToday = decorate({ base: baseToday, more: addToday });
renderSky = decorate({ base: baseSky, more: () => {} });
renderQuiz = decorate({ base: baseQuiz, more: addTopic });
renderCourses = decorate({ base: baseCourses, more: addCourses });
function redraw() {
  const r = location.hash.slice(1) || "today";
  if (r === "focus" || !course() || document.querySelector("#quizBox .q")) return;   // never wipe a quiz in progress
  if (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  ({ today: renderToday, sky: renderSky, quiz: renderQuiz })[r]?.();
}
addEventListener("visibilitychange", () => { if (!document.hidden) loadStudy(); });
// reloading or closing mid-session would lose the video, so ask first
addEventListener("beforeunload", e => { if (busy()) { e.preventDefault(); e.returnValue = ""; } });
// opened straight on the focus screen: give the back gesture somewhere in the app to go
if (location.hash === "#focus" && !history.state) { history.replaceState({ ag: 1 }, "", "#today"); history.pushState({ ag: 1 }, "", "#focus"); }
route();
loadStudy().then(publish);
})();
