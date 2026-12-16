/* Music: the listener signs in with their own Google account once and plays their YouTube playlists
   from a panel that hides away, or plays public Spotify study playlists with no sign-in ("Study sounds").
   Signing in with Spotify is built but switched off (SPOTIFY below). Lives outside the page content, so it keeps playing on every
   screen, Focus included. Only tokens are kept in this browser, never a password. */
(() => {
"use strict";
const cfg = window.AG_CONFIG || {};
const LOCAL = ["127.0.0.1", "localhost"].includes(location.hostname);
const SPOTIFY = false;
const YT_ON = LOCAL || !!cfg.googleClientId || (SPOTIFY && !!cfg.spotifyClientId);   // without it, only Study sounds

const KEY = "ag.music", MONTH = 30 * 864e5;
let st = {};
try { st = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
const fresh = () => SPOTIFY ? {} : { service: "youtube" };   // with one service there's nothing to choose
if (!st.service || (!SPOTIFY && !st.service.includes("youtube"))) st = fresh();
const TAB = "ag.music.tab";
let tab = !YT_ON || localStorage.getItem(TAB) === "study" ? "study" : "yt", study = null;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
// YouTube's rules: don't keep what was read from an account for more than 30 days
if (st.lib && st.service === "youtube" && Date.now() - st.lib.at > MONTH) { delete st.lib; save(); }

const SERVICES = {
  spotify: { name: "Spotify", id: () => cfg.spotifyClientId },
  youtube: { name: "YouTube", id: () => cfg.googleClientId }
};
const isSp = () => st.service === "spotify";
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>';
const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>';
const SKIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l10 7-10 7zM16 5h3v14h-3z"/></svg>';

/* ---------- the page pieces ---------- */
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const button = (cls, text, on) => { const b = el("button", cls, text); b.type = "button"; if (on) b.onclick = on; return b; };
document.body.insertAdjacentHTML("beforeend", `
<aside class="agm" id="agm" aria-label="Audio">
  <div class="agm-top"><h2 id="agm-title">Audio</h2><button type="button" class="btn" id="agm-close">Close</button></div>
  <div class="agm-tabs" role="group" aria-label="Audio source"><button type="button" class="btn" id="agm-tab-yt">YouTube Music</button><button type="button" class="btn" id="agm-tab-study">Study sounds</button></div>
  <div class="agm-body" id="agm-body"></div>
  <div class="agm-sp" id="agm-sp" hidden><div id="agm-embed"></div>
    <div class="agm-skips"><button type="button" class="btn" id="agm-prev">Previous</button><button type="button" class="btn" id="agm-next">Next</button></div></div>
</aside>
<div id="agm-box" class="off" role="region" aria-label="Now playing">
  <div id="agm-video"><div id="agm-yt"></div></div>
  <div class="agm-bar">
    <button type="button" class="agm-who" id="agm-who" aria-label="Open audio"><img id="agm-art" alt=""><span class="agm-two"><b id="agm-song"></b><span id="agm-artist"></span></span></button>
    <a id="agm-link" target="_blank" rel="noopener"></a>
    <button type="button" class="agm-ic" id="agm-pause" aria-label="Pause"></button>
    <button type="button" class="agm-ic" id="agm-skip" aria-label="Skip">${SKIP}</button>
  </div>
</div>
<button type="button" class="btn" id="agm-fab">Audio</button>`);
const $id = id => document.getElementById("agm-" + id);
const panel = document.getElementById("agm"), box = document.getElementById("agm-box");
const opener = button("btn agm-open", "Audio", () => show(!document.body.classList.contains("agm-on")));
opener.setAttribute("aria-expanded", "false");
document.getElementById("switch").before(opener);

function setTab(t) {
  tab = t; try { localStorage.setItem(TAB, t); } catch (e) {}
  openList = null; q = ""; note = ""; $id("body").replaceChildren(); markTab(); prepare(); draw();
}
function markTab() { for (const t of ["yt", "study"]) $id("tab-" + t).setAttribute("aria-pressed", tab === t); }
$id("tab-yt").onclick = () => setTab("yt"); $id("tab-study").onclick = () => setTab("study");
$id("tab-yt").parentNode.hidden = !YT_ON; markTab();
function show(on) {
  document.body.classList.toggle("agm-on", on); opener.setAttribute("aria-expanded", on);
  if (on) { prepare(); draw(); }
}
$id("close").onclick = () => show(false);   // hides the panel only; the music keeps going
$id("who").onclick = $id("fab").onclick = () => show(true);
addEventListener("keydown", e => { if (e.key === "Escape") show(false); });
const onRoute = () => document.body.classList.toggle("agm-focus", location.hash === "#focus");
addEventListener("hashchange", onRoute); onRoute();

/* ---------- scripts from the two services ---------- */
const scripts = {};
const load = src => scripts[src] || (scripts[src] = new Promise((ok, bad) => {
  const s = el("script"); s.src = src; s.onload = ok; s.onerror = () => { delete scripts[src]; s.remove(); bad(new Error("load")); }; document.head.append(s);
}));
let spApi = null, ytReady = false;
function prepare() {
  if (tab === "study" || isSp() || st.service === "sample-spotify") {
    window.onSpotifyIframeApiReady = a => { spApi = a; };
    load("https://open.spotify.com/embed/iframe-api/v1").catch(() => {});
    if (tab === "study" && !study) load("study.js").then(() => { study = { lists: window.AG_STUDY }; draw(); }).catch(() => { note = "Couldn't load the study playlists."; draw(); });
  } else if (st.service) {
    window.onYouTubeIframeAPIReady = () => { ytReady = true; };
    load("https://www.youtube.com/iframe_api").catch(() => {});
    if (st.service === "youtube") load("https://accounts.google.com/gsi/client").catch(() => {});
  }
}

/* ---------- Spotify sign-in (PKCE: no secret, so none sits in the page) ---------- */
const redirectUri = () => new URL("spotify-callback.html", location.origin + location.pathname).href;
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rand = () => b64(crypto.getRandomValues(new Uint8Array(48)));
async function spotifySignIn() {
  const win = window.open("", "ag-spotify", "popup,width=480,height=720");   // open on the click, or it gets blocked
  if (!win) throw { say: "Your browser blocked the sign-in window. Allow pop ups for this page, then try again." };
  const verifier = rand(), state = rand();
  localStorage.setItem("ag.sp.pkce", JSON.stringify({ verifier, state }));
  const challenge = b64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  win.location = "https://accounts.spotify.com/authorize?" + new URLSearchParams({
    client_id: cfg.spotifyClientId, response_type: "code", redirect_uri: redirectUri(), state,
    scope: "playlist-read-private playlist-read-collaborative user-library-read", code_challenge_method: "S256", code_challenge: challenge });
}
async function spotifyToken(params) {
  const r = await fetch("https://accounts.spotify.com/api/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: cfg.spotifyClientId, ...params }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw { gone: j.error === "invalid_grant", say: "Spotify didn't accept the sign-in. Try again." };
  st.sp = { access: j.access_token, expires: Date.now() + (j.expires_in - 60) * 1000, refresh: j.refresh_token || st.sp?.refresh }; save();
}
// the sign-in window comes back through spotify-callback.html, which leaves the code here
addEventListener("storage", async e => {
  if (e.key !== "ag.sp.code" || !e.newValue) return;
  let back, sent;
  try { back = JSON.parse(e.newValue); sent = JSON.parse(localStorage.getItem("ag.sp.pkce")); } catch (x) {}
  localStorage.removeItem("ag.sp.code");
  if (!back || !sent || back.state !== sent.state) return;
  localStorage.removeItem("ag.sp.pkce");
  if (!back.code) return fail({ say: "Spotify sign-in was cancelled." });
  try { await spotifyToken({ grant_type: "authorization_code", code: back.code, redirect_uri: redirectUri(), code_verifier: sent.verifier }); await refreshLibrary(); }
  catch (x) { fail(x); }
});

/* ---------- YouTube sign-in: Google gives a browser app a one-hour pass, so the lists are saved after reading ---------- */
function googleSignIn() {
  return new Promise((ok, bad) => {
    if (!window.google?.accounts?.oauth2) return bad({ say: "Google sign-in is still loading. Try again in a second." });
    google.accounts.oauth2.initTokenClient({
      client_id: cfg.googleClientId, scope: "https://www.googleapis.com/auth/youtube.readonly",
      callback: r => {
        if (!r.access_token) return bad({ say: "Google didn't allow access to your playlists." });
        st.yt = { access: r.access_token, expires: Date.now() + (r.expires_in - 60) * 1000 }; save(); ok();
      },
      error_callback: () => bad({ say: "Google sign-in was closed or blocked. Try again." })
    }).requestAccessToken({ prompt: "" });
  });
}

/* ---------- reading the library ---------- */
async function api(url, again) {
  const sp = isSp();
  if (sp && st.sp && Date.now() > st.sp.expires) await spotifyToken({ grant_type: "refresh_token", refresh_token: st.sp.refresh }).catch(e => { if (e.gone) delete st.sp; save(); throw e; });
  const tok = sp ? st.sp : st.yt;
  if (!tok || (!sp && Date.now() > tok.expires)) throw { signIn: true, say: "Your sign-in ran out." };
  const r = await fetch(url, { headers: { Authorization: "Bearer " + tok.access } });
  if (r.status === 401 && !again) { tok.expires = 0; return api(url, true); }
  if (r.status === 403) throw { denied: true, say: sp ? "Spotify wouldn't show that. It only lets apps read playlists you made or collaborate on, and only for accounts added to this app." : "YouTube refused that. The app's daily limit may be used up." };
  if (!r.ok) throw { say: `${SERVICES[st.service].name} didn't answer. Try again in a moment.` };
  return r.json();
}
const SP = "https://api.spotify.com/v1", YTAPI = "https://www.googleapis.com/youtube/v3";
async function pages(first, next, max) {
  let url = first, out = [];
  while (url && out.length < max) { const j = await api(url); out = out.concat(j.items || []); url = next(j, first); }
  return out;
}
const spNext = j => j.next, ytNext = (j, first) => j.nextPageToken ? `${first}&pageToken=${j.nextPageToken}` : null;
const small = imgs => (imgs && (imgs[imgs.length - 1] || imgs[0])?.url) || "";

async function readPlaylists() {
  if (isSp()) {
    const all = await pages(`${SP}/me/playlists?limit=50`, spNext, 200);
    return [{ id: "liked", name: "Liked Songs", art: "" }, ...all.filter(Boolean).map(p => ({ id: p.id, name: p.name, art: small(p.images), link: p.external_urls?.spotify }))];
  }
  const all = await pages(`${YTAPI}/playlists?part=snippet,contentDetails&mine=true&maxResults=50`, ytNext, 100);
  const me = await api(`${YTAPI}/channels?part=contentDetails&mine=true`), likes = me.items?.[0]?.contentDetails?.relatedPlaylists?.likes;
  return [...(likes ? [{ id: likes, name: "Liked videos", art: "" }] : []), ...all.map(p => ({ id: p.id, name: p.snippet.title, art: p.snippet.thumbnails?.default?.url || "" }))];
}
async function readTracks(p) {
  if (isSp()) {
    const first = p.id === "liked" ? `${SP}/me/tracks?limit=50` : `${SP}/playlists/${p.id}/items?limit=50`;
    return (await pages(first, spNext, 500)).map(x => x.item || x.track).filter(t => t && t.uri && !t.is_local)
      .map(t => ({ key: t.uri, title: t.name, artist: (t.artists || []).map(a => a.name).join(", ") || t.show?.name || "", art: small(t.album?.images || t.images), link: t.external_urls?.spotify }));
  }
  return (await pages(`${YTAPI}/playlistItems?part=snippet&playlistId=${p.id}&maxResults=50`, ytNext, 200)).map(x => x.snippet)
    .filter(s => s.videoOwnerChannelTitle && s.resourceId?.videoId)   // deleted and private videos have no owner
    .map(s => ({ key: s.resourceId.videoId, title: s.title, artist: s.videoOwnerChannelTitle.replace(/ - Topic$/, ""), art: s.thumbnails?.default?.url || "" }));
}
let busy = false, note = "", openList = null, q = "";
async function refreshLibrary() {
  busy = true; note = ""; draw();
  try {
    const lists = await readPlaylists();
    st.lib = { at: Date.now(), lists }; openList = null; save();
    // YouTube's pass lasts an hour, so read the songs now and they're there all month
    if (st.service === "youtube") { for (const p of lists) { try { p.tracks = await readTracks(p); } catch (e) {} draw(); } save(); }
  } finally { busy = false; draw(); }
}
function fail(e) {
  busy = false; note = e.say || "Something went wrong. Try again.";
  if (e.gone) { delete st.sp; save(); }
  draw();
}

/* ---------- choosing and signing in ---------- */
function choose(service) { st = { service }; save(); note = ""; prepare(); draw(); }
async function signIn() {
  note = "";
  try {
    if (isSp()) await spotifySignIn();
    else { await googleSignIn(); await refreshLibrary(); }
  } catch (e) { fail(e); }
}
function signOut() {
  if (st.yt?.access && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(st.yt.access, () => {});
  if (queue[at] && !queue[at].key.startsWith("spotify:")) stop(); st = fresh(); openList = null; q = ""; note = "";
  localStorage.removeItem(KEY); localStorage.removeItem("ag.sp.pkce"); draw();
}
async function useSample(service) {
  const sp = service === "spotify";
  await load(sp ? "_sample/library.js" : "_sample/yt-library.js").catch(() => null);
  if (!window.LIB) { note = "The sample songs aren't on this computer."; return draw(); }
  const lists = window.LIB.map((p, i) => ({ id: "s" + i, name: p.name, art: p.art || `https://i.ytimg.com/vi/${p.tracks[0].id}/default.jpg`,
    tracks: p.tracks.map(t => ({ key: t.uri || t.id, title: t.title, artist: t.artist, art: t.art || `https://i.ytimg.com/vi/${t.id}/default.jpg` })) }));
  window.LIB = null;
  st = { service: "sample-" + service, lib: { at: Date.now(), lists } }; save(); note = ""; prepare(); draw();
}

/* ---------- the panel ---------- */
function row(art, name, sub, on, current) {
  const b = button("agm-row", undefined, on), two = el("span", "agm-two");
  let pic = el("span", "agm-pic");
  if (art) { pic = el("img", "agm-pic"); pic.src = art; pic.alt = ""; pic.loading = "lazy"; }
  b.setAttribute("aria-current", !!current); two.append(el("b", "", name), el("span", "", sub)); b.append(pic, two); return b;
}
const songRow = (list, i) => { const t = list[i]; return row(t.art, t.title, t.artist, () => play(list, i), queue[at]?.key === t.key); };
async function openPlaylist(p) {
  openList = p; q = ""; note = ""; draw();
  if (p.tracks) return;
  try { p.tracks = await readTracks(p); save(); } catch (e) { note = e.say || "Couldn't load that playlist."; p.failed = e.signIn ? "signin" : "no"; }
  if (openList === p) draw();
}
function draw() {
  if (!document.body.classList.contains("agm-on")) return;
  const body = $id("body"), title = $id("title"), say = note ? [el("p", "agm-note", note)] : [];
  const own = tab === "yt";
  if (own && !st.service) {
    title.textContent = "Choose your audio";
    const offer = (key, label, hint) => LOCAL || SERVICES[key].id() ? [button("btn", label, () => choose(key)), el("p", "agm-small", hint)] : [];
    body.replaceChildren(el("p", "agm-text", "You sign in with your own account, and you can change it later."),
      ...offer("spotify", "Spotify", "Shows song names and covers. Full songs depend on your Spotify account."),
      ...offer("youtube", "YouTube Music", "Plays with a small video on screen, which YouTube requires."));
    return;
  }
  const sample = own && st.service.startsWith("sample-"), name = SERVICES[st.service]?.name || "Sample";
  const lib = own ? st.lib : study;
  if (!lib) {
    title.textContent = "Audio";
    if (!own) return body.replaceChildren(...say, el("p", "agm-text", "Loading..."));
    const parts = [...say];
    if (!SERVICES[st.service].id()) {
      parts.push(el("p", "agm-text", `${name} sign-in isn't set up on this site yet.`));
      if (LOCAL) parts.push(button("btn", "Try it with sample songs", () => useSample(st.service)));
    } else if (busy) parts.push(el("p", "agm-text", "Reading your playlists..."));
    else {
      if (!SPOTIFY) parts.push(el("p", "agm-text", "Sign in once to play your YouTube Music playlists and liked videos here."));
      parts.push(button("btn", `Sign in with ${isSp() ? "Spotify" : "Google"}`, signIn));
      if ((isSp() && st.sp) || (!isSp() && st.yt)) parts.push(button("btn", "Try reading playlists again", () => refreshLibrary().catch(fail)));
      const small = el("p", "agm-small", "Afterglow only reads your playlists. Your password never reaches it. ");
      const a = el("a", "", "Privacy"); a.href = "privacy.html"; a.target = "_blank"; small.append(a); parts.push(small);
    }
    if (SPOTIFY) parts.push(button("agm-lnk", "Choose a different service", signOut));
    body.replaceChildren(...parts); return;
  }
  // Study sounds: Spotify's own player shows the songs, so this is only a choice of playlists
  if (!own) {
    title.textContent = "Audio";
    const items = study.lists.map(p => ({ key: "spotify:playlist:" + p.id, title: p.name, artist: "Spotify playlist", list: true }));
    const ul = el("ul");
    ul.append(...items.map((t, i) => { const li = el("li"), r = row("", t.title, t.artist, () => play(items, i), queue[at]?.key === t.key); r.firstChild.remove(); li.append(r); return li; }));
    body.replaceChildren(...say, ul, el("p", "agm-small", "Played by Spotify. Signed out of Spotify in this browser, you may only hear short previews."));
    return;
  }
  // keep the search box in place while typing
  let search = body.querySelector("input"), list = body.querySelector("ul");
  if (!list) {
    search = el("input"); search.type = "search"; search.placeholder = "Search playlists and songs"; search.setAttribute("aria-label", search.placeholder);
    search.oninput = () => { q = search.value; draw(); };
    list = el("ul");
    body.replaceChildren(search, el("div", "agm-head"), list, el("div", "agm-foot"));
  }
  search.value = q;
  const head = body.querySelector(".agm-head"), foot = body.querySelector(".agm-foot"), want = q.trim().toLowerCase(), hit = s => s.toLowerCase().includes(want), rows = [];
  title.textContent = openList ? openList.name : "Audio";
  head.replaceChildren(...say);
  if (own && isSp() && !st.sp) head.append(button("btn", "Sign in with Spotify again", signIn));   // Spotify ends a sign-in after 180 days
  if (openList) {
    head.append(button("btn", "All playlists", () => { openList = null; q = ""; note = ""; draw(); }));
    if (openList.link) { const a = el("a", "agm-small", "Open in Spotify"); a.href = openList.link; a.target = "_blank"; a.rel = "noopener"; head.append(a); }
    if (own && openList.failed === "signin" && !isSp()) head.append(button("btn", "Sign in again", () => googleSignIn().then(() => { delete openList.failed; openPlaylist(openList); }).catch(fail)));
    const tracks = openList.tracks || [];
    tracks.forEach((t, i) => { if (hit(t.title + " " + t.artist)) rows.push(songRow(tracks, i)); });
    if (!rows.length && !openList.failed) rows.push(el("p", "agm-small", !openList.tracks ? "Loading songs..." : want ? "Nothing here matches that." : "No songs in this playlist."));
  } else {
    lib.lists.filter(p => hit(p.name)).forEach(p => rows.push(row(p.art, p.name, p.tracks ? `${p.tracks.length} ${p.tracks.length === 1 ? "song" : "songs"}` : "Playlist", () => openPlaylist(p))));
    if (want) lib.lists.forEach(p => (p.tracks || []).forEach((t, i) => { if (hit(t.title + " " + t.artist)) rows.push(songRow(p.tracks, i)); }));
    if (!rows.length) rows.push(el("p", "agm-small", busy ? "Reading your playlists..." : "Nothing matches that."));
  }
  list.replaceChildren(...rows.map(r => { const li = el("li"); li.append(r); return li; }));
  foot.replaceChildren(...(sample ? [] : [button("agm-lnk", busy ? "Refreshing..." : "Refresh", async () => {
    if (busy) return;
    try { if (!isSp() && Date.now() > (st.yt?.expires || 0)) await googleSignIn(); await refreshLibrary(); } catch (e) { fail(e); }
  })]), button("agm-lnk", sample ? "Leave the sample" : "Sign out", signOut));
}

/* ---------- playing ---------- */
let queue = [], at = -1, playing = false, spPlayer = null, ytPlayer = null, spMaking = false, moved = false, fails = 0;
function card() {
  const t = queue[at]; if (!t) return;
  const sp = t.key.startsWith("spotify:");
  $id("art").hidden = !sp || !t.art; if (sp && t.art) $id("art").src = t.art;
  $id("song").textContent = t.title; $id("artist").textContent = t.artist;
  const link = $id("link"); link.textContent = sp ? "Spotify" : ""; link.hidden = !sp;
  if (sp) link.href = t.link || `https://open.spotify.com/${t.key.split(":")[1]}/${t.key.split(":")[2]}`;
  // a whole playlist has its own song list and controls in Spotify's player
  $id("skip").hidden = !!t.list; $id("next").parentNode.hidden = !!t.list;
  $id("pause").innerHTML = playing ? PAUSE : PLAY; $id("pause").setAttribute("aria-label", playing ? "Pause" : "Play");
}
function play(list, i) {
  if (!list.length) return;
  if (spPlayer && !!queue[at]?.list !== !!list[i]?.list) stop();   // the two players are different heights
  const sp = list[(i + list.length) % list.length].key.startsWith("spotify:");
  if (sp ? !spApi : !ytReady) { note = "The player is still loading. Try again in a second."; prepare(); return draw(); }
  if (sp ? ytPlayer : spPlayer) stop();   // one player at a time
  queue = list; at = (i + list.length) % list.length; playing = true; moved = false; note = "";
  const key = queue[at].key;
  box.className = sp ? "sp" : "yt"; document.body.classList.add(sp ? "agm-sp" : "agm-yt"); $id("sp").hidden = !sp;
  if (sp) {
    if (spPlayer) { spPlayer.loadUri(key); spPlayer.play(); setTimeout(() => { if (!playing && queue[at]?.key === key) spPlayer?.play(); }, 1500); }
    else if (!spMaking) { spMaking = true; spApi.createController($id("embed"), { uri: key, width: "100%", height: queue[at].list ? 300 : 80, theme: "dark" }, c => {
      spPlayer = c; spMaking = false;
      if (queue[at] && queue[at].key !== key) c.loadUri(queue[at].key);   // picked another song while it loaded
      c.addListener("ready", () => c.play());
      c.addListener("playback_update", e => {
        const d = e.data;
        if (d.isPaused === playing) { playing = !d.isPaused; card(); }
        if (!queue[at]?.list && !moved && d.duration && d.position >= d.duration - 700) { moved = true; play(queue, at + 1); }
      });
    }); }
  } else if (ytPlayer) ytPlayer.loadVideoById?.(key);
  else ytPlayer = new window.YT.Player("agm-yt", {
    width: 200, height: 200, videoId: key, playerVars: { autoplay: 1, rel: 0, origin: location.origin },
    events: {
      onStateChange: e => {
        playing = e.data === 1 || e.data === 3;   // playing or buffering
        if (e.data === 1) fails = 0;
        card();
        if (e.data === 0) play(queue, at + 1);
      },
      onError: () => { if (++fails < queue.length) play(queue, at + 1); }   // some videos only play on YouTube itself
    }
  });
  card(); draw();
}
function stop() {
  try { spPlayer?.destroy(); ytPlayer?.destroy(); } catch (e) {}
  spPlayer = ytPlayer = null; queue = []; at = -1; playing = false;
  $id("embed")?.remove(); $id("yt")?.remove();
  const embed = el("div"); embed.id = "agm-embed"; $id("sp").prepend(embed);
  const yt = el("div"); yt.id = "agm-yt"; $id("video").append(yt);
  $id("sp").hidden = true; box.className = "off"; document.body.classList.remove("agm-sp", "agm-yt");
}
$id("next").onclick = $id("skip").onclick = () => play(queue, at + 1);
$id("prev").onclick = () => play(queue, at - 1);
$id("pause").onclick = () => {
  if (spPlayer) spPlayer.togglePlay();
  else if (ytPlayer) playing ? ytPlayer.pauseVideo() : ytPlayer.playVideo();
};

if (tab === "yt" && st.lib) prepare();   // no Google scripts for people who haven't used Music
})();
