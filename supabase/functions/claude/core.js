// The shared Claude server's logic. index.ts plugs in the real Anthropic SDK and database;
// tests plug in fakes. No secrets in this file.

// Dollars per million tokens. Above `over` input tokens the second pair applies.
export const PRICES = {
  "claude-haiku-5-5": { in: 0.10, out: 0.50, over: 100000, inOver: 0.50, outOver: 2.50 },
};
export const MAX_TOKENS = 16000;
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export function costUsd(model, usage) {
  const p = PRICES[model], u = usage || {};
  const plain = u.input_tokens || 0, write = u.cache_creation_input_tokens || 0, read = u.cache_read_input_tokens || 0;
  const long = plain + write + read > p.over, inP = long ? p.inOver : p.in, outP = long ? p.outOver : p.out;
  return (plain * inP + write * inP * 2 + read * inP * 0.1 + (u.output_tokens || 0) * outP) / 1e6;
}

// Used only if token counting fails: deliberately on the high side.
const roughTokens = (prompt, images) => Math.ceil(prompt.length / 2) + images.length * 4000;

export function makeHandler({ model = "claude-haiku-5-5", origins = [], auth, db, claude, log = () => {} }) {
  if (!PRICES[model]) throw new Error("No price listed for model " + model);

  return async function handle(req) {
    const origin = req.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": origins.includes(origin) ? origin : origins[0] || "",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
    };
    const reply = (status, body) =>
      new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
    const fail = (status, error) => reply(status, { error });

    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST" || !origins.includes(origin)) return fail(403, "server");
    if (Number(req.headers.get("Content-Length") || 0) > 15000000) return fail(413, "prompt_too_large");

    try {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      const user = token ? await auth(token) : null;
      if (!user) return fail(401, "sign_in");
      if (!user.email_confirmed_at) return fail(403, "confirm_email");

      let body;
      try {
        const raw = await req.text();
        if (raw.length > 15000000) return fail(413, "prompt_too_large");
        body = JSON.parse(raw);
      } catch { return fail(400, "server"); }
      const prompt = body && body.prompt, images = (body && body.images) || [];
      if (typeof prompt !== "string" || !prompt.trim()) return fail(400, "server");
      if (prompt.length > 200000) return fail(413, "prompt_too_large");
      if (!Array.isArray(images) || images.length > 8 ||
          !images.every(i => i && TYPES.includes(i.type) && typeof i.data === "string" && i.data))
        return fail(400, "image_rejected");

      const messages = [{ role: "user", content: [
        ...images.map(i => ({ type: "image", source: { type: "base64", media_type: i.type, data: i.data } })),
        { type: "text", text: prompt },
      ] }];

      let inputTokens;
      try { inputTokens = (await claude.count({ model, messages })).input_tokens; }
      catch { inputTokens = roughTokens(prompt, images); }

      const hold = costUsd(model, { input_tokens: Math.ceil(inputTokens * 1.05) + 50, output_tokens: MAX_TOKENS });
      const slot = await db.reserve(user.id, user.email, hold);
      if (!slot.ok) return fail(slot.code === "slow_down" ? 429 : slot.code === "paused" ? 503 : 402, slot.code);

      let res;
      try {
        res = await claude.create({ model, max_tokens: MAX_TOKENS, output_config: { effort: "medium" }, messages });
      } catch (e) {
        await db.settle(slot.call, 0, model, 0, 0).catch(err => log("release failed", err));
        log("claude failed", e && e.status, e && e.message);
        if (e && e.status === 429) return fail(429, "rate_limited");
        if (e && e.status === 400 && images.length && /image/i.test(e.message || "")) return fail(400, "image_rejected");
        return fail(502, "server");
      }

      // Refused and cut-off replies still cost money, so they are charged too.
      const u = res.usage || {};
      const tokensIn = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
      // If the charge can't be saved, the amount set aside stays counted.
      await db.settle(slot.call, costUsd(model, u), model, tokensIn, u.output_tokens || 0).catch(e => log("charge failed", e));

      if (res.stop_reason === "refusal") return fail(422, "refused");
      if (res.stop_reason === "max_tokens") return fail(422, "prompt_too_large");
      const text = res.content.filter(b => b.type === "text").map(b => b.text).join("");
      const credits = await db.credits(user.id, user.email).catch(() => null);
      return reply(200, { text, credits });
    } catch (e) {
      log("error", e && e.message);
      return fail(500, "server");
    }
  };
}
