/* ================= storage (this browser only) ================= */
const KEY = "afterglow.v2";
let store = { courses: {}, current: null };
try { const s = JSON.parse(localStorage.getItem(KEY) || "null"); if (s && s.courses) store = s; } catch (e) {}
function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {} }
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]);
const $ = id => document.getElementById(id);
const course = () => store.courses[store.current] || null;
const svg = d => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none;vertical-align:-3px"><path d="${d}"/></svg>`;
const I = { down: svg("m6 9 6 6 6-6"), left: svg("M19 12H5m7 7-7-7 7-7"), right: svg("M5 12h14m-7-7 7 7-7 7"), x: svg("M18 6 6 18M6 6l12 12") };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ================= dates ================= */
const DAY = 864e5;
const sod = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const dd = (a, b) => Math.round((sod(b) - sod(a)) / DAY);
const fmt = d => new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const isToday = d => dd(d, new Date()) === 0;
const ymd = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
const fromYmd = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };

/* ================= example course ================= */
const EXAMPLE_TOPICS = [
  ["1.1","Linear systems","t1","1",[],""], ["1.2","Gaussian elimination","t1","1",["1.1"],""],
  ["1.3","Matrix operations","t1","1",["1.1"],""], ["1.4","Inverses & matrix algebra","t1","1",["1.3"],""],
  ["1.5","Elementary matrices","t1","1",["1.2","1.4"],""], ["1.6","Systems & invertibility","t1","1",["1.5"],""],
  ["1.7","Diagonal, triangular, symmetric","t1","1",["1.4"],""], ["2.1","Cofactor determinants","t1","2",["1.3"],""],
  ["2.2","Determinants by row reduction","t1","2",["2.1","1.5"],""], ["2.3","Determinant properties","t1","2",["2.2","1.6"],""],
  ["5.1","Eigenvalues & eigenvectors","t2","5",["2.3","1.6"],""], ["5.2","Diagonalization","t2","5",["5.1"],""],
  ["5.5","Markov chains","t2","5",["5.1","1.2"],""], ["10.1","Complex numbers","t2","10",[],""],
  ["10.2","Division & conjugates","t2","10",["10.1"],""], ["10.3","Polar form & roots","t2","10",["10.2"],""],
  ["3.1","Vectors in n-space","t2","3",[],""], ["3.2","Norm & dot product","t2","3",["3.1"],""],
  ["3.3","Orthogonality & projections","t2","3",["3.2"],""], ["3.4","Lines & planes","t2","3",["3.3","1.2"],""],
  ["3.5","Cross product","t2","3",["3.2","2.1"],""], ["4.1","Vector spaces & axioms","t2","4s",["3.1"],""],
  ["4.2","Subspaces","t2","4s",["4.1"],""], ["4.3","Spanning sets","after","4",["4.2","1.2"],""],
  ["4.4","Linear independence","after","4",["4.3","1.6"],""], ["4.5","Coordinates & basis","after","4",["4.4"],""],
  ["4.6","Dimension","after","4",["4.5"],""], ["4.8","Row, column & null space","after","4",["4.6","1.2"],""],
  ["6.3","Gram-Schmidt","after","6",["4.5","3.3"],""], ["10.13","Modular arithmetic","after","10m",["1.4"],""]
].map(([id, name, group, chapter, needs, problems]) => ({ id, name, group, chapter, needs, problems }));
function makeExample() {
  const now = Date.now(), ev = [];
  // made-up results so the example has something to show
  EXAMPLE_TOPICS.slice(0, 23).forEach((t, i) => {
    const at = d => new Date(now - Math.max(0.5, d) * DAY).toISOString();
    // [days ago, score out of 5] per kind: locked in, strong, solid, getting there, shaky
    const kind = { L: [[50,5],[34,5],[12,5]], K: [[40,5],[30,5],[12,4]], S: [[19,4],[8,4]], G: [[5,4]], H: [[9,4],[3,2]] }["LLKSLKGSKGHKSGKLGHSKHGS"[i]];
    kind.forEach(([d, score]) => ev.push({ id: uid(), topic: t.id, when: at(d - i % 3), score, total: 5, source: "sample" }));
  });
  return { title: "Linear algebra (example)", level: "University, first year", example: true,
    groups: [{ id:"t1", name:"Unit 1", note:"systems and determinants" }, { id:"t2", name:"Unit 2", note:"eigenvalues to subspaces" }, { id:"after", name:"Unit 3", note:"vector spaces" }],
    chapters: { "1":"Systems & matrices", "2":"Determinants", "5":"Eigenvalues", "10":"Complex numbers", "3":"Vectors & geometry", "4s":"Subspaces", "4":"Vector spaces", "6":"Inner products", "10m":"Modular arithmetic" },
    topics: JSON.parse(JSON.stringify(EXAMPLE_TOPICS)), events: ev, mode: "practice" };
}

/* ================= memory model: how solid each topic is =================
   S = how many days a topic holds before it needs a quick check. First proof sets it (about 3 days at 100%).
   Each later pass multiplies it, more when the gap was long (spaced) and the score high; cramming the same day adds little.
   A fail cuts it to 40%. Level 1 to 5 comes from S. The starting 3 days is scaled by a personal factor learned from
   this student's own answers: passing checks that came late raises it, failing checks that came on time lowers it. */
function qual(e) { const q = e.score / Math.max(1e-9, e.total); return /^assignment/i.test(e.source || "") ? Math.min(q, .75) : q; }
function walk(evts, f) {
  let S = 0, last = null; const hist = [];
  for (const e of evts) {
    const q = qual(e), pass = q >= .6;
    if (!last) S = pass ? 3 * f * q : 1;
    else {
      const el = Math.max(0, (new Date(e.when) - new Date(last.when)) / DAY);
      hist.push({ el, S, pass });
      S = pass ? S * (1 + 2 * q * Math.min(1, el / S + .2)) : Math.max(1, S * .4);
    }
    last = e;
  }
  return { S, last, hist, n: evts.length };
}
const levelOf = (S, n) => !n ? 0 : S < 4 ? 1 : S < 10 ? 2 : S < 25 ? 3 : S < 60 ? 4 : 5;
function byTopic(c, before) {
  const by = {}; c.topics.forEach(t => by[t.id] = []);
  [...(c.events || [])].filter(e => !before || new Date(e.when) < before).sort((a, b) => a.when < b.when ? -1 : 1).forEach(e => by[e.topic] && by[e.topic].push(e));
  return by;
}
function personal(c, by) {
  let plus = 0, minus = 0, n = 0, answers = 0;
  Object.values(by).forEach(evts => { evts.forEach(e => answers += +e.total || 0);
    walk(evts, 1).hist.forEach(h => { n++; const r = h.el / h.S; if (h.pass && r >= .8) plus++; else if (!h.pass && r <= 1.2) minus++; }); });
  return { f: Math.min(2.5, Math.max(.5, Math.exp(.12 * (plus - minus)))), n, answers };
}
function compute(c, before) {
  const by = byTopic(c, before), me = personal(c, by), st = {}, now = before || new Date();
  c.topics.forEach(t => {
    const w = walk(by[t.id], me.f), lvl = levelOf(w.S, w.n);
    const due = w.last ? new Date(new Date(w.last.when).getTime() + w.S * DAY) : null;
    st[t.id] = { S: w.S, level: lvl, last: w.last, n: w.n, due, overdue: !!due && dd(now, due) <= 0, holding: lvl >= 2 && !!due && dd(now, due) > 0 };
  });
  return { st, me };
}
const LV = ["var(--l0)", "var(--l1)", "var(--l2)", "var(--l3)", "var(--l4)", "var(--l5)"];
const LVN = ["never tested", "shaky", "getting there", "solid", "strong", "locked in"];
const dotStyle = l => !l ? "" : `background:${LV[l]}${l >= 4 ? ";border-radius:0;clip-path:var(--four)" : ""}`;
const starHtml = (l, cls = "", style = "") => `<i class="star ${l ? "" : "off"} ${l >= 4 ? "mastered" : ""} ${cls}" style="${l ? `--c:${LV[l]};` : ""}${style}" aria-hidden="true"></i>`;
const fmtDay = d => new Date(d).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
// a little constellation for a set of topics: one star per topic in order, faint lines to what each builds on
function miniSky(ts, st, hi, W = 360, H = 132) {
  const n = ts.length, ix = new Map(ts.map((t, i) => [t.id, i]));
  let seed = 7; ts.forEach(t => [...String(t.id)].forEach(ch => { seed = (seed * 31 + ch.charCodeAt(0)) % 2147483647; }));
  const r = () => (seed = (seed * 16807 + 1) % 2147483647) / 2147483647;
  const P = ts.map((t, i) => [n === 1 ? W / 2 : 36 + (W - 72) * i / (n - 1), H / 2 + Math.sin(i * 1.2 + r() * 1.5) * 28 + (r() - .5) * 16]);
  const f = x => x.toFixed(1);
  const dust = Array.from({ length: Math.round(W / 7) }, () => `<circle cx="${f(r() * W)}" cy="${f(r() * H)}" r="${(.4 + r() * .75).toFixed(2)}" fill="#ddd6cc" opacity="${(.12 + r() * .38).toFixed(2)}"/>`).join("");
  const lines = ts.flatMap((t, i) => (t.needs || []).filter(x => ix.has(x)).map(x => { const a = P[ix.get(x)], b = P[i]; return `<line x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(b[0])}" y2="${f(b[1])}" class="ln" stroke="#f0c88c" stroke-opacity=".2" stroke-width="1"/>`; })).join("");
  const stars = ts.map((t, i) => { const l = st[t.id].level, c = LV[l], rr = l ? 1.9 + l * .55 : 1.7, [x, y] = P[i];
    const ring = window.AG && AG.ringed(t.id) ? `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rr + 4)}" fill="none" stroke="#cfc8bd" stroke-width="1" opacity=".6"/>` : "";
    const tag = t.id === hi ? `<text x="${f(x)}" y="${f(y - rr * 2.1 - 9)}" text-anchor="middle" font-size="11" font-weight="600" fill="currentColor">next</text><path d="M${f(x - 3.5)} ${f(y - rr * 2.1 - 6)}h7l-3.5 4z" fill="currentColor"/>` : "";
    if (l >= 4) { const R = rr * 2.1, w = R * .22; return `${ring}${tag}<path d="M${f(x)} ${f(y - R)}L${f(x + w)} ${f(y - w)}L${f(x + R)} ${f(y)}L${f(x + w)} ${f(y + w)}L${f(x)} ${f(y + R)}L${f(x - w)} ${f(y + w)}L${f(x - R)} ${f(y)}L${f(x - w)} ${f(y - w)}Z" fill="${c}"/>`; }
    return `${ring}${tag}${l ? `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rr * 2.2)}" fill="${c}" opacity=".1"/>` : ""}<circle cx="${f(x)}" cy="${f(y)}" r="${f(rr)}" fill="${c}"/>`; }).join("");
  return `<svg class="mini" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${dust}${lines}${stars}</svg>`;
}
const figHtml = p => `<span class="fig">${p}<small>%</small></span>`;
const ringHtml = (p, sm) => `<span class="ring ${sm ? "sm" : ""}" style="--p:${p}">${sm ? `<b>${sm}</b>` : `<b>${p}<small>%</small></b>`}</span>`;
const dotHtml = (l, extra = "") => `<i class="dot ${l ? "" : "no"}" style="${dotStyle(l)}${extra}"></i>`;
const legend = () => `<div class="legend">${[0, 1, 2, 3, 4, 5].map(l => `<span>${starHtml(l)}${LVN[l]}</span>`).join("")}<span>${starHtml(2, "studied")}ring: 25+ min of focus</span></div>`;
function learnLine(me) {
  if (me.n < 3) return `Afterglow learns how long you remember things from your own answers. After a few quick checks it starts spacing them for you.`;
  if (me.f > 1.05) return `You remember topics well, so checks come less often. Based on your ${me.answers} answers.`;
  if (me.f < .95) return `Topics fade a bit faster for you, so checks come sooner. Based on your ${me.answers} answers.`;
  return `Checks follow the normal spacing for now. Based on your ${me.answers} answers.`;
}
function logResult(topicId, score, total, source) {
  const c = course(); c.events = c.events || [];
  c.events.push({ id: uid(), topic: topicId, when: new Date().toISOString(), score, total, source }); save();
}

/* ================= Today's plan ================= */
function phaseInfo(c) {
  const t = c.test; if (!t) return null;
  const test = fromYmd(t.date), set = sod(t.setOn || Date.now()), today = sod(Date.now());
  const span = Math.max(1, dd(set, test)), left = dd(today, test);
  const reviewDays = Math.max(1, Math.min(5, Math.round(span * .35)));
  const finalDay = new Date(test.getTime() - DAY), reviewStart = new Date(finalDay.getTime() - reviewDays * DAY);
  const phase = left <= 0 ? "over" : dd(today, finalDay) <= 0 ? "final" : dd(today, reviewStart) <= 0 ? "review" : "learn";
  return { test, set, span, left, finalDay, reviewStart, phase };
}
const sec = id => /^\d+[a-z]?\.\d/.test(id) ? "§" + id : /^T\d+$/.test(id) ? "" : String(id);   // textbook section, not a unit number; T1, T2... are made-up ids from a pasted list, so they stay hidden
const lab = t => (sec(t.id) + " " + t.name).trim();
function nextOf(c, st) {
  const it = plan(c).items.find(i => !i.done); if (!it) return null;
  const any = c.topics.some(t => st[t.id].n);
  return { id: it.t.id, name: it.t.name, k: it.kind, label:it.kind === "new" ? (any ? "Learn next" : "Start with") : it.kind === "final" ? "Review next" : "Check next" };
}
const nextHtml = nx => nx ? `<span class="nx-l">${nx.label}</span><button class="nx-b" data-open="${esc(nx.id)}">${esc(lab(nx))}</button>` : "";
function plan(c) {
  const morning = sod(Date.now()), { st } = compute(c, morning), today = new Date();
  const scope = c.mode === "test" && c.test ? c.topics.filter(t => c.test.groups.includes(t.group)) : c.topics;
  const ids = new Set(scope.map(t => t.id));
  const unlearned = scope.filter(t => !st[t.id].n);
  const ready = unlearned.filter(t => t.needs.every(n => !ids.has(n) || st[n].n)).concat(unlearned.filter(t => !t.needs.every(n => !ids.has(n) || st[n].n)));
  const dueNow = scope.filter(t => st[t.id].n && dd(today, st[t.id].due) <= 0).sort((a, b) => st[a.id].due - st[b.id].due);
  const items = [], P = c.mode === "test" ? phaseInfo(c) : null;
  if (!P) dueNow.slice(0, 6).forEach(t => items.push({ t, kind: "check" }));
  else if (P.phase === "learn") {
    const days = Math.max(1, dd(today, P.reviewStart));
    ready.slice(0, Math.min(3, Math.max(1, Math.ceil(unlearned.length / days)))).forEach(t => items.push({ t, kind: "new" }));
    dueNow.slice(0, 4).forEach(t => items.push({ t, kind: "check" }));
  } else if (P.phase === "review") {
    const cand = scope.filter(t => st[t.id].n && st[t.id].due < P.test).sort((a, b) => st[a.id].due - st[b.id].due);
    ready.slice(0, 3).forEach(t => items.push({ t, kind: "new" }));
    cand.slice(0, Math.min(6, Math.max(1, Math.ceil(cand.length / Math.max(1, dd(today, P.finalDay)))))).forEach(t => items.push({ t, kind: "check" }));
  } else if (P.phase === "final") {
    [...scope].sort((a, b) => st[a.id].level - st[b.id].level || (st[a.id].due || 0) - (st[b.id].due || 0)).slice(0, 6).forEach(t => items.push({ t, kind: "final" }));
  }
  if (!items.length && ready.length && !(P && P.phase === "over")) ready.slice(0, 3).forEach(t => items.push({ t, kind: "new" }));
  const evToday = new Set((c.events || []).filter(e => isToday(e.when)).map(e => e.topic));
  items.forEach(i => i.done = evToday.has(i.t.id));
  const mins = items.reduce((a, i) => a + (i.kind === "new" ? 20 : 6), 0);
  return { items, P, mins, dueCount: dueNow.length };
}

/* ================= Claude, on the viewer's own account ================= */
let samplePromise = null;
const getSample = () => samplePromise || (samplePromise = (window.claude ? claude.use("sample") : Promise.resolve(window.AG ? AG.sample() : null)).catch(() => null));
const ERR = { not_granted: "AI wasn't allowed for this page. Textbook practice still works.", sampling_disabled: "AI isn't available on this account. Textbook practice still works.",
  rate_limited: "Claude's usage limit was reached on this account. Try again later.", session_expired: "Please sign in to Claude again.", invalid_json: "The answer came back garbled. Try again.",
  prompt_too_large: "That's too much at once. Remove the biggest file and try again.", image_rejected: "That photo couldn't be read. Try a clearer JPG or PNG.", refused: "Claude declined that request. Try different material." };
const errText = e => ERR[e?.code] || "Couldn't reach Claude. Try again in a moment.";
// MathJax loads after the page (it is big and only quizzes need it), so anything shown before then waits for it
function typeset(el) { try { if (window.MathJax?.typesetPromise) MathJax.typesetPromise([el]).catch(() => {}); else (window.AG_MATH ||= []).push(el); } catch (e) {} }

/* ================= routing ================= */
let quizTopic = null, quizKind = null, skyGroup = null, lastRoute = null, routeT = 0;
function route() {
  let r = location.hash.slice(1);
  if (window.AG && AG.route(r)) return;
  if (r === "focus") return;
  if (!course() && r !== "courses") r = "courses";
  if (!["today", "sky", "quiz", "log", "friends", "courses"].includes(r)) { if (r) { ["today", "sky", "quiz", "log", "friends"].forEach(n => $("nav-" + n).setAttribute("aria-current", "false")); $("main").innerHTML = `<section class="setupwrap"><div class="panel"><h2>That page isn’t here</h2><p class="muted">The link may be old or mistyped.</p><div class="btns"><a class="btn go" href="#today">Back to Today</a></div></div></section>`; $("tabs").hidden = !course(); return; } r = "today"; }
  ["today", "sky", "quiz", "log", "friends"].forEach(n => $("nav-" + n).setAttribute("aria-current", n === r ? "page" : "false"));
  $("tabs").hidden = !course();
  $("switch").innerHTML = course() ? `<span style="overflow:hidden;text-overflow:ellipsis">${esc(course().title)}</span>${I.down}` : "Courses";
  const m = $("main"), draw = () => ({ today: renderToday, sky: renderSky, quiz: renderQuiz, log: renderLog, friends: () => window.renderFriends?.(), courses: renderCourses })[r]();
  clearTimeout(routeT); m.classList.remove("leaving", "diving");
  if (r !== lastRoute) {
    const prevRoute = lastRoute, swap = (lastRoute === "today" && r === "sky") || (lastRoute === "sky" && r === "today"); lastRoute = r; m.classList.remove("enter", "swap"); void m.offsetWidth;
    if (swap && !matchMedia("(prefers-reduced-motion: reduce)").matches) { m.classList.add("leaving"); routeT = setTimeout(() => { m.classList.remove("leaving"); m.classList.add("swap"); draw(); setTimeout(() => m.classList.remove("swap"), 1000); }, 220); return; }
    if (prevRoute === "quiz" && (r === "today" || r === "sky") && window.AGL_ORB?.returning() && !matchMedia("(prefers-reduced-motion: reduce)").matches) { m.classList.add("swap"); draw(); setTimeout(() => m.classList.remove("swap"), 1000); return; }
    m.classList.add("enter");
  }
  draw();
}
addEventListener("hashchange", route);
(() => {   // gliding tab underline: follows whichever tab is current, however it got set
  const tabs = $("tabs"), ind = document.createElement("i"); ind.className = "ind none"; ind.setAttribute("aria-hidden", "true");
  tabs.append(ind); tabs.classList.add("has-ind");
  let lastL = null;
  const place = () => {
    const a = tabs.querySelector('a[aria-current="page"]');
    if (!a || tabs.hidden) { ind.classList.add("none"); return; }
    const l = a.offsetLeft, r = tabs.scrollWidth - l - a.offsetWidth, first = lastL === null || ind.classList.contains("none");
    tabs.classList.toggle("fwd", !first && l > lastL); tabs.classList.toggle("back", !first && l < lastL);
    if (first) ind.style.transition = "none";
    ind.style.setProperty("--l", l + "px"); ind.style.setProperty("--r", r + "px"); ind.classList.remove("none"); lastL = l;
    if (first) { void ind.offsetWidth; ind.style.transition = ""; }
  };
  new MutationObserver(place).observe(tabs, { subtree: true, attributes: true, attributeFilter: ["aria-current", "hidden"] });
  addEventListener("resize", place); document.fonts?.ready.then(place); place();
})();
function go(r) { if (location.hash === "#" + r) route(); else location.hash = r; }
addEventListener("keydown", e => { if (e.key === "Escape" && skyGroup && location.hash === "#sky") { skyGroup = null; renderSky(); } });
function openTopic(id, kind) { quizTopic = id; quizKind = kind || null; go("quiz"); }

/* ================= Today ================= */
function renderToday() {
  const c = course(), { st, me } = compute(c), pl = plan(c), nx = nextOf(c, st);
  const holding = c.topics.filter(t => st[t.id].holding).length, pct = Math.round(100 * holding / c.topics.length);
  const P = pl.P, inTest = c.mode === "test";
  let planHtml = "";
  if (inTest && (!c.test || c.editTest)) {
    const t = c.test || { date: ymd(Date.now() + 14 * DAY), groups: c.groups.map(g => g.id) };
    planHtml = `<div class="panel setup"><h3>Your test</h3>
      <label class="f" for="t-date">Date<input id="t-date" type="date" value="${esc(t.date)}"></label>
      <div class="grp" role="group" aria-label="What's on it">${c.groups.map(g => `<label><input type="checkbox" value="${esc(g.id)}" ${t.groups.includes(g.id) ? "checked" : ""}>${esc(g.name)}</label>`).join("")}</div>
      <div class="btns"><button class="btn go" id="t-save">Save test</button>${c.test ? `<button class="btn" id="t-cancel">Cancel</button>` : ""}</div><span class="err" id="t-err"></span></div>`;
  } else if (P) {
    const learnD = Math.max(0, dd(P.set, P.reviewStart)), revD = Math.max(1, dd(P.reviewStart, P.finalDay)), nowAt = Math.min(100, Math.max(0, 100 * dd(P.set, new Date()) / P.span));
    planHtml = `<div class="plan"><div class="lbl" style="display:flex;justify-content:space-between"><span>Plan to ${fmt(P.test)}</span><a href="#today" id="t-edit" class="dim" style="text-decoration:none">edit</a></div>
      <div class="phases">${learnD ? `<div class="${P.phase === "learn" ? "on" : ""}" style="flex:${learnD}"></div>` : ""}<div class="${P.phase === "review" ? "on" : ""}" style="flex:${revD}"></div><div class="${P.phase === "final" ? "on" : ""}" style="flex:1"></div><span class="now" style="left:${nowAt}%"></span></div>
      <div class="phl">${learnD ? `<span style="flex:${learnD}">learn new until ${fmt(P.reviewStart)}</span>` : ""}<span style="flex:${revD}">review all</span><span style="flex:1">final</span></div></div>`;
  }
  const allNew = pl.items.length && pl.items.every(i => i.kind === "new"), title = P?.phase === "over" ? "Today" : allNew ? "New today" : inTest ? `Today, about ${pl.mins} min` : "Checks today";
  const mixed = new Set(pl.items.map(i => i.kind)).size > 1, left = pl.items.filter(i => !i.done);
  let list = "";
  if (inTest && P?.phase === "over") list = `<p class="empty">Your test date has passed. Set the next one, or switch to practice.</p>`;
  else if (!(inTest && (!c.test || c.editTest))) list = pl.items.length ? `<div class="todo">${pl.items.map(i => `<button data-t="${esc(i.t.id)}" data-k="${i.kind}" class="${i.done ? "dn" : ""}">${starHtml(st[i.t.id].level)}
      <span class="tt">${mixed ? `<span class="kind">${i.kind === "new" ? "New" : i.kind === "final" ? "Final" : "Check"}</span>` : ""}${esc(lab(i.t))}</span>
      ${i.done ? `<span class="meta">done</span>` : i.kind === "new" ? `<span class="meta">learn it</span>` : ""}</button>`).join("")}</div>${pl.items.some(i => !i.done && i.kind !== "new") ? `<p class="small">Each check is three questions</p>` : ""}`
    : `<p class="empty">${inTest ? "Nothing due today. You're on plan." : "Nothing is due. Practise something below, or set a test date."}</p>`;
  const inPlan = new Set(pl.items.map(i => i.t.id));
  const untested = c.topics.filter(t => !st[t.id].n && !inPlan.has(t.id)).slice(0, 3);
  const weak = c.topics.filter(t => st[t.id].n && !inPlan.has(t.id)).sort((a, b) => st[a.id].level - st[b.id].level).slice(0, 3);
  const row = (t, bare) => `<button data-t="${esc(t.id)}">${starHtml(st[t.id].level)}<span class="tt">${esc(lab(t))}</span>${bare ? "" : `<span class="meta">${LVN[st[t.id].level]}</span>`}</button>`;
  const extra = !inTest ? `<div class="pgrp">${untested.length ? `<span class="lbl">Not tested yet</span><div class="todo sm">${untested.map(t => row(t, true)).join("")}</div>` : ""}
      ${weak.length ? `<span class="lbl">Weakest so far</span><div class="todo sm">${weak.map(t => row(t)).join("")}</div>` : ""}
      <button class="lnk" data-go="quiz">All ${c.topics.length} topics ${I.right}</button></div>` : "";
  const nDue = c.topics.filter(t => st[t.id].overdue).length, nNew = c.topics.filter(t => !st[t.id].n).length, TT = c.topics.length;
  const nShaky = TT - holding - nDue - nNew;
  $("main").innerHTML = `<section class="stage" id="stage" style="--g:${(.07 + pct / 600).toFixed(2)}" aria-label="Topics you know right now: ${pct} percent">
      <div class="gl" id="stage-gl"></div><div class="vig"></div>
      <div class="stage-hint"><div class="nx">${nextHtml(nx)}</div>${nx ? `<button class="btn go nx-go" data-open="${esc(nx.id)}" data-k="${nx.k}">${left.length > 1 ? `Start ${left.length} topics, about ${left.reduce((a, i) => a + (i.kind === "new" ? 20 : 6), 0)} min` : "Start"}</button>` : ""}</div>
      <div class="stage-num"><span class="cap">Topics you know right now</span><b id="stage-pct">${pct}</b><i>%</i></div>
      <ul class="stage-notes"><li><span><b>${holding}</b> of ${TT} still fresh</span></li><li><span><b>${nDue}</b> due for a check</span></li>${nShaky > 0 ? `<li><span><b>${nShaky}</b> still shaky</span></li>` : ""}<li><span><b>${nNew}</b> not tested yet</span></li></ul>
      <div class="tip" id="orb-tip" hidden></div>
    </section>
    <div class="today">
    <section class="tcol">
      <h3 class="pt">${title}</h3>${list}
      ${pl.items.length && pl.items.every(i => i.done) ? `<p class="small" style="color:var(--amber)">All done for today</p>` : ""}
      <p class="learnt">${esc(learnLine(me))}</p>
      <div class="trail"><h3 class="pt">Your trail</h3>${miniSky(c.topics, st, nx?.id, 560, 168)}<p class="small">Every topic in teaching order. The one marked next is where to go.</p></div>
    </section>
    <section class="tcol">
      <h3 class="pt">Your plan</h3>
      <div class="mode" role="group" aria-label="Mode"><button id="m-test" aria-pressed="${inTest}">${c.test ? `Test on ${fmt(fromYmd(c.test.date))}` : "Test on a date"}</button><button id="m-prac" aria-pressed="${!inTest}">Just practice</button></div>
      ${planHtml}
      ${extra}
      ${c.example ? `<p class="small dim">Example course with sample results. Set up your own from Courses.</p>` : ""}
    </section></div>`;
  $("m-test").onclick = () => { c.mode = "test"; save(); renderToday(); };
  $("m-prac").onclick = () => { c.mode = "practice"; c.editTest = false; save(); renderToday(); };
  if ($("t-edit")) $("t-edit").onclick = e => { e.preventDefault(); c.editTest = true; renderToday(); };
  if ($("t-cancel")) $("t-cancel").onclick = () => { c.editTest = false; renderToday(); };
  if ($("t-save")) $("t-save").onclick = () => {
    const date = $("t-date").value, groups = [...document.querySelectorAll(".grp input:checked")].map(x => x.value);
    if (!date || dd(new Date(), fromYmd(date)) < 1) { $("t-err").textContent = "Pick a date after today"; return; }
    if (!groups.length) { $("t-err").textContent = "Tick at least one part of the course"; return; }
    c.test = { date, groups, setOn: new Date().toISOString() }; c.editTest = false; save(); renderToday();
  };
  document.querySelectorAll("[data-t]").forEach(b => b.onclick = () => openTopic(b.dataset.t, b.dataset.k || "start"));
  document.querySelectorAll("[data-go]").forEach(b => b.onclick = () => { quizTopic = null; go(b.dataset.go); });
  document.querySelectorAll("[data-open]").forEach(b => b.onclick = () => openTopic(b.dataset.open, b.dataset.k || "start"));
  startStage(c, st, pct);
}

/* hero stage: particle sphere (three.js module at the bottom of the page) + count-up */
const counted = new Set();
function startStage(c, st, pct) {
  const nx = nextOf(c, st);
  const num = $("stage-pct"), key = store.current + ":" + pct;
  if (num && !counted.has(key) && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    counted.add(key); const t0 = performance.now(), D = 1100;
    (function step(t) { if (!num.isConnected) return; const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); num.textContent = Math.round(pct * e); if (k < 1) requestAnimationFrame(step); })(t0);
  }
  const tip = $("orb-tip"), stage = $("stage");
  const cfg = {
    el: $("stage-gl"), mode: "home", next: nx ? nx.id : null,
    topics: c.topics.map(t => ({ id: t.id, name: t.name, needs: t.needs || [], group: t.group, level: st[t.id].level, overdue: st[t.id].overdue, n: st[t.id].n, due: st[t.id].due, study: window.AG ? AG.studyFrac(t.id) : 0 })),
    onPick: id => openTopic(id, "start"),
    onHover: (i, x, y) => {
      if (i < 0) { tip.hidden = true; return; }
      const t = cfg.topics[i], r = stage.getBoundingClientRect();
      tip.hidden = false; tip.style.left = (x - r.left) + "px"; tip.style.top = (y - r.top) + "px";
      tip.innerHTML = `${esc(lab(t))}<span>${t.n ? LVN[t.level] + (t.overdue ? ", due now" : ", next check " + fmt(t.due)) : (t.id === nx?.id ? "not tested yet, start here" : "not tested yet")}</span>`;
    }
  };
  window.__orbCfg = cfg;
  if (window.AGL_ORB) window.AGL_ORB.mount(cfg);
}

/* ================= Sky ================= */
function renderSky() {
  const c = course(), { st } = compute(c), nx = nextOf(c, st);
  const inG = g => c.topics.filter(t => t.group === g), chs = g => [...new Set(inG(g).map(t => t.chapter))];
  const chName = k => c.chapters?.[k] || (k ? "Part " + k : "Topics");
  const solid = ts => ts.length ? Math.round(100 * ts.filter(t => st[t.id].holding).length / ts.length) : 0;
  const tile = t => { const s = st[t.id];
    return `<button class="tp" data-t="${esc(t.id)}">${starHtml(s.level)}<b>${esc(lab(t))}</b><span class="${s.overdue ? "due" : ""}">${!s.n ? "never tested" : s.overdue ? "due for a check" : `${LVN[s.level]}, check ${fmt(s.due)}`}</span><span class="lv">${[1, 2, 3, 4, 5].map(l => `<i class="${s.level >= l ? "on" : ""}"></i>`).join("")}</span></button>`; };
  if (skyGroup && c.groups.some(g => g.id === skyGroup)) {
    const g = c.groups.find(x => x.id === skyGroup), ts = inG(g.id);
    $("main").innerHTML = `<div style="display:grid;gap:calc(24px * var(--k))"><div class="btns"><button class="btn" id="back">${I.left} All parts</button></div>
      <div class="hd"><h2>${esc(g.name)}</h2><p>${ts.filter(t => st[t.id].holding).length} of ${ts.length} topics known right now${g.note ? `, ${esc(g.note)}` : ""}</p></div>
      <div class="panel" style="padding:0;overflow:hidden">${miniSky(ts, st, nx?.id, ...(innerWidth < 640 ? [420, 210] : [1100, 150])).replace('class="mini"', 'class="mini" style="height:auto;border:0"')}</div>
      ${chs(g.id).map(ch => `<section style="display:grid;gap:calc(12px * var(--k))"><h3 class="chap">${esc(chName(ch))}</h3><div class="topics">${inG(g.id).filter(t => t.chapter === ch).map(tile).join("")}</div></section>`).join("")}</div>`;
    $("back").onclick = () => { skyGroup = null; renderSky(); };
  } else {
    $("main").innerHTML = `<div style="display:grid;gap:calc(16px * var(--k))"><div class="sky" id="sky"><div class="nx sky-nx">${nextHtml(nx)}</div><div class="tip" id="sky-tip" hidden></div></div>${legend()}<div class="parts">${c.groups.filter(g => inG(g.id).length).map(g => { const ts = inG(g.id), p = solid(ts); return `
      <button class="part" data-g="${esc(g.id)}"><div class="meta"><h2>${esc(g.name)}</h2><span><b>${p}%</b> known right now, ${ts.filter(t => st[t.id].holding).length} of ${ts.length} topics</span>${g.note ? `<span class="cnote">${esc(g.note)}</span>` : ""}</div>
        ${miniSky(ts, st, nx?.id, 520, 96)}
        <div class="chs">${chs(g.id).map(ch => { const cts = inG(g.id).filter(t => t.chapter === ch); return `<div class="chrow"><span>${esc(chName(ch))}</span><span class="dots">${cts.map(t => dotHtml(st[t.id].level)).join("")}</span><em>${cts.filter(t => st[t.id].holding).length}/${cts.length}</em></div>`; }).join("")}</div></button>`; }).join("")}</div></div>`;
    document.querySelectorAll("[data-g]").forEach(b => b.onclick = () => { skyGroup = b.dataset.g; renderSky(); });
    document.querySelectorAll("[data-open]").forEach(b => b.onclick = () => openTopic(b.dataset.open, "start"));
    startSky(c, st);
  }
  document.querySelectorAll(".tp").forEach(b => b.onclick = () => openTopic(b.dataset.t, "check"));
}

/* ================= Sky: the same 3D scene as Today, seen from above ================= */
function startSky(c, st) {
  const nx = nextOf(c, st);
  const box = $("sky"), tip = $("sky-tip"); if (!box) return;
  const cfg = {
    el: box, mode: "sky", next: nx ? nx.id : null, groupNotes: Object.fromEntries(c.groups.map(g => { const ts = c.topics.filter(t => t.group === g.id); return [g.id, ts.some(t => st[t.id].n) ? `${ts.filter(t => st[t.id].holding).length} of ${ts.length} known` : "not started"]; })), groupNames: Object.fromEntries(c.groups.map(g => [g.id, g.name])),
    topics: c.topics.map(t => ({ id: t.id, name: t.name, needs: t.needs || [], group: t.group, level: st[t.id].level, overdue: st[t.id].overdue, n: st[t.id].n, due: st[t.id].due, study: window.AG ? AG.studyFrac(t.id) : 0 })),
    onPick: id => openTopic(id, "check"),
    onHover: (i, x, y) => {
      if (i < 0) { tip.hidden = true; return; }
      const t = cfg.topics[i], r = box.getBoundingClientRect();
      tip.hidden = false; tip.style.left = Math.min(r.width - 220, x - r.left + 14) + "px"; tip.style.top = (y - r.top + 14) + "px";
      tip.innerHTML = `${esc(lab(t))}<span>${t.n ? LVN[t.level] + (t.overdue ? ", due now" : ", next check " + fmt(t.due)) : (t.id === nx?.id ? "not tested yet, start here" : "not tested yet")}</span>`;
    }
  };
  window.__orbCfg = cfg; if (window.AGL_ORB) window.AGL_ORB.mount(cfg);
}

/* ================= Quiz / topic page ================= */
function renderQuiz() {
  const c = course(), { st } = compute(c), t = c.topics.find(x => x.id === quizTopic);
  if (!t) {
    const order = [...c.topics].sort((a, b) => (st[b.id].overdue - st[a.id].overdue) || st[a.id].level - st[b.id].level);
    const due = order.filter(x => st[x.id].overdue);
    const tile = (x, bare) => { const s = st[x.id]; return `<button class="tp" data-t="${esc(x.id)}">${starHtml(s.level)}<b>${esc(lab(x))}</b>${bare ? "" : `<span class="${s.overdue ? "due" : ""}">${!s.n ? "never tested" : s.overdue ? "due for a check" : LVN[s.level]}</span>`}<span class="lv">${[1, 2, 3, 4, 5].map(l => `<i class="${s.level >= l ? "on" : ""}"></i>`).join("")}</span></button>`; };
    $("main").innerHTML = `<div style="display:grid;gap:calc(24px * var(--k))"><div class="hd"><h2>Pick a topic</h2><p>Every quiz is written for your course and your level. Your score moves the star.</p></div>
      ${due.length ? `<section style="display:grid;gap:calc(12px * var(--k))"><h3 class="chap">Due for a check</h3><div class="topics">${due.map(x => tile(x, true)).join("")}</div></section>` : ""}
      ${c.groups.filter(g => c.topics.some(t => t.group === g.id)).map(g => `<section style="display:grid;gap:calc(12px * var(--k))"><h3 class="chap">${esc(g.name)}</h3><div class="topics">${c.topics.filter(t => t.group === g.id && !st[t.id].overdue).map(x => tile(x)).join("")}</div></section>`).join("")}</div>`;
    document.querySelectorAll("[data-t]").forEach(b => b.onclick = () => openTopic(b.dataset.t, "start"));
    return;
  }
  const s = st[t.id], needs = t.needs.map(n => c.topics.find(x => x.id === n)).filter(Boolean);
  const status = !s.n ? "Never tested" : s.overdue ? "Due for a quick check" : `Next check around ${fmt(s.due)}`;
  const auto = quizKind; quizKind = null;   // came from a tap on Today, Sky or the picker: start right away
  $("main").innerHTML = `<div class="today">
    <div class="left">
      <div class="btns"><button class="btn" id="qBack">${I.left} Back</button><button class="btn" id="qOther">Other topic</button></div>
      <div style="display:grid;gap:calc(12px * var(--k))"><div class="th">${starHtml(s.level, "big")}<div style="display:grid;gap:calc(8px * var(--k));min-width:0"><span class="eye">${esc([sec(t.id), (c.groups.find(g => g.id === t.group) || {}).name].filter(Boolean).join(", "))}</span><h2>${esc(t.name)}</h2></div></div>
        <div style="display:flex;gap:calc(12px * var(--k));align-items:center"><span class="lv" id="lvNow">${[1, 2, 3, 4, 5].map(l => `<i class="${s.level >= l ? "on" : ""}"></i>`).join("")}</span><span class="small muted" id="lvText">${s.n ? `level ${s.level} of 5, ${LVN[s.level]}` : "not started"}</span></div>
        <span class="small ${s.overdue ? "due" : "muted"}" id="dueNow">${status}</span>
        ${needs.length ? `<span class="small dim">Builds on ${needs.map(n => `${esc(sec(n.id) || n.name)} ${dotHtml(st[n.id].level, ";width:9px;height:9px")}`).join(", ")}</span>` : ""}</div>
      <div class="panel" id="aiPanel"><h3 class="pt">Practice</h3><div class="btns"><button class="btn go" id="aiStd">5-question quiz</button><button class="btn" id="aiCheck">Quick check, 3 questions</button><button class="btn" id="aiHard">Harder, 5 questions</button></div>
        <button class="btn" id="aiLearn" style="justify-self:start">Explain it to me first</button>
        <span class="small dim" id="aiMsg"></span><span class="err" id="aiErr"></span></div>
      <div class="panel" id="phPanel" hidden><h3>Check my handwritten work</h3><p class="small muted">Take a photo of your working on a problem from this topic. It's marked step by step and counts toward your level.</p>
        <label class="f" for="ph-f">Photo<input id="ph-f" type="file" accept="image/*" capture="environment"></label>
        <div class="btns"><button class="btn" id="phGo">Check it</button><span class="small dim" id="phMsg"></span></div><span class="err" id="phErr"></span></div>
      <details class="small"><summary>Did problems on paper? Log your score</summary>
        <p class="small muted">${t.problems ? `Textbook problems for this topic: ${esc(t.problems)}.` : ""}</p>
        <div class="num"><label class="f" for="tb-r">Got right<input id="tb-r" type="number" min="0" value="0" inputmode="numeric"></label><label class="f" for="tb-n">Out of<input id="tb-n" type="number" min="1" value="5" inputmode="numeric"></label><button class="btn" id="tbSave">Save</button></div>
        <span class="err" id="tbErr"></span></details>
    </div>
    <div class="left">
      <div id="lesson" class="q" hidden></div>
      <div id="quizBox" style="display:grid;gap:calc(16px * var(--k))"><div class="panel where"><h3 class="pt">Where it sits in ${esc((c.groups.find(g => g.id === t.group) || {}).name || "your course")}</h3>${miniSky(c.topics.filter(x => x.group === t.group), st, t.id, 560, 150).replace('class="mini"', 'class="mini" style="height:auto"')}<p class="muted" id="whereNote">Take a quiz and your score moves this star.</p></div></div>
      <div id="result"></div>
    </div></div>`;
  $("qBack").onclick = () => history.length > 1 ? history.back() : go("today");
  $("qOther").onclick = () => { quizTopic = null; renderQuiz(); };
  $("tbSave").onclick = () => {
    const r = Math.max(0, Math.floor(+$("tb-r").value || 0)), n = Math.max(1, Math.floor(+$("tb-n").value || 1));
    if (r > n) { $("tbErr").textContent = "Right can't be more than the total"; return; }
    $("tbErr").textContent = ""; record(t, r, n, "textbook");
  };
  $("aiCheck").onclick = () => aiQuiz(c, t, 3, false, "quick check");
  $("aiStd").onclick = () => aiQuiz(c, t, 5, false, "practice quiz");
  $("aiHard").onclick = () => aiQuiz(c, t, 5, true, "hard quiz");
  $("aiLearn").onclick = () => aiLesson(c, t);
  $("phGo").onclick = () => photoCheck(c, t);
  getSample().then(async smp => {
    if (!$("aiPanel")) return;
    if (!smp) { $("aiMsg").textContent = (window.AG_CONFIG && window.AG_CONFIG.sharedClaude ? "Quizzes are off until you sign in." : "Quizzes are off until you connect your own Claude server in your account settings.") + " You can still log paper practice below."; ["aiCheck", "aiStd", "aiHard", "aiLearn"].forEach(i => $(i).disabled = true); if ($("whereNote")) $("whereNote").textContent = "Scores you log from paper practice move this star."; return; }
    const lim = await smp.limits().catch(() => null); if (lim?.images && $("phPanel")) $("phPanel").hidden = false;
    if (auto) auto === "check" && s.n ? aiQuiz(c, t, 3, false, "quick check") : aiQuiz(c, t, 5, false, "practice quiz");
  });
}
let lessonCtl = null;
async function aiLesson(c, t) {
  const sample = await getSample(); if (!sample) return;
  const box = $("lesson"); box.hidden = false; box.textContent = "Thinking...";
  lessonCtl?.abort(); lessonCtl = new AbortController();
  const prompt = `Teach ${t.id} ${t.name} from ${c.title} (${c.level || ""}) to a student seeing it for the first time.
Plain text only, no markdown symbols. Under 200 words: what it is in one or two sentences, the key rule or method, then one short worked example. Write math in LaTeX inside \\( \\).`;
  try {
    await sample(prompt, { signal: lessonCtl.signal, onText: ({ text }) => { box.textContent = text; } });
    typeset(box);
  } catch (e) { if (e.code !== "cancelled") box.textContent = (e.text ? e.text + "\n\n" : "") + errText(e); }
}
function record(t, right, total, source, lost = 0) {
  const c = course(), before = compute(c).st[t.id], planets = window.AG?.planetCount?.();
  logResult(t.id, Math.max(0, right - lost), total, source);
  const { st, me } = compute(c), a = st[t.id];
  const moved = a.level > before.level ? `moved up to <b class="a">level ${a.level} of 5</b>` : a.level < before.level ? `dropped to level ${a.level} of 5, so it comes back sooner` : `is at <b class="a">level ${a.level} of 5</b>`;
  // the header above the quiz shows the new level too
  if ($("lvNow")) { $("lvNow").querySelectorAll("i").forEach((el, i) => el.classList.toggle("on", a.level > i)); $("lvText").textContent = `level ${a.level} of 5, ${LVN[a.level]}`; $("dueNow").textContent = `Next check ${fmt(a.due)}`; $("dueNow").className = "small muted"; }
  $("result").innerHTML = `<div class="res"><span class="lbl">${right} of ${total} right</span>
    <span class="lv">${[1, 2, 3, 4, 5].map(l => `<i class="${a.level >= l ? "on" : ""}"></i>`).join("")}</span>
    <span>${esc(lab(t))} ${moved}. Next check around <b class="a">${fmt(a.due)}</b>.</span>
    ${lost ? `<span class="small muted">You went over time, so this counts as ${Math.max(0, right - lost)} of ${total}.</span>` : ""}${window.AG?.newPlanet?.(planets) || ""}
    <span class="small dim">${esc(learnLine(me))}</span>
    <div class="btns">${(() => { const n2 = nextOf(c, st); return n2 && n2.id !== t.id ? `<button class="btn go" id="toNext">Next: ${esc(lab(n2))}</button><button class="btn" id="toToday">Back to Today</button>` : `<button class="btn go" id="toToday">Back to Today</button>`; })()}</div></div>`;
  $("toToday").onclick = () => go("today");
  if ($("toNext")) { const n2 = nextOf(c, st); $("toNext").onclick = () => { quizTopic = n2.id; quizKind = n2.k; route(); }; }
  $("result").scrollIntoView({ behavior: "smooth", block: "nearest" });
}
async function aiQuiz(c, t, n, hard, source) {
  const sample = await getSample(); if (!sample) return;
  const ids = ["aiCheck", "aiStd", "aiHard"].filter(i => $(i));
  $("aiErr").textContent = ""; $("quizBox").innerHTML = `<p class="empty">Writing ${n} questions on ${esc(t.name)}...</p>`; $("result").innerHTML = ""; $("aiMsg").textContent = "";
  ids.forEach(i => $(i).disabled = true);
  const needs = t.needs.map(x => (c.topics.find(y => y.id === x) || {}).name).filter(Boolean);
  let book = null;
  try { book = window.AGB ? await AGB.forQuiz(c, t) : null; }
  catch (e) { $("quizBox").innerHTML = ""; $("aiErr").textContent = e.say || "The textbook couldn't be read."; ids.forEach(i => $(i) && ($(i).disabled = false)); return; }
  if (book) $("quizBox").innerHTML = `<p class="empty">Writing ${n} questions from ${esc(book.from)}...</p>`;
  const prompt = `Write a ${hard ? "HARD (test-level, multi-step, common traps)" : "test-level"} multiple choice quiz.
Course: ${c.title}. Level: ${c.level || "unknown"}. Topic: ${t.id} ${t.name}.${needs.length ? " It builds on: " + needs.join(", ") + "." : ""}
${n} questions, each with 4 choices, exactly one correct, solvable without a calculator in 1 to 3 minutes. Vary the question types. Write math in LaTeX inside \\( \\). Double-check every answer.
Reply with ONLY JSON: [{"q": string, "choices": [4 strings], "answer": index 0-3, "why": "2-3 sentence worked solution"}]${book ? book.text : ""}`;
  try {
    const qs = await sample.json(prompt, { cache: false });
    if (!Array.isArray(qs) || !qs.length) throw { code: "invalid_json" };
    const box = $("quizBox"); box.innerHTML = ""; $("aiStd")?.classList.remove("go"); // Submit is the one filled button now
    qs.forEach((q, i) => {
      const el = document.createElement("div"); el.className = "q";
      const stem = document.createElement("div"); stem.className = "stem"; const qn = document.createElement("span"); qn.className = "qn"; qn.textContent = `Question ${i + 1} of ${qs.length}`; stem.append(qn, document.createTextNode(q.q)); el.append(stem);
      const opts = document.createElement("div"); opts.className = "opts";
      (q.choices || []).forEach((ch, j) => { const lb = document.createElement("label"), inp = document.createElement("input");
        inp.type = "radio"; inp.name = "aq" + i; inp.value = j; inp.id = `aq${i}-${j}`; lb.htmlFor = inp.id;
        const lt = document.createElement("b"); lt.className = "ltr"; lt.textContent = "ABCD"[j] || ""; const sp = document.createElement("span"); sp.textContent = ch; lb.append(inp, lt, sp); opts.append(lb); });
      el.append(opts);
      const why = document.createElement("div"); why.className = "why"; why.hidden = true; why.textContent = (q.why || "") + (book && q.from ? ` (From the textbook: ${q.from})` : ""); el.append(why);
      box.append(el);
    });
    // a generous limit, 2 and a half minutes a question: going over costs one point, like running out of time on a test
    const began = Date.now(), limit = qs.length * 150000, mmss = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
    const clock = document.createElement("p"); clock.className = "small muted clock"; box.append(clock);
    const tickClock = () => { const ms = Date.now() - began; clock.textContent = ms > limit ? `${mmss(ms)}, over the ${mmss(limit)} limit` : `${mmss(ms)} of ${mmss(limit)}. Going over costs one point.`; };
    tickClock(); const timer = setInterval(() => clock.isConnected ? tickClock() : clearInterval(timer), 1000);
    const act = document.createElement("div"); act.className = "btns";
    const chk = document.createElement("button"); chk.className = "btn go"; chk.textContent = "Submit"; act.append(chk); box.append(act);
    chk.onclick = () => {
      if (qs.some((q, i) => !box.children[i].querySelector("input:checked"))) { $("aiErr").textContent = "Answer every question first"; return; }
      $("aiErr").textContent = "";
      let right = 0;
      qs.forEach((q, i) => { const el = box.children[i], picked = el.querySelector("input:checked"), ans = /^[A-D]$/i.test(String(q.answer).trim()) ? "ABCD".indexOf(String(q.answer).trim().toUpperCase()) : Number(q.answer);   // some replies give the letter, not the index
        el.querySelectorAll("label").forEach((lb, j) => { if (j === ans) lb.classList.add("correct"); if (picked && +picked.value === j && j !== ans) lb.classList.add("picked"); });
        const ok = picked && +picked.value === ans; if (ok) right++; el.classList.add(ok ? "right" : "wrong"); el.querySelector(".why").hidden = false;
        el.querySelectorAll("input").forEach(x => x.disabled = true); });
      chk.remove(); clearInterval(timer); clock.textContent = `Took ${mmss(Date.now() - began)}`; record(t, right, qs.length, source, Date.now() - began > limit ? 1 : 0); typeset(box);
    };
    $("aiMsg").textContent = ""; typeset(box);
  } catch (e) { $("quizBox").innerHTML = ""; $("aiStd")?.classList.add("go"); $("aiErr").textContent = errText(e); }
  finally { ids.forEach(i => $(i) && ($(i).disabled = false)); }
}
async function photoCheck(c, t) {
  const sample = await getSample(), f = $("ph-f").files[0];
  $("phErr").textContent = "";
  if (!f) { $("phErr").textContent = "Choose or take a photo first"; return; }
  $("phGo").disabled = true; $("phMsg").textContent = "Marking your work...";
  const prompt = `This photo is a student's handwritten working on a problem from ${c.title} (${c.level || ""}), topic ${t.id} ${t.name}.
Read the problem and the working. Check every step. Reply with ONLY JSON:
{"problem": "what the problem asks, one line", "score": steps correct, "total": number of steps, "firstMistake": "the first wrong line and what is wrong, or empty if all correct", "feedback": "2-3 short sentences"}`;
  try {
    const r = await sample.json(prompt, { images: [f] });
    const total = Math.max(1, Math.floor(Number(r.total) || 1)), score = Math.min(total, Math.max(0, Math.floor(Number(r.score) || 0)));
    const box = $("quizBox"); box.innerHTML = "";
    const d = document.createElement("div"); d.className = "q " + (r.firstMistake ? "wrong" : "right");
    [["small muted", r.problem], ["", r.firstMistake ? "First mistake: " + r.firstMistake : "Every step checks out"], ["small muted", r.feedback]].forEach(([cl, tx]) => { if (!tx) return; const p = document.createElement("p"); p.className = cl; p.textContent = tx; d.append(p); });
    box.append(d); record(t, score, total, "photo check"); typeset(box);
  } catch (e) { $("phErr").textContent = errText(e); }
  finally { $("phGo").disabled = false; $("phMsg").textContent = ""; }
}

/* ================= Log ================= */
function renderLog() {
  const c = course(), ev = [...(c.events || [])].sort((a, b) => a.when < b.when ? 1 : -1), name = id => (c.topics.find(t => t.id === id) || {}).name || "", { st } = compute(c);
  const qs = ev.reduce((a, e) => a + (+e.total || 0), 0), rt = ev.reduce((a, e) => a + (+e.score || 0), 0), tops = new Set(ev.map(e => e.topic)).size;
  let last = "", rows = "";
  ev.forEach(e => { const d = fmtDay(e.when); if (d !== last) { rows += `<h3 class="day">${esc(d)}</h3>`; last = d; }
    const p = Math.round(100 * (+e.score || 0) / Math.max(1, +e.total || 1));
    rows += `<div class="lr" id="row-${esc(e.id)}"><span class="sc ${p === 100 ? "full" : ""}">${esc(e.score)}/${esc(e.total)}</span><div class="lt"><b>${esc(sec(e.topic))} <i>${esc(name(e.topic))}</i></b>${e.source === "sample" ? "" : `<span>${esc(e.source)}</span>`}</div>${starHtml(st[e.topic]?.level || 0)}<button aria-label="Delete this result" data-del="${esc(e.id)}">${I.x}</button></div>`; });
  $("main").innerHTML = `<div class="setupwrap" style="max-width:calc(900px * var(--k))"><div class="hd"><h2>Every result</h2><p>Only actual results count: quizzes, checks, textbook practice and marked work. Nothing is guessed.</p></div>
    ${ev.length ? `<div class="stats"><div><b>${ev.length}</b><span>results logged</span></div><div><b>${qs}</b><span>questions answered</span></div><div><b>${qs ? Math.round(100 * rt / qs) : 0}%</b><span>right overall</span></div><div><b>${tops}</b><span>of ${c.topics.length} topics tested</span></div></div>
    <div class="lg">${rows}</div>`
    : `<div class="panel" style="justify-items:center;text-align:center;padding:calc(48px * var(--k)) calc(24px * var(--k))">${starHtml(0, "big")}<h3 class="pt">No results yet</h3><p class="muted">Finish a quick check or some textbook problems and they'll show up here.</p><a class="btn go" href="#quiz">Take a quiz</a></div>`}</div>`;
  document.querySelectorAll("[data-del]").forEach(b => b.onclick = () => {
    const row = $("row-" + b.dataset.del); if (row.dataset.confirm) return;
    row.dataset.confirm = 1; const s = document.createElement("span"); s.style.gridColumn = "1/-1"; s.innerHTML = `Delete this result? <button class="btn" data-yes>Yes, delete</button> <button class="btn" data-no>Keep</button>`; row.append(s);
    s.querySelector("[data-yes]").onclick = () => { c.events = c.events.filter(e => e.id !== b.dataset.del); save(); renderLog(); };
    s.querySelector("[data-no]").onclick = () => renderLog();
  });
}

/* ================= Courses + uploads ================= */
function renderCourses() {
  const list = Object.entries(store.courses), signedIn = !!localStorage.getItem("ag.auth");
  $("main").innerHTML = `<div class="setupwrap cv">
    ${list.length ? `<section style="display:grid;gap:calc(16px * var(--k))"><div class="hd"><h2>Your courses</h2></div><div class="courses">${list.map(([id, c], ci) => { const cst = compute(c).st, solidN = c.topics.filter(t => cst[t.id].holding).length; return `
      <div class="ccard">${miniSky(c.topics, cst)}<div class="cb"><div class="ctop"><div style="display:grid;gap:calc(4px * var(--k));min-width:0"><h3>${esc(c.title)}</h3><span class="small muted">${c.topics.length} topics, ${(c.events || []).length} results${c.example ? ", sample data" : ""}</span></div>${figHtml(Math.round(100 * solidN / Math.max(1, c.topics.length)))}</div>
      <div class="btns"><button class="btn${ci ? "" : " go"}" data-open="${esc(id)}">Open</button><button class="btn" data-del="${esc(id)}">Remove</button></div>
      <div class="small" id="confirm-${esc(id)}" hidden>Remove this course and all its results?${signedIn ? " It goes from your account too." : ""} <button class="btn" data-yes="${esc(id)}">Yes, remove</button> <button class="btn" data-keep="${esc(id)}">Keep it</button></div></div></div>`; }).join("")}</div></section>` : ""}
    <section class="panel" style="gap:calc(16px * var(--k))"><h2>Add a course</h2>
      <p class="small muted">Add your syllabus and any practice problems or old tests. Afterglow lays out the topics in the order you'll learn them.</p>
      <label class="drop" id="drop" for="f-files">${starHtml(4)}<span class="bg">Upload your files</span><span class="small dim">PDF, Word, photos or text. Tap to choose, or drop them here</span><input id="f-files" type="file" multiple accept=".pdf,.docx,.txt,.md,image/*"></label>
      <div class="files" id="fileList"></div>
      <label class="f" for="f-level" style="max-width:calc(320px * var(--k))">Level<select id="f-level"><option>Grade 9 or 10</option><option>Grade 11 or 12</option><option selected>University, first year</option><option>University, upper year</option><option>Other</option></select></label>
      <details><summary>No files? Paste text instead</summary><textarea id="f-paste" placeholder="Topics, chapters, test dates, practice problems..."></textarea></details>
      <div class="btns">${window.claude || (window.AG && AG.ai()) ? `<button class="btn${Object.keys(store.courses).length ? "" : " go"}" id="build">Build my course</button><button class="btn" id="example">Try the example</button>` : `<button class="btn" id="example">Try the example</button><button class="btn" id="build">Build my course</button>`}<span class="small dim" id="buildStatus"></span></div>
      ${window.claude || (window.AG && AG.ai()) ? "" : `<p class="small muted">Building from files needs ${window.AG_CONFIG && window.AG_CONFIG.sharedClaude ? "you to sign in" : "your own Claude server, set up in account settings"}. The example and "from a list" work right away.</p>`}
      <span class="err" id="buildErr"></span>
      <p class="small dim">${signedIn ? "Your courses are saved to your account, so they follow you to any device you sign in on." : "Your courses are saved in this browser, so clearing its data erases them unless you have an account."} <a href="privacy.html">What gets sent where</a></p></section></div>`;
  document.querySelectorAll("[data-open]").forEach(b => b.onclick = () => { store.current = b.dataset.open; save(); skyGroup = null; go("today"); });
  document.querySelectorAll("[data-del]").forEach(b => b.onclick = () => { $("confirm-" + b.dataset.del).hidden = false; $("confirm-" + b.dataset.del).querySelector("[data-keep]").focus(); });
  document.querySelectorAll("[data-keep]").forEach(b => b.onclick = () => { $("confirm-" + b.dataset.keep).hidden = true; });
  document.querySelectorAll("[data-yes]").forEach(b => b.onclick = () => { const bk = store.courses[b.dataset.yes]?.book; delete store.courses[b.dataset.yes]; window.AGB?.dropUnused(bk); if (store.current === b.dataset.yes) store.current = null; save(); route(); });
  $("example").onclick = () => { const id = "example"; if (!store.courses[id]) store.courses[id] = makeExample(); store.current = id; save(); go("today"); };
  const drop = $("drop");
  $("f-files").onchange = e => { addFiles(e.target.files); e.target.value = ""; };
  ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", e => addFiles(e.dataTransfer.files));
  renderFiles();
  $("build").onclick = buildCourse;
}
let uploads = [];
const PER_FILE = 50000, TOTAL = 150000, loaded = {};
function loadScript(src) { return loaded[src] || (loaded[src] = new Promise((ok, bad) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = bad; document.head.append(s); })); }
async function pdfjs() {
  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  return pdfjsLib;
}
function addFiles(list) { [...list].forEach(f => { const u = { file: f, name: f.name, text: "", images: [], status: "reading..." }; uploads.push(u); readFile(u); }); renderFiles(); }
function renderFiles() {
  const box = $("fileList"); if (!box) return;
  box.innerHTML = uploads.map((u, i) => `<div class="file"><span class="fn">${esc(u.name)}</span><span class="st">${esc(u.status)}</span><button aria-label="Remove ${esc(u.name)}" data-rm="${i}">${I.x}</button></div>`).join("");
  box.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { uploads.splice(+b.dataset.rm, 1); renderFiles(); });
}
async function readFile(u) {
  const f = u.file, n = f.name.toLowerCase();
  try {
    if (f.type.startsWith("image/")) { u.images = [f]; u.status = "photo"; }
    else if (n.endsWith(".pdf")) {
      const lib = await pdfjs(), doc = await lib.getDocument({ data: await f.arrayBuffer() }).promise;
      let text = "", read = 0;
      for (let p = 1; p <= doc.numPages && text.length < PER_FILE; p++) { const tc = await (await doc.getPage(p)).getTextContent(); text += `\n[page ${p}] ` + tc.items.map(i => i.str).join(" "); read = p; }
      if (text.replace(/\[page \d+\]|\s/g, "").length < 200 * Math.min(read, 3)) {
        for (let p = 1; p <= Math.min(4, doc.numPages); p++) {
          const pg = await doc.getPage(p), vp = pg.getViewport({ scale: 1.6 }), cv = document.createElement("canvas");
          cv.width = vp.width; cv.height = vp.height; await pg.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
          u.images.push(await new Promise(r => cv.toBlob(r, "image/jpeg", .85)));
        }
        u.status = `scanned, ${u.images.length} page${u.images.length > 1 ? "s" : ""} as photos`;
      } else { u.text = text.slice(0, PER_FILE); u.status = read < doc.numPages ? `${doc.numPages} pages, read first ${read}` : `${doc.numPages} page${doc.numPages > 1 ? "s" : ""} read`; }
    } else if (n.endsWith(".docx")) {
      await loadScript("https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js");
      u.text = (await mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() })).value.slice(0, PER_FILE); u.status = "read";
    } else { u.text = (await f.text()).slice(0, PER_FILE); u.status = "read"; }
  } catch (e) { u.status = "couldn't read this file"; u.bad = true; }
  renderFiles();
}
async function buildCourse() {
  const level = $("f-level").value, pasted = $("f-paste").value.trim();
  $("buildErr").textContent = "";
  if (uploads.some(u => u.status === "reading...")) { $("buildErr").textContent = "Still reading your files, one moment"; return; }
  const good = uploads.filter(u => !u.bad);
  if (window.AGB?.reading) { $("buildErr").textContent = "Still reading your textbook, one moment"; return; }
  const toc = window.AGB ? AGB.toc() : "";
  if (!good.length && !pasted && !toc) { $("buildErr").textContent = "Upload at least one file first, like your syllabus or course outline."; return; }
  const sample = await getSample();
  if (!sample) { $("buildErr").textContent = (window.AG_CONFIG && window.AG_CONFIG.sharedClaude ? "Building from files needs you to sign in." : "Building from files needs your own Claude server, set up in account settings.") + " You can still make a course from a list."; return; }
  let images = good.flatMap(u => u.images), dropped = 0;
  if (images.length) { const lim = await sample.limits().catch(() => null), max = lim?.images ? lim.images.maxCount : 0; dropped = Math.max(0, images.length - max); images = images.slice(0, max); }
  let budget = TOTAL, material = "";
  for (const u of good.filter(u => u.text)) { const t = u.text.slice(0, budget); budget -= t.length; material += `\n\n=== FILE: ${u.name} ===\n${t}`; if (budget <= 0) break; }
  if (pasted) material += `\n\n=== PASTED TEXT ===\n${pasted.slice(0, Math.max(5000, budget))}`;
  material += toc;
  if (!material && !images.length) { $("buildErr").textContent = "Photos can't be read on this account. Upload a PDF or Word file instead."; return; }
  $("build").disabled = true; $("buildStatus").textContent = "Reading your course... this can take up to a minute.";
  const prompt = `You are setting up a study plan for a student. Level: ${level}.
Below is whatever the student uploaded: maybe a syllabus or outline, textbook pages (the table of contents matters most), practice problem lists, past tests, or photos of handouts${images.length ? " (the attached images are part of it)" : ""}.
Turn it into topics, grouped the way the course is ASSESSED (tests or units), in the order it is TAUGHT. If there is no test schedule, group by unit.
Rules:
- 8 to 40 topics, each one teachable idea or textbook section, names of at most 5 words.
- "groups": tests or units in teaching order, 2 to 6. "note": a few words (dates or what it covers).
- "chapters": short names for chapter or theme rows, keyed by a short id.
- "needs": ids of earlier topics this one directly depends on (0 to 2 usually).
- "problems": practice problem numbers for that topic if the files list any (e.g. "#5, 7, 9"), else "".
- "id": section number if there is one (like "3.2"), else a short code like "T7".
- "title": the course name.${toc ? `
- A textbook's chapter list is included. Follow the syllabus for what is covered, and give every topic "book": the number of the textbook chapter that teaches it (0 if none does).` : ""}
Reply with ONLY JSON: {"title": string, "groups":[{"id","name","note"}], "chapters":{"id":"name"}, "topics":[{"id","name","group","chapter","needs":[],"problems":""}]}
${material || "\n(see the attached images)"}`;
  try {
    const sky = await sample.json(prompt, images.length ? { images } : {});
    if (!sky || !Array.isArray(sky.topics) || !sky.topics.length || !Array.isArray(sky.groups)) throw { code: "invalid_json" };
    const seen = new Set(), uniq = sky.topics.filter(t => t && t.id != null && !seen.has(String(t.id)) && seen.add(String(t.id)));   // a repeated id would make two topics share one star
    const ids = new Set(uniq.map(t => String(t.id)));
    const topics = uniq.map(t => ({ id: String(t.id), name: String(t.name || t.id), group: String(t.group), chapter: String(t.chapter ?? ""),
      needs: (Array.isArray(t.needs) ? t.needs : []).map(String).filter(n => ids.has(n) && n !== String(t.id)), problems: String(t.problems || "") }));
    const groups = sky.groups.map(g => ({ id: String(g.id), name: String(g.name), note: String(g.note || "") })), gids = new Set(groups.map(g => g.id));
    topics.forEach(t => { if (!gids.has(t.group)) { groups.push({ id: t.group, name: t.group, note: "" }); gids.add(t.group); } });
    const chapters = sky.chapters && typeof sky.chapters === "object" ? Object.fromEntries(Object.entries(sky.chapters).map(([k, v]) => [String(k), String(v)])) : {};
    const id = "c" + uid();
    store.courses[id] = { title: String(sky.title || "My course"), level, groups, chapters, topics, events: [], mode: "test" };
    window.AGB?.attach(store.courses[id], sky.topics);
    store.current = id; save(); uploads = []; go("today");
  } catch (e) { $("buildErr").textContent = errText(e); }
  finally { if ($("build")) { $("build").disabled = false; $("buildStatus").textContent = dropped ? `Only the first ${images.length} photos could be sent.` : ""; } }
}

route();
