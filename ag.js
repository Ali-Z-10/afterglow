/* Afterglow site extras: focus sessions (Lockin), study time, how-to, your own Claude server,
   courses from a list, and the friends board. Runs after the main app script. */
(() => {
"use strict";
const AG = window.AG = {};
const HOUR = 3600000, MIN = 60000;
const jget = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const dur = ms => { if (ms > 0 && ms < MIN) return "under 1m"; const m = Math.round(ms / MIN), h = Math.floor(m / 60); return h ? (m % 60 ? `${h}h ${m % 60}m` : `${h}h`) : `${m}m`; };
const keyFor = (c, id) => `${c.title}|${id}`;

/* ---------- study time: read Lockin's sessions on this device ---------- */
let study = new Map(), days = new Map(), today = 0, week = 0, streak = 0, studySig = "", lastList = [];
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
  lastList = list;
  const by = new Map(); days = new Map();
  for (const s of list) {
    if (s.topic) by.set(s.topic, (by.get(s.topic) || 0) + (+s.focusMs || 0));
    for (let [a, b] of (s.segs && s.segs.length ? s.segs : [[s.end - s.focusMs, s.end]])) {
      while (a < b) { const next = sod(a); next.setDate(next.getDate() + 1); const e = Math.min(b, next.getTime()); days.set(ymd(a), (days.get(ymd(a)) || 0) + e - a); a = e; }
    }
  }
  const mon = monday(); let w = 0; for (let i = 0; i < 7; i++) { const x = new Date(mon); x.setDate(x.getDate() + i); w += days.get(ymd(x)) || 0; }
  study = by; today = days.get(ymd(Date.now())) || 0; week = w; streak = streakNow().n;
  const sig = JSON.stringify([[...by], Math.round(today / MIN), Math.round(week / MIN), streak]);
  if (sig !== studySig) { studySig = sig; redraw(); publish(); }
}
// a day counts with a minute of focus or one quiz or practice result
const realCourses = () => Object.entries(store.courses).filter(([id]) => id !== "example").map(([, c]) => c);
function streakNow() {
  const quizzed = new Set(realCourses().flatMap(c => (c.events || []).map(e => ymd(e.when))));
  const has = d => (days.get(ymd(d)) || 0) >= MIN || quizzed.has(ymd(d)), d = sod(Date.now()), doneToday = has(d);
  let n = 0; if (!doneToday) d.setDate(d.getDate() - 1); while (has(d)) { n++; d.setDate(d.getDate() - 1); }
  const mon = monday(), dots = [...Array(7)].map((_, i) => { const x = new Date(mon); x.setDate(x.getDate() + i); return { on: has(x), now: ymd(x) === ymd(Date.now()), name: x.toLocaleDateString(undefined, { weekday: "narrow" }) }; });
  return { n, doneToday, dots };
}

/* ---------- planets: earned by covering topics (each one quizzed or practised at least once) ---------- */
const disc = (fill, extra) => `<svg viewBox="0 0 64 64" aria-hidden="true"><defs><clipPath id="pc${fill.slice(1)}"><circle cx="32" cy="32" r="20"/></clipPath></defs><circle cx="32" cy="32" r="20" fill="${fill}"/><g clip-path="url(#pc${fill.slice(1)})">${extra}</g></svg>`;
const ringed = (fill, shade) => disc(fill, shade).replace("</svg>", '<ellipse cx="32" cy="32" rx="30" ry="8" fill="none" stroke="' + fill + '" stroke-width="2.5"/></svg>');
const band = (c, y, h) => '<rect x="0" y="' + y + '" width="64" height="' + h + '" fill="' + c + '"/>';
const PLANETS = [
  { name: "Mercury", need: 1, art: disc("#9b938a", '<circle cx="25" cy="26" r="4" fill="#857d74"/><circle cx="39" cy="38" r="3" fill="#857d74"/>') },
  { name: "Venus", need: 3, art: disc("#d8b36c", band("#c9a05a", 26, 4) + band("#e4c583", 36, 4)) },
  { name: "Earth", need: 6, art: disc("#4f7fa8", '<path d="M18 22c8-4 14 0 12 6s6 6 4 12-10 4-9-3-9-5-7-15z" fill="#6f9a62"/>') },
  { name: "Mars", need: 10, art: disc("#c1603c", '<ellipse cx="25" cy="27" rx="9" ry="6" fill="#9a472c"/><ellipse cx="40" cy="40" rx="11" ry="5" fill="#a24f31"/><ellipse cx="34" cy="13" rx="9" ry="4" fill="#f0e2d2"/>') },
  { name: "Jupiter", need: 15, art: disc("#d9b98f", '<path d="M8 20h48v5H8zM8 31h48v7H8zM8 45h48v4H8z" fill="#a97e55"/><ellipse cx="41" cy="41" rx="6" ry="3.6" fill="#b4533a"/>') },
  { name: "Saturn", need: 25, art: disc("#e3cb94", '<path d="M8 25h48v4H8zM8 38h48v3H8z" fill="#c2a467"/>').replace("</svg>", '<ellipse cx="32" cy="34" rx="30" ry="8" fill="none" stroke="#efe0b8" stroke-width="2.5" transform="rotate(-18 32 32)"/></svg>') },
  { name: "Uranus", need: 40, art: disc("#8fc4c6", band("#a3d0d1", 28, 5)) },
  { name: "Neptune", need: 60, art: disc("#4b6cb0", band("#5c7dbf", 34, 4)) },
];
const covered = () => realCourses().reduce((n, c) => { const ids = new Set(c.topics.map(t => t.id)); return n + new Set((c.events || []).map(e => e.topic).filter(t => ids.has(t))).size; }, 0);
AG.planetCount = () => PLANETS.filter(p => covered() >= p.need).length;
AG.newPlanet = was => { const now = AG.planetCount(); return was !== undefined && now > was ? `<span class="earned">${PLANETS[now - 1].art}You reached ${PLANETS[now - 1].name}.</span>` : ""; };
function planetsHtml(won) {
  return `<ul class="planets">${PLANETS.map((p, i) => `<li class="${i < won ? "won" : ""}">${p.art}<span>${p.name}</span></li>`).join("")}</ul>`;
}

/* ---------- a short tour of Today ---------- */
const STEPS = [
  ["#stage", "Your sky", "Each star is a topic. It gets brighter as your quiz results improve."],
  [".nx-go, #stage", "Start here", "This quizzes you on what's due, a few questions at a time."],
  ["#streak", "Streak", "Focus or quiz once a day to keep it going."],
  ["#nav-friends", "Friends", "Your planets and hours studied, and your friends' too. Cover more topics to reach new planets."],
  ["#nav-focus", "Focus", "Time yourself while you study. 25 minutes on one topic puts a ring around its star."]
];
const FIRST_STEPS = [
  ["#drop", "Add your course", "Upload a syllabus, notes or old tests and Afterglow lays out the topics for you. No files? Paste text or type a list."],
  ["#example", "Want a look first?", "The example is a made-up course. Open it to see stars, quizzes and focus time before you add your own."]
];
let step = -1, card = null, steps = STEPS, stepRoute = "today";
const where = () => location.hash.slice(1) || "today";
function tour() {
  document.querySelectorAll(".tour-on").forEach(e => e.classList.remove("tour-on"));
  if (step < 0 || where() !== stepRoute || (stepRoute === "today" && !$("stage"))) { card?.remove(); card = null; return; }
  const [sel, title, text] = steps[step], target = sel.split(", ").map(x => document.querySelector(x)).find(Boolean);
  if (!card) { card = document.createElement("div"); card.className = "tour"; card.setAttribute("role", "dialog"); card.setAttribute("aria-label", "How Afterglow works"); document.body.appendChild(card); }
  card.innerHTML = `<b></b><p></p><div class="btns"><button class="btn go" data-t="next">${step === steps.length - 1 ? "Done" : "Next"}</button><button class="btn" data-t="skip">Skip</button><span class="small muted">${step + 1} of ${steps.length}</span></div>`;
  card.querySelector("b").textContent = title; card.querySelector("p").textContent = text;
  card.querySelector('[data-t="next"]').onclick = () => { if (++step >= steps.length) end(); else tour(); };
  card.querySelector('[data-t="skip"]').onclick = end;
  card.querySelector('[data-t="next"]').focus({ preventScroll: true });   // keyboard users land on the card
  if (target) { target.classList.add("tour-on"); target.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }
}
function end() { step = -1; jset("ag.tourSeen", 1); tour(); scrollTo({ top: 0 }); }
// starts the tour from step one: on Today when there is a course, on Courses when there isn't one yet
function startTour() {
  window.AGHint?.done("example");
  const has = !!course();
  steps = has ? STEPS : FIRST_STEPS; stepRoute = has ? "today" : "courses"; step = 0;
  if (where() !== stepRoute) go(stepRoute); else if (has) { renderToday(); } else tour();
}
AG.startTour = startTour;
addEventListener("hashchange", tour);
addEventListener("keydown", e => { if (e.key === "Escape" && step >= 0) end(); });

function monday() { const d = sod(Date.now()); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; }
AG.studyMs = id => { const c = course(); return c ? study.get(keyFor(c, id)) || 0 : 0; };
// a star gets a ring after one full focus block; on the 3D sky two hours makes it brightest
AG.ringed = id => AG.studyMs(id) >= 25 * MIN;
AG.studyFrac = id => AG.ringed(id) ? Math.min(1, AG.studyMs(id) / (2 * HOUR)) + .01 : 0;

/* ---------- the focus screen ---------- */
let wrap = null, pill = null, pending = null;
const lock = () => wrap && wrap.firstChild.contentWindow;
const busy = () => { try { return !!lock().agBusy(); } catch (e) { return false; } };
function giveTopic() { if (pending === null) return; const w = lock(); if (w && w.agSetTopic) { w.agSetTopic(pending); pending = null; } }
function running() {
  const on = wrap && wrap.classList.contains("away") && busy();
  if (on && !pill) { pill = document.createElement("button"); pill.className = "running"; pill.textContent = "Focus session running. Return"; pill.onclick = () => go("focus"); document.body.appendChild(pill); }
  if (on) { let saving = false; try { saving = lock().agSaving(); } catch (e) {} pill.textContent = saving ? "Saving your video. Return" : "Focus session running. Return"; }
  if (!on && pill) { pill.remove(); pill = null; }
}
// the focus screen sits under the app's own header and tabs, so it is one more tab and not a second app
function placeFocus() {
  if (!wrap || wrap.classList.contains("away")) return;
  scrollTo(0, 0);
  wrap.style.top = Math.ceil(document.querySelector("header.app").getBoundingClientRect().bottom) + "px";
}
function markTabs(r) {
  document.querySelectorAll("#tabs a").forEach(a => { if (r === "focus") a.setAttribute("aria-current", a.id === "nav-focus" ? "page" : "false"); else if (a.id === "nav-focus") a.setAttribute("aria-current", "false"); });
}
addEventListener("resize", placeFocus);
document.fonts && document.fonts.ready.then(placeFocus);
AG.route = r => {
  markTabs(r);
  if (r === "focus") {
    const has = course();
    $("tabs").hidden = !has;
    $("switch").innerHTML = has ? `<span style="overflow:hidden;text-overflow:ellipsis">${esc(has.title)}</span>${I.down}` : "Courses";
    if (!wrap) {
      wrap = document.createElement("div"); wrap.id = "focusWrap";
      const f = document.createElement("iframe"); f.title = "Focus session"; f.allow = "camera; screen-wake-lock; autoplay"; f.src = "lock/index.html#focus"; f.onload = giveTopic;
      wrap.appendChild(f); document.body.appendChild(wrap);
    }
    wrap.classList.remove("away"); wrap.inert = false; document.documentElement.style.overflow = "hidden"; $("main").hidden = true;
    try { lock().agShow(); } catch (e) {}  // coming back shouldn't land on the dark screen
    placeFocus(); giveTopic(); running(); return true;
  }
  document.documentElement.style.overflow = ""; $("main").hidden = false;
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
  if (e.data.type === "ag:dark") wrap.classList.toggle("full", !!e.data.on);  // the dark screen takes the whole window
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
/* The shared server (one key, a credit cap per account). Your own server, if set, wins. */
const shared = () => !!(window.AG_CONFIG && window.AG_CONFIG.sharedClaude && jget("ag.auth"));
AG.ai = () => !!(server() || shared());
AG.credits = null; // { total, left } from the last shared call
async function toPayload(file) {
  const bm = await createImageBitmap(file), sc = Math.min(1, 1568 / Math.max(bm.width, bm.height)), c = document.createElement("canvas");
  c.width = Math.round(bm.width * sc); c.height = Math.round(bm.height * sc); c.getContext("2d").drawImage(bm, 0, 0, c.width, c.height); bm.close();
  return { type: "image/jpeg", data: c.toDataURL("image/jpeg", .85).split(",")[1] };
}
async function ask(prompt, images, signal) {
  const s = server();
  if (!s && !shared()) throw { code: "no_server" };
  let payload; try { payload = await Promise.all((images || []).map(toPayload)); } catch (e) { throw { code: "image_rejected" }; }
  const c = window.AG_CONFIG || {};
  let url, headers;
  if (s) { url = s.url; headers = { "X-Access-Code": s.code }; }
  else {
    let t; try { t = await window.AGA.token(); } catch (e) { throw { code: "sign_in" }; }
    url = c.supabaseUrl + "/functions/v1/claude"; headers = { apikey: c.supabaseKey, Authorization: "Bearer " + t };
  }
  headers["Content-Type"] = "application/json";
  let r, j;
  try { r = await fetch(url, { method: "POST", signal, headers, body: JSON.stringify({ prompt, images: payload }) }); j = await r.json(); }
  catch (e) { throw { code: e && e.name === "AbortError" ? "cancelled" : s ? "unreachable" : "offline" }; }
  if (!r.ok) {
    if (s) throw { code: r.status === 401 ? "bad_code" : j.error || "server" };
    if (j.error === "out_of_credits") AG.credits = { total: (AG.credits || {}).total || 0, left: 0 };
    throw { code: !j.error || j.error === "server" ? "shared_down" : j.error };
  }
  if (!s && j.credits) { AG.credits = j.credits; dispatchEvent(new CustomEvent("ag:credits", { detail: j.credits })); }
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
AG.sample = () => AG.ai() ? sample : null;
Object.assign(ERR, { bad_code: "Your server didn't accept the access code. Check it in your account settings.", unreachable: "Couldn't reach your server. Check the address in your account settings.", server: "Your server had a problem. Try again in a moment.", slow_down: "Too many requests in a short time. Wait a minute and try again.",
  sign_in: "Sign in again to use quizzes.", confirm_email: "Confirm your email first (check your inbox), then sign in again.",
  out_of_credits: "You've used all your quiz credits. You can still connect your own Claude server in account settings.",
  pool_empty: "The shared quiz credits have run out for this month.", paused: "Quizzes are paused for now. Try again later.",
  offline: "Couldn't reach the quiz server. Check your connection and try again.", shared_down: "The quiz server had a problem. Try again in a moment." });

/* ---------- friends board (needs the free backend in config.js) ---------- */
const cfg = window.AG_CONFIG || {}, boardOn = !!(cfg.supabaseUrl && cfg.supabaseKey);
const me = () => jget("ag.friend");
const rand = (n, abc) => [...crypto.getRandomValues(new Uint8Array(n))].map(x => abc[x % abc.length]).join("");
async function rpc(name, body) {
  const r = await fetch(`${cfg.supabaseUrl.replace(/\/+$/, "")}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: cfg.supabaseKey, Authorization: "Bearer " + cfg.supabaseKey, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(r.status);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
function goalHtml() {
  const g = jget("ag.goal") ?? 60; if (!g) return "";
  const pct = Math.min(100, Math.round(today / (g * MIN) * 100));
  return `<p class="small muted">${pct >= 100 ? "Daily goal reached" : `${pct}% of your ${g >= 60 ? (g / 60) + (g === 60 ? " hour" : " hours") : g + " minute"} goal`}</p><div class="goalbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>`;
}
// together.js sends this week's time and streak in one call
async function publish() { if (boardOn && me() && window.AGT) { await AGT.publish(lastList, { week, streak }).catch(() => {}); await pushProfile(); } }
const hours = ms => dur(ms);
const totals = () => window.AGT ? AGT.tally(lastList) : { total: 0 };
async function pushProfile() {
  const m = me(); if (!boardOn || !m) return;
  await rpc("ag_profile_set", { p_code: m.code, p_secret: m.secret, p_planets: AG.planetCount(), p_total_ms: Math.round(totals().total) }).catch(() => {});
}
function profileHtml(title, p, note) {
  return `<h2>${esc(title)}</h2>
    <div class="figs">${p.total === null ? "" : `<div><b>${hours(p.total)}</b><span>studied in total</span></div>`}<div><b>${hours(p.week)}</b><span>this week</span></div><div><b>${p.streak}</b><span>day streak</span></div></div>
    ${p.won === null ? "" : `<span class="lbl">Planets</span>${planetsHtml(p.won)}`}
    ${note ? `<p class="small muted">${note}</p>` : ""}`;
}
function myProfile() {
  const n = covered(), next = PLANETS.find(p => n < p.need), sk = streakNow(), m = me();
  streak = sk.n;
  return profileHtml(m ? m.name : "Your profile", { total: totals().total, week, streak, won: AG.planetCount() },
    next ? `${next.need - n} more ${next.need - n === 1 ? "topic" : "topics"} to reach ${next.name}. A topic counts once you've quizzed it.${realCourses().length ? "" : " The example course doesn't count."}` : "Every planet reached.");
}
let drawn = 0;
async function drawBoard() {
  const box = $("friends"); if (!box) return;
  if (!boardOn) { box.innerHTML = `<p class="small">The friends board isn't switched on yet.</p>`; return; }
  const m = me();
  if (!m) {
    box.innerHTML = `<p class="small">Pick a name to get a friend code. Friends who have it see your name, hours studied, streak and planets. Never marks or videos.</p>
      <form class="inline" id="fr-joinf"><input id="fr-name" maxlength="24" placeholder="Your name" aria-label="Your name" autocomplete="nickname" required><button class="btn" id="fr-join">Join</button></form>`;
    $("fr-joinf").onsubmit = async e => {
      e.preventDefault();
      const name = $("fr-name").value.trim(); if (!name) return;
      $("fr-join").disabled = true;
      jset("ag.friend", { name, code: rand(10, "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"), secret: rand(32, "abcdefghijklmnopqrstuvwxyz0123456789"), friends: [] });
      await publish(); renderFriends();
    };
    return;
  }
  box.innerHTML = `<p class="small">Your friend code: <span class="code">${esc(m.code)}</span></p>
    <div class="board" id="fr-list"><p class="small">Loading...</p></div>
    <form class="inline" id="fr-addf"><input id="fr-code" maxlength="10" placeholder="A friend's code" aria-label="A friend's code" autocapitalize="characters" autocomplete="off" spellcheck="false"><button class="btn" id="fr-add">Add</button></form><span class="err" id="fr-err" role="alert"></span>`;
  $("fr-addf").onsubmit = e => {
    e.preventDefault();
    const code = $("fr-code").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code === m.code) { $("fr-err").textContent = "That's your own code. Add a friend's instead."; return; }
    if (!/^[A-Z0-9]{10}$/.test(code)) { $("fr-err").textContent = "Friend codes are 10 letters and numbers"; return; }
    if (!m.friends.includes(code)) m.friends.push(code);
    jset("ag.friend", m); drawBoard();
  };
  const turn = ++drawn;
  try {
    await publish();
    let rows, old = false;
    const codes = { p_codes: [m.code, ...m.friends] };
    try { rows = await rpc("ag_profiles", codes); } catch { rows = await rpc("ag_board", codes); old = true; }
    const list = $("fr-list"); if (!list || turn !== drawn) return;
    const wk = ymd(monday());
    const people = (rows || []).map(r => ({ code: r.code, name: r.name, week: r.week === wk ? +r.week_ms : 0, streak: r.week === wk ? +r.streak : 0, total: old ? null : +r.total_ms, won: old ? null : +r.planets }))
      .sort((a, b) => b.week - a.week);
    const found = new Set(people.map(p => p.code)), missing = m.friends.filter(c => !found.has(c));
    list.innerHTML = people.map((p, i) => `<button type="button" data-i="${i}" aria-expanded="false"><b>${esc(p.name)}${p.code === m.code ? " (you)" : ""}</b><span>${dur(p.week)} this week</span><span>${p.streak} day streak</span></button>`).join("")
      + missing.map(c => `<p class="small muted">No one has the code ${esc(c)} yet. Check it with your friend. <button type="button" class="lnk" data-rm="${esc(c)}">Remove</button></p>`).join("")
      + (people.length > 1 ? `<p class="small muted">Pick a name to see their profile.</p>` : `<p class="small muted">Send your code to a friend, or add theirs below.</p>`);
    list.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { m.friends = m.friends.filter(c => c !== b.dataset.rm); jset("ag.friend", m); drawBoard(); });
    list.querySelectorAll("button[data-i]").forEach(btn => btn.onclick = () => {
      const open = btn.getAttribute("aria-expanded") === "true";
      list.querySelectorAll(".prof").forEach(e => e.remove());
      list.querySelectorAll("button[data-i]").forEach(e => e.setAttribute("aria-expanded", "false"));
      if (open) return;
      const p = people[btn.dataset.i], el = document.createElement("section");
      el.className = "prof";
      el.innerHTML = profileHtml(p.name, p, old ? "Their total hours and planets will show once the friends database is updated." : "")
        + (p.code !== m.code ? `<button type="button" class="lnk" data-unfriend="${esc(p.code)}">Remove ${esc(p.name)} from your board</button>` : "");
      el.querySelector("[data-unfriend]")?.addEventListener("click", () => { m.friends = m.friends.filter(c => c !== p.code); jset("ag.friend", m); drawBoard(); });
      btn.setAttribute("aria-expanded", "true");
      btn.after(el); el.scrollIntoView({ block: "nearest" });
    });
  } catch { const list = $("fr-list"); if (list) list.innerHTML = `<p class="small">Couldn't load the board just now.</p>`; }
}
window.renderFriends = () => {
  $("main").innerHTML = `<div class="friendspage"><section class="pgrp">${myProfile()}</section><section class="pgrp"><h2>Friends</h2><div class="pgrp" id="friends"></div></section></div>`;
  drawBoard();
};

/* ---------- additions to the app's own pages ---------- */
const starFor = (l, cls) => starHtml(l, cls);
function ring(root) {
  root.querySelectorAll("[data-t]").forEach(b => { const s = b.querySelector(".star"); if (s && AG.studyMs(b.dataset.t)) { s.classList.toggle("studied", AG.ringed(b.dataset.t)); s.title = `${dur(AG.studyMs(b.dataset.t))} of focus`; } });
}
function addToday() {
  const main = $("main"), stage = $("stage"); if (!stage) return;
  const d = document.createElement("details"); d.className = "howto";
  d.innerHTML = `<summary>How this works</summary><ul>
    <li>${starFor(0)}<span>Each star is one topic. A small grey-blue dot hasn't been tested yet.</span></li>
    <li>${starFor(2)}<span>Better quiz results move it up: shaky, getting there, solid, strong, locked in.</span></li>
    <li>${starFor(5)}<span>Four points means strong or locked in.</span></li>
    <li>${starFor(2, "studied")}<span>A ring means 25 minutes or more of focus on it. Time never changes a star's colour, only results do.</span></li>
    <li>${starFor(3)}<span>Start the next topic, or focus on it first and check yourself after.</span></li>
  </ul><div class="btns"><button type="button" class="btn" id="f-tour">Show me around</button><button type="button" class="btn" id="f-tips">Show tips again</button></div>`;
  stage.after(d);
  $("f-tour").onclick = () => { d.open = false; startTour(); };
  $("f-tips").onclick = () => { d.open = false; window.AGHint && AGHint.replay(); renderToday(); scrollTo({ top: 0 }); };
  const c = course(), nx = nextOf(c, compute(c).st), col = main.querySelector(".today .tcol:last-child"); if (!col) return;
  const grp = document.createElement("div"); grp.className = "pgrp";
  const sk = streakNow(); streak = sk.n;
  grp.innerHTML = `<div id="streak" class="pgrp"><span class="lbl">Streak</span>
    <div class="figs"><div><b>${sk.n}</b><span>${sk.n === 1 ? "day" : "days"} in a row</span></div></div>
    <ol class="week">${sk.dots.map(x => `<li class="${x.on ? "on" : ""} ${x.now ? "now" : ""}"><i></i><span>${x.name}</span><em>${x.on ? "studied" : "not yet"}</em></li>`).join("")}</ol>
    <p class="small muted">${sk.doneToday ? "Today counts." : sk.n ? "Focus or quiz today to keep it." : "Focus or quiz today to start one."}</p></div>
    <span class="lbl">Your focus</span>
    <div class="figs"><div><b>${dur(today)}</b><span>focused today</span></div><div><b>${dur(week)}</b><span>this week</span></div></div>
    ${goalHtml()}
    <div class="btns">${nx ? `<button class="btn" id="f-next">Focus on ${esc(sec(nx.id) || nx.name)}</button>` : ""}<button class="lnk" id="f-free">Open the focus timer</button></div>`;
  col.appendChild(grp);
  if (nx) $("f-next").onclick = () => AG.focusOn(nx.id);
  $("f-free").onclick = () => AG.focusOn(null);
  publish();
  if (step >= 0) setTimeout(tour, 0);
  else setTimeout(() => firstTip(c), 600);   // after the sky settles
}
/* first-run tips: one at a time, for whatever this student hasn't done yet */
function firstTip(c) {
  const H = window.AGHint; if (!H || step >= 0 || (location.hash.slice(1) || "today") !== "today" || c !== course()) return;
  const tried = (c.events || []).some(e => e.source !== "sample");
  if (!tried && H.show("start", document.querySelector(".nx-go"), "Start asks three quick questions on the next topic. Each result makes its star brighter.")) return;
  if (c.example && H.show("own", $("switch"), "This is a sample course with made-up results. Make your own under Courses when you're ready.")) return;
  if (!lastList.length) H.show("focus", $("nav-focus"), "Focus times a study session. Your hours go toward your streak and your profile.");
}
function addTopic() {
  const panel = $("aiPanel"), c = course(), t = c && c.topics.find(x => x.id === quizTopic); if (!panel || !t) return;
  const ms = AG.studyMs(t.id), d = document.createElement("div"); d.className = "panel";
  d.innerHTML = `<h3 class="pt">Focus</h3><p class="small">${ms ? `${dur(ms)} focused on this topic so far.` : "No focus time on this topic yet."}</p><div class="btns"><button class="btn" id="f-topic">Focus on this topic</button></div>`;
  panel.before(d);
  $("f-topic").onclick = () => AG.focusOn(t.id);
  if (ms >= 25 * MIN) { const s = document.querySelector("#main .th .star"); if (s) s.classList.add("studied"); }
  if (!window.claude && !server()) { $("aiMsg").textContent = "Quizzes are off until you connect your own Claude server in your account settings. You can still log paper practice below."; const det = document.querySelector("#main details.small"); if (det) det.open = true; }
}
function addCourses() {
  const wrapEl = document.querySelector("#main .setupwrap"); if (!wrapEl) return;
  const a = document.createElement("section"); a.className = "panel";
  a.innerHTML = `<h2>Make a course from a list</h2><p class="small">No Claude needed. One topic on each line. Start a line with # to begin a new unit.</p>
    <label class="f" for="l-title">Course name<input id="l-title" maxlength="60"></label>
    <label class="f" for="l-topics">Topics<textarea id="l-topics" placeholder="# Unit 1&#10;Cell structure&#10;Membranes and transport&#10;# Unit 2&#10;Enzymes"></textarea></label>
    <div class="btns"><button class="btn" id="l-make">Make course</button></div><span class="err" id="l-err"></span>`;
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
  if (!Object.keys(store.courses).length && window.AGHint) setTimeout(() => AGHint.show("example", $("example"), "New here? Open the example to see how it works. You can make your own course after."), 400);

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
  ({ today: renderToday, sky: renderSky, quiz: renderQuiz, friends: renderFriends })[r]?.();
}
addEventListener("visibilitychange", () => { if (!document.hidden) loadStudy(); });
// reloading or closing mid-session would lose the video, so ask first
addEventListener("beforeunload", e => { if (busy()) { e.preventDefault(); e.returnValue = ""; } });
// opened straight on the focus screen: give the back gesture somewhere in the app to go
if (location.hash === "#focus" && !history.state) { history.replaceState({ ag: 1 }, "", "#today"); history.pushState({ ag: 1 }, "", "#focus"); }
route();
loadStudy().then(publish);
})();
