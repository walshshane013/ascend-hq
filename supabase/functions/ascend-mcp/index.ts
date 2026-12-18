// ascend-mcp: lets Ascend HQ call athletedata (Garmin, food log) outside claude.ai.
// Only a signed-in account listed in ascend_owners may call it, and only the tools below.
// Needs the ATHLETEDATA_API_KEY secret (the sk_soma_... key from athletedata.health/dashboard/mcp).
import { createClient } from "npm:@supabase/supabase-js@2";

const MCP_URL = "https://mcp.athletedata.health/mcp";
const TOOLS = new Set([
  "get_daily_metrics", "garmin_get_activities", "garmin_get_user_metrics", "food_log_get", "food_log_entry",
  "get_race_prediction", "get_readiness_today", "get_load_balance", "get_intensity_distribution",
  "garmin_get_sleep", "garmin_get_stress", "garmin_get_daily_summaries", "garmin_get_hrv",
  "get_pace_curve", "get_efficiency_trend",
]);
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

let rpcId = 0;
async function rpc(key: string, session: string | null, method: string, params?: unknown, notify = false) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    authorization: "Bearer " + key,
    "mcp-protocol-version": "2025-06-18",
  };
  if (session) headers["mcp-session-id"] = session;
  const body: any = { jsonrpc: "2.0", method };
  if (params !== undefined) body.params = params;
  if (!notify) body.id = ++rpcId;
  const r = await fetch(MCP_URL, { method: "POST", headers, body: JSON.stringify(body) });
  const sid = r.headers.get("mcp-session-id") ?? session;
  if (notify) { await r.body?.cancel(); return { sid, msg: null, status: r.status }; }
  const raw = await r.text();
  let msg: any = null;
  if ((r.headers.get("content-type") ?? "").includes("text/event-stream")) {
    for (const line of raw.split("\n")) {
      if (!line.startsWith("data:")) continue;
      try { const m = JSON.parse(line.slice(5).trim()); if (m && m.id === body.id) msg = m; } catch { /* keep looking */ }
    }
  } else {
    try { msg = JSON.parse(raw); } catch { msg = null; }
  }
  return { sid, msg, status: r.status };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply(405, { code: "invalid_request", message: "POST only" });

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("authorization") ?? "" } },
  });
  const { data: owner, error: ownErr } = await sb.rpc("ascend_is_owner");
  if (ownErr || owner !== true) return reply(401, { code: "not_granted", message: "not the owner" });

  const key = Deno.env.get("ATHLETEDATA_API_KEY");
  if (!key) return reply(503, { code: "server_not_connected", message: "ATHLETEDATA_API_KEY is not set" });

  let body: any;
  try { body = await req.json(); } catch { return reply(400, { code: "invalid_argument", message: "bad JSON" }); }
  const tool = String(body.tool ?? "");
  if (!TOOLS.has(tool)) return reply(400, { code: "not_in_manifest", message: "tool not allowed: " + tool });

  try {
    const init = await rpc(key, null, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "ascend-hq", version: "1.0" },
    });
    if (init.status === 401 || init.status === 403) return reply(401, { code: "needs_reauth", message: "athletedata rejected the key" });
    if (!init.msg || init.msg.error) return reply(502, { code: "unavailable", message: "athletedata initialize failed" });
    await rpc(key, init.sid, "notifications/initialized", undefined, true);
    const call = await rpc(key, init.sid, "tools/call", { name: tool, arguments: body.args ?? {} });
    if (!call.msg) return reply(502, { code: "unavailable", message: "no answer from athletedata (HTTP " + call.status + ")" });
    if (call.msg.error) return reply(502, { code: "tool_error", message: call.msg.error.message ?? "tool error" });
    const res = call.msg.result ?? {};
    const text = (res.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
    let payload: unknown = res.structuredContent;
    if (payload === undefined) { try { payload = JSON.parse(text); } catch { payload = text; } }
    if (res.isError) return reply(502, { code: "tool_error", message: typeof payload === "string" ? payload : text || "tool error" });
    return reply(200, { payload, text });
  } catch (e) {
    return reply(502, { code: "unavailable", message: String(e) });
  }
});
