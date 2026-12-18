/* First-run tips: one small note at a time, next to the thing to do next. Each is shown until
   it's dismissed or its target is used, then never again (localStorage "ag.hints"). Shared by the
   main page and the Focus page; Settings can bring them back. */
(() => {
"use strict";
const KEY = "ag.hints";
const seen = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
let el = null, id = null, target = null, prefer = "";
const css = `.ag-hint{position:fixed;z-index:60;max-width:300px;display:flex;align-items:flex-start;gap:12px;padding:12px 8px 12px 16px;background:#1f1d1b;border:1px solid rgba(242,238,232,.14);border-radius:12px;color:#f2eee8;font:15px/1.45 'Schibsted Grotesk',system-ui,sans-serif;animation:ag-hint-in .22s cubic-bezier(.23,1,.32,1)}
.ag-hint p{margin:0;flex:1}
.ag-hint button{flex:none;min-height:36px;margin:-8px 0;padding:0 8px;border:0;border-radius:8px;background:none;color:#f0b45a;font:500 15px/1 'Schibsted Grotesk',system-ui,sans-serif;cursor:pointer}
.ag-hint button:focus-visible{outline:2px solid #f0b45a;outline-offset:2px}
.ag-hint::before{content:"";position:absolute;left:var(--x,50%);width:10px;height:10px;margin-left:-5px;background:#1f1d1b;border:1px solid rgba(242,238,232,.14);transform:rotate(45deg)}
.ag-hint[data-side=dock]::before{display:none}
.ag-hint[data-side=below]::before{top:-6px;border-right:0;border-bottom:0}
.ag-hint[data-side=above]::before{bottom:-6px;border-left:0;border-top:0}
@keyframes ag-hint-in{from{opacity:0;transform:translateY(4px)}}
@media (prefers-reduced-motion:reduce){.ag-hint{animation:none}}`;
function place() {
  if (!el) return;
  if (!target || !target.isConnected || !target.getClientRects().length) { hide(); return; }
  // Phones: dock the tip at the bottom and make room to scroll past it, so it never traps content.
  if (innerWidth < 600) {
    const nav = [...document.querySelectorAll("nav")].find(n => getComputedStyle(n).position === "fixed" && n.getBoundingClientRect().bottom >= innerHeight - 2);
    el.dataset.side = "dock";
    el.style.left = el.style.right = "12px"; el.style.maxWidth = "none";
    el.style.top = "auto"; el.style.bottom = (nav ? nav.offsetHeight + 8 : 12) + "px";
    document.body.style.paddingBottom = el.offsetHeight + 24 + "px";
    document.documentElement.style.setProperty("--dock", el.offsetHeight + 8 + "px");   // sticky buttons sit above the tip
    return;
  }
  if (el.dataset.side === "dock") { document.body.style.paddingBottom = ""; document.documentElement.style.removeProperty("--dock"); el.style.right = el.style.maxWidth = el.style.bottom = ""; }   // the window grew past phone width
  const r = target.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  const fitsBelow = r.bottom + h + 14 < innerHeight, fitsAbove = r.top - h - 14 >= 0;
  const below = prefer === "above" ? !fitsAbove : fitsBelow || !fitsAbove;
  const left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2));
  el.dataset.side = below ? "below" : "above";
  el.style.top = (below ? r.bottom + 10 : r.top - h - 10) + "px";
  el.style.left = left + "px";
  el.style.setProperty("--x", Math.max(16, Math.min(w - 16, r.left + r.width / 2 - left)) + "px");
}
function hide() { if (el?.dataset.side === "dock") { document.body.style.paddingBottom = ""; document.documentElement.style.removeProperty("--dock"); } el?.remove(); el = null; id = null; target = null; prefer = ""; }
function done(which) { const s = seen(); s[which || id] = 1; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} if (!which || which === id) hide(); }
function show(which, t, text, side) {
  if (seen()[which]) return false;
  if (!t || !t.getClientRects().length) return false;
  if (id === which && el) { target = t; place(); return true; }
  hide();
  if (!document.getElementById("ag-hint-css")) { const s = document.createElement("style"); s.id = "ag-hint-css"; s.textContent = css; document.head.appendChild(s); }
  el = document.createElement("div"); el.className = "ag-hint"; el.setAttribute("role", "status");
  el.innerHTML = `<p></p><button type="button">Got it</button>`;
  el.querySelector("p").textContent = text;
  el.querySelector("button").onclick = () => done(which);
  document.body.appendChild(el); id = which; target = t; prefer = side || "";
  t.addEventListener("click", () => done(which), { once: true });   // doing the thing counts as seeing the tip
  place(); return true;
}
addEventListener("resize", place); addEventListener("scroll", place, true);
setInterval(() => { if (el) place(); }, 400);   // the page re-renders under it: follow the target or go
window.AGHint = { show, hide, done, seen: w => !!seen()[w], replay() { try { localStorage.removeItem(KEY); } catch (e) {} hide(); } };
})();
