// Shared Claude server for Afterglow (Supabase Edge Function "claude").
// The Anthropic key is read from the ANTHROPIC_API_KEY secret. Never write it in a file.
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";
import { makeHandler } from "./core.js";

const client = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY"), maxRetries: 1, timeout: 120_000 });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await admin.rpc(name, args);
  if (error) throw new Error(name + ": " + error.message);
  return data;
}

Deno.serve(makeHandler({
  model: Deno.env.get("MODEL") || "claude-haiku-5-5",
  origins: (Deno.env.get("ALLOWED_ORIGINS") || "https://ali-z-10.github.io").split(",").map((s) => s.trim()),
  auth: async (token: string) => (await admin.auth.getUser(token)).data.user,
  db: {
    reserve: (p_user: string, p_email: string, p_hold: number) => rpc("ag_ai_reserve", { p_user, p_email, p_hold }),
    settle: (p_call: number, p_cost: number, p_model: string, p_in: number, p_out: number) =>
      rpc("ag_ai_settle", { p_call, p_cost, p_model, p_in, p_out }),
    credits: (p_user: string, p_email: string) => rpc("ag_ai_credits", { p_user, p_email }),
  },
  claude: {
    count: (params: any) => client.messages.countTokens(params),
    create: (params: any) => client.messages.create(params),
  },
  log: (...a: unknown[]) => console.error(...a),
}));
