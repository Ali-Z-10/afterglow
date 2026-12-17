// A small Cloudflare Worker that lets the Afterglow site use Claude without the key ever being in the page.
// Secrets to add in Cloudflare: ANTHROPIC_API_KEY and ACCESS_CODE (a long random phrase you choose).
// Optional variables: ALLOWED_ORIGIN, MODEL.
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export default {
  async fetch(request, env) {
    const origin = env.ALLOWED_ORIGIN || "https://ali-z-10.github.io";
    const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Content-Type, X-Access-Code", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
    const reply = (status, body) => Response.json(body, { status, headers: cors });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST" || request.headers.get("Origin") !== origin) return reply(403, { error: "forbidden" });
    if (!env.ACCESS_CODE || request.headers.get("X-Access-Code") !== env.ACCESS_CODE) return reply(401, { error: "bad_code" });
    if (Number(request.headers.get("Content-Length") || 0) > 15000000) return reply(413, { error: "prompt_too_large" });
    // Optional: a Cloudflare rate-limit binding named RL (e.g. 20 requests a minute per address). Skipped if not set up.
    if (env.RL) { const { success } = await env.RL.limit({ key: request.headers.get("CF-Connecting-IP") || "?" }); if (!success) return reply(429, { error: "rate_limited" }); }

    let body;
    try { body = await request.json(); } catch { return reply(400, { error: "server" }); }
    const { prompt, images = [] } = body || {};
    if (typeof prompt !== "string" || !prompt || prompt.length > 200000) return reply(400, { error: "prompt_too_large" });
    if (!Array.isArray(images) || images.length > 8 || images.some(i => !i || !TYPES.includes(i.type) || typeof i.data !== "string")) return reply(400, { error: "image_rejected" });

    const content = images.map(i => ({ type: "image", source: { type: "base64", media_type: i.type, data: i.data } }));
    content.push({ type: "text", text: prompt });

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: env.MODEL || "claude-haiku-5-5",
        max_tokens: 16000,
        output_config: { effort: "medium" },
        messages: [{ role: "user", content }],
      }),
    });
    if (!r.ok) return reply(r.status === 429 ? 429 : 502, { error: r.status === 429 ? "rate_limited" : "server" });
    const msg = await r.json();
    if (msg.stop_reason === "refusal") return reply(422, { error: "refused" });
    if (msg.stop_reason === "max_tokens") return reply(422, { error: "prompt_too_large" });
    return reply(200, { text: msg.content.filter(b => b.type === "text").map(b => b.text).join("") });
  },
};
