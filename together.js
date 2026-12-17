/* Afterglow Focus, together: weekly challenges (needs growth.sql on the database).
   Shared by the main page and the Focus page. Focus time is what counts. */
(() => {
"use strict";
const MIN = 60000, DAY = 864e5;
const cfg = window.AG_CONFIG || {}, on = !!(cfg.supabaseUrl && cfg.supabaseKey);
const jget = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const pad = n => String(n).padStart(2, "0");
const ymd = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const sod = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const monday = (t = Date.now()) => { const d = new Date(sod(t)); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d.getTime(); };
const rand = (n, abc) => [...crypto.getRandomValues(new Uint8Array(n))].map(x => abc[x % abc.length]).join("");

// [name, email domain]. Anyone can type a school that isn't here.
const SCHOOLS = [["McMaster University","mcmaster.ca"],["University of Toronto","utoronto.ca"],["University of Waterloo","uwaterloo.ca"],["Western University","uwo.ca"],
  ["Queen's University","queensu.ca"],["York University","yorku.ca"],["Toronto Metropolitan University","torontomu.ca"],["University of Ottawa","uottawa.ca"],
  ["Carleton University","carleton.ca"],["University of Guelph","uoguelph.ca"],["Wilfrid Laurier University","wlu.ca"],["Brock University","brocku.ca"],
  ["Ontario Tech University","ontariotechu.net"],["Trent University","trentu.ca"],["University of Windsor","uwindsor.ca"],["Lakehead University","lakeheadu.ca"],
  ["Laurentian University","laurentian.ca"],["Nipissing University","nipissingu.ca"],["McGill University","mcgill.ca"],["Concordia University","concordia.ca"],
  ["Université de Montréal","umontreal.ca"],["University of British Columbia","ubc.ca"],["Simon Fraser University","sfu.ca"],["University of Victoria","uvic.ca"],
  ["University of Alberta","ualberta.ca"],["University of Calgary","ucalgary.ca"],["University of Saskatchewan","usask.ca"],["University of Manitoba","umanitoba.ca"],
  ["Dalhousie University","dal.ca"],["Memorial University","mun.ca"],["University of New Brunswick","unb.ca"],["Mohawk College","mohawkcollege.ca"],
  ["Sheridan College","sheridancollege.ca"],["Humber Polytechnic","humber.ca"],["Seneca Polytechnic","senecapolytechnic.ca"],["George Brown College","georgebrown.ca"]];
function schoolFromEmail() {
  const a = jget("ag.auth"), dom = a && a.email ? String(a.email).split("@")[1] || "" : "";
  const hit = dom && SCHOOLS.find(([, d]) => dom === d || dom.endsWith("." + d));
  return hit ? hit[0] : "";
}

/* the share of a session the camera check saw as studying; unchecked sessions count for nothing here */
const studyShare = s => {
  const seq = s && s.activity && Array.isArray(s.activity.seq) ? s.activity.seq : [];
  return seq.length ? seq.filter(k => k === "study").length / seq.length : 0;
};
const segsOf = s => s.segs && s.segs.length ? s.segs : [[s.end - s.focusMs, s.end]];
function tally(list) {
  const days = new Map(), vdays = new Map(); let total = 0, vtotal = 0;
  for (const s of list || []) {
    if (!s || !(s.focusMs > 0)) continue;
    const f = studyShare(s); total += s.focusMs; vtotal += s.focusMs * f;
    for (let [a, b] of segsOf(s)) while (a < b) {
      const next = new Date(sod(a)); next.setDate(next.getDate() + 1);
      const e = Math.min(b, next.getTime()), k = ymd(a);
      days.set(k, (days.get(k) || 0) + e - a); if (f) vdays.set(k, (vdays.get(k) || 0) + (e - a) * f); a = e;
    }
  }
  const mon = monday(); let week = 0, vweek = 0;
  for (let i = 0; i < 7; i++) { const k = ymd(new Date(mon).setDate(new Date(mon).getDate() + i)); week += days.get(k) || 0; vweek += vdays.get(k) || 0; }
  return { days, vdays, week, vweek, total, vtotal };
}
// a day counts with a minute of focus or one quiz result, same as the Today page
function streak(days) {
  let quiz = new Set();
  try { const st = jget("afterglow.v2"); quiz = new Set(Object.entries(st.courses || {}).filter(([id]) => id !== "example").flatMap(([, c]) => (c.events || []).map(e => ymd(e.when)))); } catch (e) {}
  const has = t => (days.get(ymd(t)) || 0) >= MIN || quiz.has(ymd(t));
  let d = new Date(sod(Date.now())), n = 0; if (!has(d)) d.setDate(d.getDate() - 1);
  while (has(d)) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

async function rpc(name, body) {
  const r = await fetch(`${cfg.supabaseUrl.replace(/\/+$/, "")}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: cfg.supabaseKey, Authorization: "Bearer " + cfg.supabaseKey, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
  if (!r.ok) throw Object.assign(new Error((j && j.message) || "Error " + r.status), { status: r.status });
  return j;
}
const me = () => { const m = jget("ag.friend"); return m && m.code && m.secret ? m : null; };
function join(name) {
  name = String(name || "").trim().slice(0, 24); if (!name) return null;
  const m = { name, code: rand(10, "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"), secret: rand(32, "abcdefghijklmnopqrstuvwxyz0123456789"), friends: [] };
  jset("ag.friend", m); return m;
}
let sent = "", ready = false;   // ready: the database has growth.sql
async function publish(list, extra = {}) {
  const m = me(); if (!on || !m) return false;
  const t = tally(list), st = extra.streak ?? streak(t.days);
  const base = { p_code: m.code, p_secret: m.secret, p_name: m.name, p_week: ymd(monday()), p_week_ms: Math.round(extra.week ?? t.week), p_streak: st };
  const full = { ...base, p_school: "", p_vweek_ms: Math.round(Math.min(t.week, 604800000)), p_vtotal_ms: Math.round(Math.min(t.total, 72e9)) };   // challenges count plain focus time
  const sig = JSON.stringify(full); if (sig === sent) return ready;
  try { await rpc("ag_publish", full); ready = true; }
  catch (e) { ready = false; try { await rpc("ag_publish", base); } catch (x) { return false; } }   // database without growth.sql yet
  sent = sig; return ready;
}
const week = () => ymd(monday());
const T = window.AGT = {
  on, me, join, publish, tally, studyShare, streak, SCHOOLS, schoolFromEmail, week, monday, ymd,
  get ready() { return ready; },
  setMe(p) { const m = me(); if (!m) return; Object.assign(m, p); jset("ag.friend", m); sent = ""; },
  schools: order => rpc("ag_schools", { p_week: week(), p_order: order === "all" ? "all" : "week" }),
  groups: () => { const m = me(); return rpc("ag_groups_mine", { p_code: m.code, p_secret: m.secret, p_week: week() }); },
  create: (name, forfeit) => { const m = me(), g = rand(8, "ABCDEFGHJKLMNPQRSTUVWXYZ23456789");
    return rpc("ag_group_create", { p_code: m.code, p_secret: m.secret, p_group: g, p_name: name, p_forfeit: forfeit }).then(() => g); },
  joinGroup: code => { const m = me(); return rpc("ag_group_join", { p_code: m.code, p_secret: m.secret, p_group: code }); },
  leave: code => { const m = me(); return rpc("ag_group_leave", { p_code: m.code, p_secret: m.secret, p_group: code }); }
};
})();
