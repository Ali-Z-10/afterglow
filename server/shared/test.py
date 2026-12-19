"""Local checks for the shared Claude server: python server/shared/test.py
Uses headless Chrome (no Node needed). No network, no real keys."""
import json, os, re, subprocess, sys, tempfile, pathlib

ROOT = pathlib.Path(__file__).resolve().parents[2]
CHROME = os.environ.get("CHROME", r"C:\Program Files\Google\Chrome\Application\chrome.exe")
read = lambda p: (ROOT / p).read_text(encoding="utf-8")

sources = {n: read(n) for n in ("ag.js", "account.js", "config.js", "index.js", "lock/mp4-muxer.js", "lock/lock.js")}
for i, m in enumerate(re.finditer(r"<script(?![^>]*\bsrc=)([^>]*)>(.*?)</script>", read("index.html"), re.S)):
    if not re.search(r"type=[\"'](?!text/javascript)", m.group(1)):
        sources[f"index.html inline {i}"] = m.group(2)
core = re.sub(r"^export ", "", read("supabase/functions/claude/core.js"), flags=re.M)

TESTS = r"""
const out = [];
const check = (name, ok, extra) => out.push((ok ? "ok   " : "FAIL ") + name + (ok || extra === undefined ? "" : " -> " + JSON.stringify(extra)));
for (const [n, s] of Object.entries(SOURCES)) {
  try { new Function(s); check("parses " + n, true); } catch (e) { check("parses " + n, false, e.message); }
}
const HAIKU = "claude-haiku-5-5";
const near = (a, b) => Math.abs(a - b) < 1e-9;
check("cost short", near(costUsd(HAIKU, {input_tokens: 10000, output_tokens: 2000}), 0.002));
check("cost long tier", near(costUsd(HAIKU, {input_tokens: 200000, output_tokens: 1000}), 0.1025));

const ORIGIN = "https://ali-z-10.github.io";
function world(over = {}) {
  const w = { reserved: [], settled: [], asked: [] };
  const deps = {
    origins: [ORIGIN],
    auth: async t => t === "good" ? {id: "u1", email: "a@b.c", email_confirmed_at: "x"} : t === "new" ? {id: "u2", email: "n@b.c"} : null,
    db: {
      reserve: async (u, e, hold) => { w.reserved.push(hold); return over.reserve || {ok: true, call: 7}; },
      settle: async (...a) => { w.settled.push(a); },
      credits: async () => ({total: 750, left: 749}),
    },
    claude: {
      count: async () => ({input_tokens: 1000}),
      create: async q => { w.asked.push(q); if (over.throws) throw over.throws;
        return {stop_reason: over.stop || "end_turn", content: [{type: "text", text: "hi"}], usage: {input_tokens: 1000, output_tokens: 500}}; },
    },
    log: () => {},
  };
  w.handle = makeHandler(deps);
  return w;
}
function req(body = {prompt: "q"}, {token = "good", origin = ORIGIN, method = "POST", raw, length} = {}) {
  const h = {origin, authorization: token ? "Bearer " + token : null, "content-length": length || null};
  return { method, headers: {get: k => h[k.toLowerCase()] ?? null}, text: async () => raw ?? JSON.stringify(body) };
}
async function run(name, over, r, status, code) {
  const w = world(over), res = await w.handle(r);
  const j = res.status === 204 ? {} : await res.json();
  check(name, res.status === status && (!code || j.error === code), [res.status, j]);
  return [w, j, res];
}
(async () => {
  await run("preflight", {}, req({}, {method: "OPTIONS"}), 204);
  await run("GET refused", {}, req({}, {method: "GET"}), 403);
  await run("other site refused", {}, req({}, {origin: "https://evil.example"}), 403);
  await run("too large", {}, req({}, {length: "20000000"}), 413);
  await run("no token", {}, req({prompt: "q"}, {token: null}), 401, "sign_in");
  await run("bad token", {}, req({prompt: "q"}, {token: "zzz"}), 401, "sign_in");
  await run("unconfirmed email", {}, req({prompt: "q"}, {token: "new"}), 403, "confirm_email");
  await run("bad json", {}, req({}, {raw: "{"}), 400);
  await run("no prompt", {}, req({}), 400);
  await run("long prompt", {}, req({prompt: "x".repeat(200001)}), 413, "prompt_too_large");
  await run("bad image", {}, req({prompt: "q", images: [{media_type: "text/html", data: "aaaa"}]}), 400, "image_rejected");
  for (const [code, status] of [["out_of_credits", 402], ["pool_empty", 402], ["slow_down", 429], ["paused", 503]]) {
    const [w] = await run("cap: " + code + " refused", {reserve: {ok: false, code}}, req(), status, code);
    check("cap: " + code + " never calls Claude", w.asked.length === 0 && w.settled.length === 0);
  }
  let [w, j] = await run("success", {}, req(), 200);
  check("success body", j.text === "hi" && j.credits && j.credits.left === 749, j);
  check("success settles real cost", w.settled.length === 1 && w.settled[0][0] === 7 && near(w.settled[0][1], 0.00035), w.settled);
  check("hold covers the worst case", w.reserved[0] >= w.settled[0][1] && w.reserved[0] >= MAX_TOKENS * 0.5e-6, w.reserved);
  check("uses Haiku", w.asked[0].model === HAIKU);
  [w] = await run("API failure", {throws: Object.assign(new Error("boom"), {status: 500})}, req(), 502, "server");
  check("API failure costs nothing", w.settled.length === 1 && w.settled[0][1] === 0, w.settled);
  [w] = await run("API 429", {throws: Object.assign(new Error("x"), {status: 429})}, req(), 429, "rate_limited");
  [w] = await run("refusal", {stop: "refusal"}, req(), 422, "refused");
  check("refusal is charged", w.settled[0][1] > 0);
  [w] = await run("cut off", {stop: "max_tokens"}, req(), 422, "prompt_too_large");
  check("cut off is charged", w.settled[0][1] > 0);
  document.getElementById("out").textContent = "RESULTS\n" + out.join("\n") + "\nDONE";
})().catch(e => { document.getElementById("out").textContent = "RESULTS\nFAIL crashed " + e.stack + "\nDONE"; });
"""

embed = json.dumps(sources).replace("</", "<\\/")
page = f"<!doctype html><meta charset=utf-8><pre id=out></pre><script>\n{core}\nconst SOURCES = {embed};\n{TESTS}</script>"
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    f = pathlib.Path(tmp, "t.html")
    f.write_text(page, encoding="utf-8")
    dom = subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--no-first-run", f"--user-data-dir={tmp}/profile",
                          "--virtual-time-budget=8000", "--dump-dom", f.as_uri()],
                         capture_output=True, encoding="utf-8", errors="replace", timeout=90).stdout
m = re.search(r"RESULTS\n(.*)\nDONE", dom, re.S)
if not m:
    sys.exit("no results from Chrome")
lines = m.group(1).split("\n")
bad = [l for l in lines if l.startswith("FAIL")]
print("\n".join(bad) if bad else "")
print(f"{len(lines) - len(bad)} passed, {len(bad)} failed")
sys.exit(1 if bad else 0)
