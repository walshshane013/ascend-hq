// ascend-ai: lets Ascend HQ ask Claude when it runs outside claude.ai.
// Only a signed-in account listed in ascend_owners may call it.
// Needs the ANTHROPIC_API_KEY secret (Supabase -> Edge Functions -> Secrets).
import { createClient } from "npm:@supabase/supabase-js@2";

const MODELS: Record<string, string> = {
  quick: "claude-haiku-5-5",
  default: "claude-sonnet-5-5",
  complex: "claude-opus-5-5",
};
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply(405, { code: "invalid_request", message: "POST only" });

  const auth = req.headers.get("authorization") ?? "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: owner, error: ownErr } = await sb.rpc("ascend_is_owner");
  if (ownErr || owner !== true) return reply(401, { code: "not_granted", message: "not the owner" });

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return reply(503, { code: "sampling_disabled", message: "ANTHROPIC_API_KEY is not set" });

  let body: any;
  try { body = await req.json(); } catch { return reply(400, { code: "invalid_request", message: "bad JSON" }); }
  const tier = MODELS[body.modelTier] ? body.modelTier : "default";
  const input = body.input;
  let messages: any[];
  if (typeof input === "string" && input.trim()) messages = [{ role: "user", content: input }];
  else if (Array.isArray(input) && input.length) messages = input.map((m: any) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content ?? "") }));
  else return reply(400, { code: "invalid_request", message: "empty input" });
  if (messages[messages.length - 1].role !== "user") return reply(400, { code: "invalid_request", message: "must end on a user turn" });
  if (JSON.stringify(messages).length > 300000) return reply(413, { code: "prompt_too_large", message: "too long" });

  const last = messages[messages.length - 1];
  const parts: any[] = [];
  for (const im of (Array.isArray(body.images) ? body.images : []).slice(0, 4)) {
    if (im && typeof im.data === "string") parts.push({ type: "image", source: { type: "base64", media_type: im.media_type || "image/jpeg", data: im.data } });
  }
  let text = String(last.content);
  if (body.json) text += "\n\nReply with only the JSON value, no other text.";
  parts.push({ type: "text", text });
  last.content = parts;

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODELS[tier], max_tokens: tier === "quick" ? 2048 : 8192, messages }),
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) {
    const code = r.status === 429 ? "rate_limited" : r.status === 400 ? "invalid_request" : "upstream_error";
    return reply(r.status === 429 ? 429 : 502, { code, message: out?.error?.message ?? "Claude API error " + r.status });
  }
  const answer = (out.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
  if (!answer.trim()) return reply(502, { code: "empty_completion", message: "no text" });
  return reply(200, { text: answer, truncated: out.stop_reason === "max_tokens", modelTier: tier });
});
