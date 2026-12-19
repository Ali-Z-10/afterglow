import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";
const LVC = ["#6f7f99", "#c4604a", "#d98a3d", "#eccb6a", "#f8e6b0", "#fffaf0"];   // three.js cannot read CSS variables
const HOME = { p: new THREE.Vector3(0, 3.0, 4.9), l: new THREE.Vector3(0, -.55, 0) }, TOP = { p: new THREE.Vector3(0, 4, .35), l: new THREE.Vector3(0, 0, 0) }, hp = new THREE.Vector3(), tpp = new THREE.Vector3();
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
// soft haze for the Milky Way glow: big faint points with no bright core
const VERT_H = `attribute vec3 aColor; attribute float aSize, aAlpha; uniform float uPx, uScale, uIntro, uDive; varying vec3 vC; varying float vA;
  void main(){ vec3 p = position * (0.55 + 0.45 * uIntro); vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vC = aColor; vA = aAlpha * uIntro * (1.0 - 0.85 * uDive); gl_PointSize = aSize * uPx * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`;
const FRAG_H = `varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = exp(-d * d * 16.0) * vA; if (a < 0.002) discard; gl_FragColor = vec4(vC, a); }`;
const ease = x => x * x * (3 - 2 * x), rectOf = el => { const r = el.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; };
let S = null;   // one scene for the whole visit. Its canvas lives outside the page content, so changing tabs only moves the camera and the canvas

const VERT = `attribute vec3 aColor; attribute float aSize, aPhase, aTopic, aDue, aAlpha, aHalo, aShape, aRing; varying float vS, vR; uniform float uTime, uPx, uIntro, uHover, uScale, uBoost, uCamD, uSel, uDive; varying vec3 vC; varying float vA, vH;
  void main(){ vec3 p = position * (0.55 + 0.45 * uIntro);
    vec4 mv = modelViewMatrix * vec4(p, 1.0); float depth = clamp((-mv.z - uCamD + 2.4) / 5.0, 0.0, 1.0);
    float isT = aTopic > -0.5 ? 1.0 : 0.0;
    float tw = isT > 0.5 ? (aDue > 0.5 ? 0.6 + 0.4 * sin(uTime * 1.6 + aPhase * 12.0) : 0.92 + 0.08 * sin(uTime * 0.9 + aPhase * 9.0)) : 0.65 + 0.35 * sin(uTime * (0.7 + aPhase * 1.8) + aPhase * 30.0);
    float hov = abs(aTopic - uHover) < 0.5 && isT > 0.5 ? 1.0 : 0.0;
    vC = aColor * (1.0 + hov * 0.5); vH = aHalo + hov * 0.4; float sel = (isT > 0.5 && abs(aTopic - uSel) < 0.5) ? 1.0 : 0.0; vA = aAlpha * tw * mix(1.0, 0.45, depth) * uIntro * (1.0 - 0.92 * uDive * (1.0 - sel));
    vS = aShape; vR = aRing; gl_PointSize = aSize * (aShape > 0.5 || aRing > 0.0 ? 1.9 : 1.0) * (isT > 0.5 ? uBoost : 1.0) * (1.0 + hov * 0.45 + sel * uDive * 0.7) * uPx * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`;
const FRAG = `varying vec3 vC; varying float vA, vH, vS, vR; void main(){ vec2 q = gl_PointCoord - 0.5; float d = length(q);
  float g = (vS > 0.5 || vR > 0.0) ? 1.9 : 1.0, dg = d * g;
  float core = smoothstep(0.13, 0.0, dg), halo = pow(smoothstep(0.5, 0.0, dg), 2.4) * vH;
  if (vS > 0.5) { vec2 p = abs(q) * g; core = smoothstep(0.70, 0.58, sqrt(p.x) + sqrt(p.y)); halo *= 0.6; }
  if (vH == 0.0) { core = smoothstep(0.17, 0.12, dg); halo = 0.0; }
  float ring = vR > 0.0 ? (1.0 - smoothstep(0.008, 0.03, abs(d - 0.36))) * (0.25 + 0.35 * vR) : 0.0;
  float a = (core + halo) * vA, t = ring * vA; if (a + t < 0.01) discard;
  vec3 col = vH == 0.0 ? vC : mix(vC, vec3(1.0, 0.97, 0.9), core * 0.25) * 1.12;
  gl_FragColor = vec4(mix(col, vec3(0.81, 0.78, 0.74), t / (a + t)), min(1.0, (a + t) * 1.3)); }`;

function init() {
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: "high-performance" }); } catch (e) { return null; }
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const K = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--k")) || 1;
  renderer.setPixelRatio(dpr); renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(45, 1, 0.1, 60), field = new THREE.Group(); scene.add(field);
  const U = { uTime: { value: 0 }, uPx: { value: dpr * K }, uIntro: { value: reduce ? 1 : 0 }, uHover: { value: -1 }, uScale: { value: 300 }, uBoost: { value: 1 }, uCamD: { value: 5.8 }, uSel: { value: -1 }, uDive: { value: 0 } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: VERT, fragmentShader: FRAG });
  const hmat = new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: VERT_H, fragmentShader: FRAG_H });
  const host = document.createElement("div"); host.id = "orb-host"; host.setAttribute("aria-hidden", "true");
  Object.assign(host.style, { position: "absolute", left: "0", top: "0", width: "0", height: "0", pointerEvents: "none", zIndex: "0", opacity: "0" });
  const fade = "linear-gradient(to right, transparent, #000 9%, #000 91%, transparent), linear-gradient(to bottom, transparent, #000 8%, #000 86%, transparent)";
  const cv = renderer.domElement; cv.style.cssText = "display:block;width:100%;height:100%"; host.appendChild(cv); document.body.appendChild(host);
  const s = { renderer, scene, cam, field, U, mat, hmat, haze: null, dpr, host, fade, el: null, cfg: null, sig: "", pts: null, hl: null, tpos: [], edges: [], gc: [], names: {}, notes: {}, labels: [],
    cur: null, from: null, m: 1, op: 0, lw: 0, lh: 0, wide: true, v: 0, target: 0, rot: 0, dragR: 0, hover: -1, drag: false, moved: 0, lx: 0, t0: performance.now(), last: performance.now() };
  s.raf = requestAnimationFrame(t => frame(s, t));
  return s;
}

function build(s, cfg) {
  const T = cfg.topics.length, small = innerWidth < 720, rnd = (() => { let x = 11; return () => (x = (x * 16807) % 2147483647) / 2147483647; })();
  if (s.pts) { s.field.remove(s.pts); s.pts.geometry.dispose(); }
  const groups = [...new Set(cfg.topics.map(t => t.group))];
  // one trail from left to right in teaching order, a gap between groups: the order reads like a sentence
  let u = 0, prev = null; const us = cfg.topics.map(t => { if (prev !== null && t.group !== prev) u += 1.5; prev = t.group; return u++; }), umax = Math.max(1, u - 1);
  const tpos = cfg.topics.map((t, i) => { const x = -4.1 + 8.2 * us[i] / umax; return new THREE.Vector3(x, (t.level ? (t.level - 2.5) * .12 : -.3) + (rnd() - .5) * .1, Math.sin(x * .65 + .5) * .8 + (rnd() - .5) * .45); });
  s.gc = groups.map(g => { const c = new THREE.Vector3(); let n = 0; cfg.topics.forEach((t, i) => { if (t.group === g) { c.add(tpos[i]); n++; } }); c.divideScalar(n || 1); c.y = 0; return { id: g, c, r: 0 }; });
  s.tpos = tpos;
  // background: a Milky Way band under the trail (warm bulge, dark dust lane, star clouds), thin field stars all around
  const gauss = () => { let a = 0; for (let k = 0; k < 4; k++) a += rnd(); return (a - 2) / .577; };
  const BC = 0, curve = x => Math.sin(x * .65 + .5) * .8;
  const bandAt = (sa, q, yo) => [sa, -.42 + yo, curve(sa) + q];
  const widthAt = sa => .55 + .75 * Math.exp(-Math.pow((sa - BC) / 3.2, 2));
  const lane = sa => .14 * Math.sin(sa * .62 + .4) + .03 * sa;
  const clumps = Array.from({ length: 16 }, () => { const sa = (rnd() * 2 - 1) * 5.5; return [sa, gauss() * widthAt(sa) * .45]; });
  const D = small ? 4200 : 10500, F = small ? 500 : 1300, NB = D + F, tot = NB + T;
  const pos = new Float32Array(tot * 3), col = new Float32Array(tot * 3), siz = new Float32Array(tot), ph = new Float32Array(tot), tp = new Float32Array(tot), du = new Float32Array(tot), al = new Float32Array(tot), ha = new Float32Array(tot), sh = new Float32Array(tot), rg = new Float32Array(tot), c = new THREE.Color();
  const warmC = [1.0, .84, .62], coolC = [.56, .66, .86], ivory = [.93, .9, .86];
  for (let i = 0; i < D; i++) {
    let sa, q, w;
    if (rnd() < .24) { const cl = clumps[Math.floor(rnd() * clumps.length)]; sa = cl[0] + gauss() * .45; w = widthAt(sa); q = cl[1] + gauss() * .22 * w; }
    else { sa = (rnd() < .5 ? -1 : 1) * Math.pow(rnd(), 1.05) * 7.5; w = widthAt(sa); q = gauss() * .55 * w; }
    const ln = lane(sa), lw = .13 * w; if (Math.abs(q - ln) < lw && rnd() < .88) q = ln + Math.sign(q - ln || 1) * (lw + rnd() * .08);
    const [x, y, z] = bandAt(sa, q, gauss() * .1 * w);
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    const b = Math.exp(-Math.pow((sa - BC) / 2.2, 2)) * Math.exp(-Math.pow(q / (w * .7), 2)), k = (.44 + rnd() * .55) * (.75 + b * .6);
    const base = rnd() < .1 ? ivory : null;
    for (let ch = 0; ch < 3; ch++) col[i * 3 + ch] = (base ? base[ch] : coolC[ch] + (warmC[ch] - coolC[ch]) * Math.min(1, b * 1.3 + rnd() * .15)) * k;
    siz[i] = .28 + Math.pow(rnd(), 4) * 1.05; al[i] = .4 + rnd() * .45; ph[i] = rnd(); tp[i] = -1;
  }
  for (let i = D; i < NB; i++) {
    const r = 5.5 + rnd() * 4, a = rnd() * 6.283, v = rnd() * 2 - 1, h = Math.sqrt(1 - v * v);
    pos[i * 3] = Math.cos(a) * h * r * 1.2; pos[i * 3 + 1] = v * r * .7; pos[i * 3 + 2] = Math.sin(a) * h * r;
    const warm = rnd() < .15, k = .4 + rnd() * .5;
    col[i * 3] = (warm ? .95 : .66) * k; col[i * 3 + 1] = (warm ? .78 : .72) * k; col[i * 3 + 2] = (warm ? .56 : .84) * k;
    siz[i] = .35 + Math.pow(rnd(), 3) * 1.1; al[i] = .5 + rnd() * .4; ph[i] = rnd(); tp[i] = -1;
  }
  // haze: the soft milk of the band, warm in the middle, cool at the ends
  if (s.haze) { s.field.remove(s.haze); s.haze.geometry.dispose(); }
  const HN = small ? 300 : 700, hp3 = new Float32Array(HN * 3), hc = new Float32Array(HN * 3), hs = new Float32Array(HN), hal = new Float32Array(HN);
  for (let i = 0; i < HN; i++) {
    const sa = (rnd() * 2 - 1) * 7, w = widthAt(sa), q = gauss() * .4 * w, [x, y, z] = bandAt(sa, q, -.12);
    hp3[i * 3] = x; hp3[i * 3 + 1] = y; hp3[i * 3 + 2] = z;
    const b = Math.exp(-Math.pow((sa - BC) / 2.6, 2));
    const hw = [.96, .84, .7]; for (let ch = 0; ch < 3; ch++) hc[i * 3 + ch] = coolC[ch] + (hw[ch] - coolC[ch]) * b;
    hs[i] = (7 + rnd() * 11) * (.7 + w * .45); hal[i] = (.03 + rnd() * .02) * (.6 + b * .6);
  }
  const hg = new THREE.BufferGeometry(); hg.setAttribute("position", new THREE.BufferAttribute(hp3, 3)); hg.setAttribute("aColor", new THREE.BufferAttribute(hc, 3)); hg.setAttribute("aSize", new THREE.BufferAttribute(hs, 1)); hg.setAttribute("aAlpha", new THREE.BufferAttribute(hal, 1));
  s.haze = new THREE.Points(hg, s.hmat); s.haze.renderOrder = -1; s.field.add(s.haze);
  cfg.topics.forEach((t, k) => { const i = NB + k, L = t.level;
    pos[i * 3] = tpos[k].x; pos[i * 3 + 1] = tpos[k].y; pos[i * 3 + 2] = tpos[k].z;
    c.set(LVC[L]); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    siz[i] = L ? 1.8 + L * .85 + (L >= 4 ? 1.4 : 0) : 2.6; al[i] = 1; ph[i] = rnd(); tp[i] = k; du[i] = t.overdue ? 1 : 0; ha[i] = L ? .5 + L * .12 : 0; sh[i] = L >= 4 ? 1 : 0; rg[i] = t.study || 0;
  });
  const geo = new THREE.BufferGeometry(), A = (n, a, k) => geo.setAttribute(n, new THREE.BufferAttribute(a, k));
  A("position", pos, 3); A("aColor", col, 3); A("aSize", siz, 1); A("aPhase", ph, 1); A("aTopic", tp, 1); A("aDue", du, 1); A("aAlpha", al, 1); A("aHalo", ha, 1); A("aShape", sh, 1); A("aRing", rg, 1);
  s.pts = new THREE.Points(geo, s.mat); s.field.add(s.pts);
  const idx = new Map(cfg.topics.map((t, i) => [t.id, i])); s.edges = [];
  cfg.topics.forEach((t, i) => (t.needs || []).forEach(n => { const j = idx.get(n); if (j != null) s.edges.push([j, i]); }));
}

// the only lines ever drawn: the ones joining the star under the pointer to what it builds on
function lightEdges(s, h) {
  if (s.hl) { s.field.remove(s.hl); s.hl.geometry.dispose(); s.hl.material.dispose(); s.hl = null; }
  if (h < 0) return; const e = s.edges.filter(([p, q]) => p === h || q === h); if (!e.length) return;
  const a = new Float32Array(e.length * 6); e.forEach(([p, q], k) => a.set([s.tpos[p].x, s.tpos[p].y, s.tpos[p].z, s.tpos[q].x, s.tpos[q].y, s.tpos[q].z], k * 6));
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(a, 3));
  s.hl = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xf0c88c, transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false })); s.field.add(s.hl);
}

function applyRect(s) {
  const c = s.cur, h = s.host.style; h.left = c.x + "px"; h.top = c.y + "px"; h.width = c.w + "px"; h.height = c.h + "px";
  if (Math.abs(c.w - s.lw) > .5 || Math.abs(c.h - s.lh) > .5) { s.lw = c.w; s.lh = c.h; const w = Math.max(1, c.w), hh = Math.max(1, c.h);
    s.renderer.setSize(w, hh, false); s.cam.aspect = w / hh; s.cam.fov = s.wide ? 45 : 62; s.cam.updateProjectionMatrix(); s.U.uScale.value = 0.05 * hh / (2 * Math.tan(s.cam.fov * Math.PI / 360)); }
}
const pv = new THREE.Vector3(), pw = new THREE.Vector3(), pq = new THREE.Vector3();
function pick(s, e) {
  if (s.m < 1) return -1;
  const r = s.host.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top; let best = -1, bd = 1e9; s.field.updateMatrixWorld(true);
  s.cfg.topics.forEach((t, k) => { pv.copy(s.tpos[k]); s.field.localToWorld(pv); pv.project(s.cam);
    const sx = (pv.x + 1) / 2 * r.width, sy = (1 - pv.y) / 2 * r.height, d = Math.hypot(mx - sx, my - sy); if (d < 26 && d - pv.z * 4 < bd) { bd = d - pv.z * 4; best = k; } });
  return best;
}
function dive(s, h) {
  if (s.dive) return; const id = s.cfg.topics[h].id;
  if (reduce) { s.cfg.onPick(id); return; }
  setHover(s, -1); s.cfg.onHover(-1); s.U.uSel.value = h; s.lastId = id; s.dive = { i: h, t: 0, id, fired: false, rev: false }; document.getElementById("main")?.classList.add("diving");
}
function setHover(s, h) { if (h !== s.hover) { s.hover = h; s.U.uHover.value = h; lightEdges(s, h); } }

function bind(s, el) {
  const down = e => { if (s.dive) return; s.drag = true; s.moved = 0; s.lx = e.clientX; el.setPointerCapture?.(e.pointerId); };
  const move = e => { if (s.drag) { const dx = e.clientX - s.lx; s.moved += Math.abs(dx); s.lx = e.clientX; s.dragR += dx * .006; }
    else if (e.pointerType === "mouse") { const h = pick(s, e); setHover(s, h); el.style.cursor = h >= 0 ? "pointer" : "grab"; s.cfg.onHover(h, e.clientX, e.clientY); } };
  const up = e => { if (!s.drag) return; s.drag = false; if (s.moved < 6) { const h = pick(s, e); if (h >= 0) dive(s, h); } };
  const leave = () => { setHover(s, -1); s.cfg.onHover(-1); };
  el.addEventListener("pointerdown", down); el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointerleave", leave);
  s.unbind = () => { el.removeEventListener("pointerdown", down); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointerleave", leave); };
}

// group names, drawn over the canvas and only visible from above
function overlays(s, cfg) {
  s.labels.forEach(o => o.d.remove()); s.labels = [];
  s.tag?.remove(); s.tag = null; s.nextK = cfg.topics.findIndex(t => t.id === cfg.next);
  if (s.nextK >= 0) { s.tag = document.createElement("div"); s.tag.className = "sky-next"; s.tag.textContent = "next"; s.host.appendChild(s.tag); }
  if (cfg.groupNames) { s.names = cfg.groupNames; s.notes = cfg.groupNotes || {}; }
  s.gc.forEach(g => { const d = document.createElement("div"); d.className = "sky-lbl"; d.innerHTML = `${esc(s.names[g.id] || "")}<small>${esc(s.notes?.[g.id] || "")}</small>`; d.style.opacity = 0; s.host.appendChild(d); s.labels.push({ d, g }); });
}

function mount(cfg) {
  const el = cfg.el; if (!el || !cfg.topics.length) return;
  if (!S) { S = init(); if (!S) return; document.documentElement.classList.add("gl-on");
    const c = S.host.querySelector("canvas"), f = S.fade; c.style.maskImage = c.style.webkitMaskImage = f; c.style.maskComposite = "intersect"; c.style.webkitMaskComposite = "source-in"; }
  const s = S, sig = cfg.topics.map(t => t.id + ":" + t.level + ":" + (t.overdue ? 1 : 0) + ":" + (t.study || 0).toFixed(1)).join("|") + "|" + cfg.next;
  s.cfg = cfg; if (s.sig !== sig) { build(s, cfg); s.sig = sig; setHover(s, -1); }
  s.target = cfg.mode === "sky" ? 1 : 0; if (reduce) s.v = s.target;
  if (s.el !== el) {
    if (s.dive) { s.dive = null; s.U.uDive.value = 0; s.U.uSel.value = -1; }
    s.unbind?.(); s.el = el; bind(s, el); const r = rectOf(el); s.wide = r.w / r.h > 1.25;
    if (s.cur && s.op > .25 && !reduce) { s.from = { ...s.cur }; s.m = 0; } else { s.cur = { ...r }; s.from = { ...r }; s.m = 1; }
    applyRect(s);
    const bi = s.lastId ? cfg.topics.findIndex(t => t.id === s.lastId) : -1; s.lastId = null;
    if (bi >= 0 && !reduce) { s.dive = { i: bi, t: 1, id: cfg.topics[bi].id, fired: true, rev: true }; s.U.uSel.value = bi; s.U.uDive.value = 1; s.op = Math.max(s.op, .6); s.v = s.target; s.m = 1; s.from = { ...s.cur }; }
  }
  overlays(s, cfg);
}

function frame(s, t) {
  s.raf = requestAnimationFrame(t2 => frame(s, t2));
  const live = s.el && s.el.isConnected && !document.hidden, dt = Math.min(.05, (t - s.last) / 1000); s.last = t;
  s.op += ((live ? 1 : 0) - s.op) * Math.min(1, dt * 7); s.host.style.opacity = s.op < .01 ? 0 : s.op.toFixed(3);
  if (!live && s.op < .01) { if (s.dive) { s.dive = null; s.U.uDive.value = 0; s.U.uSel.value = -1; } return; }
  const U = s.U;
  if (!reduce) { U.uTime.value = (t - s.t0) / 1000; const k = Math.min(1, (t - s.t0) / 1800); U.uIntro.value = 1 - Math.pow(1 - k, 3);
    if (!s.drag) s.dragR *= 1 - Math.min(1, dt * .7); s.v += Math.sign(s.target - s.v) * Math.min(Math.abs(s.target - s.v), dt / 1.3); s.m = Math.min(1, s.m + dt / 1.3); }
  if (s.el && s.el.isConnected) { const to = rectOf(s.el), e2 = ease(s.m), f = s.from; s.cur = { x: f.x + (to.x - f.x) * e2, y: f.y + (to.y - f.y) * e2, w: f.w + (to.w - f.w) * e2, h: f.h + (to.h - f.h) * e2 }; applyRect(s); }
  const e = ease(s.v), W = s.cur.w, H = s.cur.h;
  s.field.rotation.y = (reduce ? 0 : .08 * Math.sin(U.uTime.value * .17)) + s.dragR; s.field.updateMatrixWorld(true);
  const tf = Math.tan(s.cam.fov * Math.PI / 360); hp.copy(HOME.p).multiplyScalar(Math.max(1, 4.9 / (tf * s.cam.aspect * 5.6))); tpp.set(0, Math.max(4.1, 6.2 / (tf * s.cam.aspect)), .35);
  s.cam.position.lerpVectors(hp, tpp, e); pw.lerpVectors(HOME.l, TOP.l, e);
  const dv = s.dive;
  if (dv) { dv.t = dv.rev ? Math.max(0, dv.t - dt / .95) : Math.min(1, dv.t + dt / 1.05); const k = dv.t * dv.t * (3 - 2 * dv.t); pv.copy(s.tpos[dv.i]); s.field.localToWorld(pv);
    pq.copy(s.cam.position).sub(pv).normalize().multiplyScalar(1.2).add(pv); s.cam.position.lerp(pq, k); pw.lerp(pv, Math.min(1, k * 1.15)); U.uDive.value = k;
    if (!dv.rev && dv.t >= 1 && !dv.fired) { dv.fired = true; s.cfg.onPick(dv.id); }
    if (dv.rev && dv.t <= 0) { s.dive = null; U.uDive.value = 0; U.uSel.value = -1; } }
  s.cam.lookAt(pw); s.cam.updateMatrixWorld(true);
  U.uBoost.value = 1.45 - .05 * e; U.uCamD.value = s.cam.position.distanceTo(pw);
  s.renderer.render(s.scene, s.cam);
  if (s.tag && s.tpos[s.nextK]) { pv.copy(s.tpos[s.nextK]); s.field.localToWorld(pv); pv.project(s.cam); s.tag.style.left = (pv.x + 1) / 2 * W + "px"; s.tag.style.top = (1 - pv.y) / 2 * H - 12 + "px"; s.tag.style.opacity = 1 - Math.min(1, U.uDive.value * 2.5); }
  const placed = [];
  s.labels.forEach(({ d, g }) => { pv.copy(g.c); s.field.localToWorld(pv); pv.project(s.cam);
    const cx = (pv.x + 1) / 2 * W, cy = (1 - pv.y) / 2 * H;
    d.style.left = cx + "px"; d.style.top = Math.min(H - 52, cy + 62) + "px"; d.style.opacity = Math.max(0, (e - .6) / .4) * (1 - Math.min(1, U.uDive.value * 2.5));
    // names that would run into an earlier one drop below it
    const w = d.offsetWidth, h = d.offsetHeight; let y = parseFloat(d.style.top);
    for (const p of placed) if (Math.abs(cx - p.x) < (w + p.w) / 2 + 8 && Math.abs(y - p.y) < Math.max(h, p.h)) y = p.y + p.h + 8;
    d.style.top = y + "px"; placed.push({ x: cx, y, w, h }); });
  const over = Math.max(0, ...placed.map(p => p.y + p.h - (H - 6)));
  if (over) s.labels.forEach(({ d }, i) => { d.style.top = placed[i].y - over + "px"; });
}
window.AGL_ORB = { mount, dive: h => S && dive(S, h), returning: () => !!(S && S.lastId) };
addEventListener("scroll", () => { const t = document.getElementById("orb-tip"); if (t) t.hidden = true; }, { passive: true });
if (window.__orbCfg) mount(window.__orbCfg);
