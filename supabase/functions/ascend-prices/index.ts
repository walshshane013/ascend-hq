// ascend-prices: daily prices for the Partners tab (AUM Partner Tracker).
// Reads apps/partners/strategies + accounts, finds every ticker (a strategy's own ticker and its
// benchmark), and saves daily total-return closes (adjusted for dividends and splits) to
// apps/partners/prices/<SYM>. Status goes to apps/partners/settings/prices.
// Source: Yahoo Finance's public chart data (no key). Falls back to Stooq daily closes (not
// dividend-adjusted) if Yahoo doesn't answer.
// Who may call it: the signed-in owner (Refresh prices button), or pg_cron with the key in
// public.prices_state (job 'ascend-prices', weekdays after the close).
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

const SYM = /^[A-Z0-9][A-Z0-9.\-=^]{0,11}$|^\^[A-Z0-9.]{1,10}$/;
const clean = (s: unknown) => String(s ?? "").trim().toUpperCase();
const docId = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, "_");
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const UA = "Mozilla/5.0 (compatible; AscendHQ/1.0)";

async function yahoo(sym: string, from: Date) {
  const p1 = Math.floor(from.getTime() / 1000), p2 = Math.floor(Date.now() / 1000) + 86400;
  let last = "";
  for (const host of ["query1", "query2"]) {
    try {
      const u = `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?period1=${p1}&period2=${p2}&interval=1d&events=div%7Csplit&includeAdjustedClose=true`;
      const r = await fetch(u, { headers: { "user-agent": UA, accept: "application/json" } });
      if (!r.ok) { last = "HTTP " + r.status; continue; }
      const j: any = await r.json();
      const res = j?.chart?.result?.[0];
      if (!res) { last = j?.chart?.error?.description || "no data"; continue; }
      const ts: number[] = res.timestamp || [];
      const adj: (number | null)[] = res.indicators?.adjclose?.[0]?.adjclose || [];
      const cl: (number | null)[] = res.indicators?.quote?.[0]?.close || [];
      const off = (res.meta?.gmtoffset ?? 0) * 1000;
      const d: string[] = [], c: number[] = [];
      ts.forEach((t, i) => {
        const v = adj[i] ?? cl[i];
        if (typeof v === "number" && isFinite(v) && v > 0) {
          const day = isoDay(new Date(t * 1000 + off));
          if (d.length && d[d.length - 1] === day) { c[c.length - 1] = +v.toFixed(4); } else { d.push(day); c.push(+v.toFixed(4)); }
        }
      });
      if (!d.length) { last = "no prices"; continue; }
      return { d, c, adj: adj.length > 0, src: "Yahoo Finance", name: res.meta?.longName || res.meta?.shortName || "", cur: res.meta?.currency || "" };
    } catch (e) { last = String((e as Error).message || e); }
  }
  throw new Error(last || "Yahoo didn't answer");
}

async function stooq(sym: string, from: Date) {
  if (sym.startsWith("^")) throw new Error("index not on Stooq");
  const s = (sym.includes(".") ? sym : sym + ".US").toLowerCase();
  const r = await fetch(`https://stooq.com/q/d/l/?s=${encodeURIComponent(s)}&i=d&d1=${isoDay(from).replace(/-/g, "")}`, { headers: { "user-agent": UA } });
  if (!r.ok) throw new Error("Stooq HTTP " + r.status);
  const t = await r.text();
  const rows = t.trim().split(/\r?\n/).slice(1).map((l) => l.split(","));
  const d: string[] = [], c: number[] = [];
  for (const x of rows) { const v = +x[4]; if (/^\d{4}-\d\d-\d\d$/.test(x[0]) && v > 0) { d.push(x[0]); c.push(+v.toFixed(4)); } }
  if (!d.length) throw new Error("Stooq: no data");
  return { d, c, adj: false, src: "Stooq", name: "", cur: "" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply(405, { message: "POST only" });
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // Who is calling
  let ok = false;
  if (body.action === "cron" && body.key) {
    const { data } = await admin.from("prices_state").select("cron_key").eq("id", 1).maybeSingle();
    ok = !!data && data.cron_key === String(body.key);
  } else {
    const auth = req.headers.get("authorization") ?? "";
    if (auth) {
      const sb = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
      const { data } = await sb.rpc("ascend_is_owner");
      ok = data === true;
    }
  }
  if (!ok) return reply(401, { message: "not allowed" });

  // What to price, and from when
  const { data: rows, error } = await admin.from("ascend_docs").select("parent,id,data").in("parent", ["apps/partners/strategies", "apps/partners/accounts"]);
  if (error) return reply(500, { message: error.message });
  const strat = new Map<string, any>(), accts: any[] = [];
  for (const r of rows || []) { if (r.parent.endsWith("strategies")) strat.set(r.id, r.data || {}); else accts.push(r.data || {}); }
  const yearAgo = new Date(Date.now() - 400 * 864e5);
  const need = new Map<string, Date>();
  const want = (sym: string, from: Date) => {
    if (!SYM.test(sym)) return;
    const was = need.get(sym);
    if (!was || from < was) need.set(sym, from);
  };
  const dayOf = (s: unknown) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(s || "")); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) - 14 * 864e5) : null; };
  const qStart = (q: string) => { const m = /^(\d{4})-Q([1-4])$/.exec(q); return m ? new Date(Date.UTC(+m[1], (+m[2] - 1) * 3, 1) - 14 * 864e5) : null; };
  for (const [sid, s] of strat) {
    let from = yearAgo;
    const dates = [dayOf(s.since), ...accts.filter((a) => a.strategyId === sid).map((a) => dayOf(a.buyDate)), ...Object.keys(s.returns || {}).map(qStart)].filter(Boolean) as Date[];
    for (const d of dates) if (d < from) from = d;
    const cap = new Date(Date.now() - 20 * 365 * 864e5);
    if (from < cap) from = cap;
    if (s.ticker) want(clean(s.ticker), from);
    if (s.benchmark) want(clean(s.benchmark), from);
  }
  if (Array.isArray(body.symbols)) for (const x of body.symbols) want(clean(x), yearAgo);

  const okList: string[] = [], failed: Record<string, string> = {};
  const now = new Date().toISOString();
  for (const [sym, from] of need) {
    let got: any = null, why = "";
    try { got = await yahoo(sym, from); } catch (e) { why = String((e as Error).message || e); }
    if (!got) { try { got = await stooq(sym, from); } catch (e) { why += "; " + String((e as Error).message || e); } }
    if (!got) { failed[sym] = why.slice(0, 160); continue; }
    const id = docId(sym);
    const data = { sym, d: got.d, c: got.c, adj: got.adj, src: got.src, name: got.name, currency: got.cur, from: got.d[0], last: got.c[got.c.length - 1], lastDate: got.d[got.d.length - 1], updatedAt: now };
    const { error: we } = await admin.from("ascend_docs").upsert({ path: "apps/partners/prices/" + id, parent: "apps/partners/prices", id, data, updated_at: now }, { onConflict: "path" });
    if (we) failed[sym] = "save: " + we.message; else okList.push(sym);
  }
  const status = { at: now, ok: okList, failed, count: need.size, by: body.action === "cron" ? "schedule" : "you" };
  await admin.from("ascend_docs").upsert({ path: "apps/partners/settings/prices", parent: "apps/partners/settings", id: "prices", data: status, updated_at: now }, { onConflict: "path" });
  return reply(200, status);
});
