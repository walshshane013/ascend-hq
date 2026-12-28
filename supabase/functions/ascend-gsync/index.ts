// ascend-gsync: keeps Shane's Google Calendar and Google Tasks in step with Ascend HQ.
// HQ -> Google: calendar events (apps/cal/events, not the roadmap-* copies) go to his primary
// Google Calendar; visible Roadmap items (apps/roadmap/items) go to the Google Tasks list "Roadmap".
// Google -> HQ: only ticking a Roadmap task done (or un-done) in Google Tasks comes back.
// The Google side is a small Apps Script web app in his own Google account (google/ascend-sync.txt),
// reached at secret GSYNC_URL with shared key GSYNC_KEY. Both secrets are his to set.
// Callers: the database trigger and the 10-minute cron (x-gsync-token from gsync_state), or the
// owner signed in to HQ (Sync now button).
import { createClient } from "npm:@supabase/supabase-js@2";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(SB_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TZ = "America/New_York";
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info, x-gsync-token",
  "access-control-allow-methods": "POST, OPTIONS",
};
// Same fallback list as the Roadmap tab (script asc-roadmap-js): an item with no `hidden` field is hidden if listed here.
const HIDE = new Set(["rm-01","rm-04","rm-06","rm-10","rm-17","rm-18","rm-22","rm-25","rm-26","rm-28","rm-29","rm-31","rm-33","rm-34","rm-35","rm-37","rm-39","rm-40","rm-42"]);
const STATUS_PATH = "apps/cal/gsync/status";

const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "content-type": "application/json" } });
const todayNY = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const addDay = (d: string, n: number) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const okDate = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const okTime = (s: unknown) => typeof s === "string" && /^\d{1,2}:\d{2}$/.test(s);
const pad = (t: string) => (t.length === 4 ? "0" + t : t);
const addMin = (t: string, m: number) => { const [h, mi] = t.split(":").map(Number); let x = h * 60 + mi + m; if (x > 1439) x = 1439; return String(Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0"); };
async function sha(s: string) { const b = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s)); return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join(""); }

type Doc = { path: string; id: string; data: any };

// Repeat rules, the same as HQ's calendar (asc-callib): "" none, day, weekday (Mon-Fri), week / 2week
// (optional days [0=Sun..6=Sat], default the start's weekday), month (same date), mweek (same weekday,
// nth [1-4, -1 = last], default the start's place in the month).
const DOW = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const DAYR = new Set(["day", "weekday", "week", "2week", "mweek"]);
const ud = (s: string) => new Date(s + "T12:00:00Z");
const wdOf = (s: string) => ud(s).getUTCDay();
const dimOf = (s: string) => { const t = ud(s); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); };
const mondayOf = (s: string) => addDay(s, -((wdOf(s) + 6) % 7));
const nthOf = (s: string) => { const k = Math.ceil(ud(s).getUTCDate() / 7); return k >= 5 ? -1 : k; };
function repDays(e: any): number[] { const a = Array.isArray(e.days) ? e.days.map(Number).filter((n: number) => n >= 0 && n <= 6 && n % 1 === 0) : []; return a.length ? [...new Set<number>(a)].sort((x, y) => x - y) : [wdOf(e.date)]; }
function repNth(e: any): number[] { const a = Array.isArray(e.nth) ? e.nth.map(Number).filter((n: number) => n === -1 || (n >= 1 && n <= 4 && n % 1 === 0)) : []; return a.length ? [...new Set<number>(a)] : [nthOf(e.date)]; }
function hit(e: any, d: string) {
  const r = e.repeat, wd = wdOf(d);
  if (r === "day") return true;
  if (r === "weekday") return wd >= 1 && wd <= 5;
  if (r === "week" || r === "2week") { if (!repDays(e).includes(wd)) return false; return r === "week" || Math.round((ud(mondayOf(d)).getTime() - ud(mondayOf(e.date)).getTime()) / 6048e5) % 2 === 0; }
  if (r === "mweek") { if (wd !== wdOf(e.date)) return false; const n = repNth(e), dd = ud(d).getUTCDate(); return n.includes(Math.ceil(dd / 7)) || (n.includes(-1) && dd + 7 > dimOf(d)); }
  return false;
}
// Google counts the start as the first instance, so start on the first day the rule really hits.
function firstOcc(e: any): string { if (!e.repeat || !DAYR.has(e.repeat)) return e.date; let d = e.date; for (let i = 0; i < 400; i++) { if (hit(e, d)) return d; d = addDay(d, 1); } return e.date; }
function rruleFreq(e: any): string {
  const by = (a: number[]) => "BYDAY=" + a.map((n) => DOW[n]).join(",");
  const hasDays = Array.isArray(e.days) && e.days.length > 0;
  switch (e.repeat) {
    case "day": return "FREQ=DAILY";
    case "weekday": return "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR";
    case "week": return "FREQ=WEEKLY" + (hasDays ? ";" + by(repDays(e)) : "");
    case "2week": return "FREQ=WEEKLY;INTERVAL=2" + (hasDays ? ";" + by(repDays(e)) + ";WKST=MO" : "");
    case "month": return "FREQ=MONTHLY";
    case "mweek": return "FREQ=MONTHLY;BYDAY=" + repNth(e).map((n) => n + DOW[wdOf(e.date)]).join(",");
    default: return "";
  }
}

function eventBody(d: Doc) {
  const e0 = d.data || {};
  const e = { ...e0, date: firstOcc(e0) };
  const timed = !e.allDay && okTime(e.start);
  const b: any = {
    summary: String(e.title || "Meeting").slice(0, 200),
    description: [e.note ? String(e.note) : "", "Added from Ascend HQ"].filter(Boolean).join("\n\n"),
    extendedProperties: { private: { ascendPath: d.path } },
  };
  if (e.where) b.location = String(e.where);
  if (timed) {
    const s = pad(e.start), en = okTime(e.end) && pad(e.end) > s ? pad(e.end) : addMin(s, 30);
    b.start = { dateTime: `${e.date}T${s}:00`, timeZone: TZ };
    b.end = { dateTime: `${e.date}T${en}:00`, timeZone: TZ };
  } else {
    b.start = { date: e.date };
    b.end = { date: addDay(e.date, 1) };
  }
  const freq = rruleFreq(e);
  if (freq) {
    let r = "RRULE:" + freq;
    if (okDate(e.until)) r += ";UNTIL=" + (timed ? addDay(e.until, 1).replace(/-/g, "") + "T045959Z" : e.until.replace(/-/g, ""));
    const rec = [r];
    const skip = (Array.isArray(e.skip) ? e.skip : []).filter(okDate);
    if (skip.length) rec.push(timed ? `EXDATE;TZID=${TZ}:` + skip.map((x: string) => x.replace(/-/g, "") + "T" + pad(e.start).replace(":", "") + "00").join(",") : "EXDATE;VALUE=DATE:" + skip.map((x: string) => x.replace(/-/g, "")).join(","));
    b.recurrence = rec;
  }
  return b;
}

const isHidden = (d: Doc) => d.data?.hidden === true || (d.data?.hidden === undefined && HIDE.has(d.id));
function taskBody(d: Doc) {
  const e = d.data || {};
  const b: any = {
    title: String(e.title || "Roadmap item").slice(0, 300),
    notes: [e.group ? "Part of: " + e.group : "", "Ascend HQ · " + d.id].filter(Boolean).join("\n"),
    status: e.status === "done" ? "completed" : "needsAction",
  };
  if (okDate(e.due)) b.due = e.due + "T00:00:00.000Z";
  return b;
}

async function callGoogle(ops: any[]) {
  const url = Deno.env.get("GSYNC_URL"), key = Deno.env.get("GSYNC_KEY");
  if (!url || !key) throw new Error("not_set_up");
  const r = await fetch(url, { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify({ key, ops }), redirect: "follow" });
  const t = await r.text();
  let o: any;
  try { o = JSON.parse(t); } catch { throw new Error("Google script answered with a page, not data (check the web app is deployed with access Anyone). HTTP " + r.status); }
  if (!o.ok) throw new Error(o.error === "bad key" ? "Google script key doesn't match GSYNC_KEY" : String(o.error || "Google script error"));
  return o.results as any[];
}

async function writeStatus(s: any) {
  await admin.from("ascend_docs").upsert({ path: STATUS_PATH, parent: "apps/cal/gsync", id: "status", data: { ...s, at: new Date().toISOString() }, updated_at: new Date().toISOString() });
}

async function syncOnce() {
  const today = todayNY();
  const { data: rows, error } = await admin.from("ascend_docs").select("path,id,data,updated_at").in("parent", ["apps/cal/events", "apps/roadmap/items"]);
  if (error) throw error;
  const { data: maps, error: me } = await admin.from("gsync_map").select("*");
  if (me) throw me;
  const map = new Map<string, any>((maps || []).map((m: any) => [m.path, m]));
  const docs = new Map<string, Doc>((rows || []).map((r: any) => [r.path, { path: r.path, id: r.id, data: r.data }]));

  // 1. Read the Roadmap list first: it gives task ids and anything ticked in Google.
  const [lst] = await callGoogle([{ op: "task.list" }]);
  if (!lst.ok) throw new Error("Couldn't read Google Tasks: " + lst.error);
  const gTasks = new Map<string, any>();
  for (const t of lst.items || []) { const m = /Ascend HQ · (rm-[\w-]+)/.exec(t.notes || ""); if (m && !gTasks.has(m[1])) gTasks.set(m[1], t); }

  const ops: any[] = [], meta: any[] = [];
  let pulled = 0;
  const mapUpserts: any[] = [], mapDeletes: string[] = [];
  const nowIso = new Date().toISOString();

  // 2. Roadmap items -> tasks (pull ticks first)
  for (const d of docs.values()) {
    if (!d.path.startsWith("apps/roadmap/items/")) continue;
    if (isHidden(d)) continue;
    let body = taskBody(d), h = await sha(JSON.stringify(body));
    const m = map.get(d.path), g = gTasks.get(d.id);
    const gid = (g && g.id) || (m && m.gid) || null;
    if (m && m.hash === h && g) {
      const gDone = g.status === "completed", hqDone = body.status === "completed";
      if (gDone !== hqDone) {
        // HQ hasn't changed since the last push, so Google changed: bring the tick into HQ.
        const nd = { ...d.data, status: gDone ? "done" : "todo", updatedAt: nowIso };
        if (gDone) nd.doneAt = nowIso; else delete nd.doneAt;
        await admin.from("ascend_docs").update({ data: nd, updated_at: nowIso }).eq("path", d.path);
        if (d.data.calId) {
          const cp = "apps/cal/events/" + d.data.calId, c = docs.get(cp);
          if (c) await admin.from("ascend_docs").update({ data: { ...c.data, status: gDone ? "done" : "set", updatedAt: nowIso }, updated_at: nowIso }).eq("path", cp);
        }
        d.data = nd; body = taskBody(d); h = await sha(JSON.stringify(body));
        mapUpserts.push({ path: d.path, kind: "task", gid: g.id, hash: h, updated_at: nowIso });
        pulled++;
      } else if (m.gid !== g.id) mapUpserts.push({ path: d.path, kind: "task", gid: g.id, hash: h, updated_at: nowIso });
      continue;
    }
    if (m && m.hash === h && !g) continue; // he deleted it in Google and HQ hasn't changed: leave it gone
    if (!m && !g && d.data?.status === "done") continue; // don't add old finished items
    ops.push({ op: "task.upsert", gid, body });
    meta.push({ path: d.path, kind: "task", hash: h });
  }
  // tasks to remove: synced before, now gone or hidden
  for (const m of map.values()) {
    if (m.kind !== "task") continue;
    const d = docs.get(m.path);
    if (d && !isHidden(d)) continue;
    if (m.gid) { ops.push({ op: "task.delete", gid: m.gid }); meta.push({ path: m.path, kind: "task", del: true }); }
    else mapDeletes.push(m.path);
  }

  // 3. Calendar events -> Google Calendar
  for (const d of docs.values()) {
    if (!d.path.startsWith("apps/cal/events/")) continue;
    const e = d.data || {};
    if (d.id.startsWith("roadmap-") || e.roadmap) continue; // Roadmap shows as tasks instead
    if (!okDate(e.date) || e.status === "canceled") continue;
    const m = map.get(d.path);
    const last = e.repeat ? (okDate(e.until) ? e.until : "9999-12-31") : e.date;
    if (!m && last < today) continue; // don't copy the past
    const body = eventBody(d), h = await sha(JSON.stringify(body));
    if (m && m.hash === h && m.gid) continue;
    ops.push({ op: "ev.upsert", gid: (m && m.gid) || null, body });
    meta.push({ path: d.path, kind: "event", hash: h });
  }
  for (const m of map.values()) {
    if (m.kind !== "event") continue;
    const d = docs.get(m.path);
    if (d && d.data?.status !== "canceled" && !d.id.startsWith("roadmap-")) continue;
    if (m.gid) { ops.push({ op: "ev.delete", gid: m.gid }); meta.push({ path: m.path, kind: "event", del: true }); }
    else mapDeletes.push(m.path);
  }

  // 4. Send in batches and record the Google ids
  const errors: string[] = [];
  let done = 0;
  for (let i = 0; i < ops.length; i += 40) {
    const res = await callGoogle(ops.slice(i, i + 40));
    res.forEach((r, j) => {
      const mt = meta[i + j];
      if (!r || !r.ok) { errors.push(mt.path.split("/").pop() + ": " + (r && r.error)); return; }
      done++;
      if (mt.del) mapDeletes.push(mt.path);
      else mapUpserts.push({ path: mt.path, kind: mt.kind, gid: r.gid, hash: mt.hash, updated_at: nowIso });
    });
  }
  if (mapUpserts.length) { const { error } = await admin.from("gsync_map").upsert(mapUpserts); if (error) errors.push("map: " + error.message); }
  if (mapDeletes.length) await admin.from("gsync_map").delete().in("path", mapDeletes);

  const counts = { events: 0, tasks: 0 };
  const { data: all } = await admin.from("gsync_map").select("kind");
  for (const r of all || []) (counts as any)[r.kind === "event" ? "events" : "tasks"]++;
  return { ok: errors.length === 0, changed: done, pulled, errors: errors.slice(0, 5), ...counts };
}

async function run(reason: string) {
  const { data: got } = await admin.rpc("gsync_try_lock");
  if (!got) return;
  for (let loop = 0; loop < 3; loop++) {
    try {
      const r = await syncOnce();
      await writeStatus({ ...r, state: r.ok ? "ok" : "partial", reason });
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      await writeStatus(msg === "not_set_up" ? { state: "not_set_up", reason } : { state: "error", error: msg.slice(0, 300), reason });
      break;
    } finally {
      // nothing
    }
    const { data: again } = await admin.rpc("gsync_unlock");
    if (!again) return;
    const { data: relock } = await admin.rpc("gsync_try_lock");
    if (!relock) return;
  }
  await admin.rpc("gsync_unlock");
}

async function allowed(req: Request) {
  const tok = req.headers.get("x-gsync-token");
  if (tok) {
    const { data } = await admin.from("gsync_state").select("ping_token").eq("id", 1).single();
    if (data && data.ping_token === tok) return true;
  }
  const auth = req.headers.get("authorization") || "";
  const jwt = auth.replace(/^Bearer\s+/i, "");
  if (!jwt) return false;
  const { data: u } = await admin.auth.getUser(jwt);
  if (!u?.user) return false;
  const { data: o } = await admin.from("ascend_owners").select("uid").eq("uid", u.user.id).maybeSingle();
  return !!o;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!(await allowed(req))) return json({ error: "not allowed" }, 401);
  let body: any = {};
  try { body = await req.json(); } catch {}
  const reason = String(body.action || "ping").slice(0, 20);
  if (reason === "ping") await new Promise((r) => setTimeout(r, 1500)); // let a burst of saves land first
  // @ts-ignore EdgeRuntime is provided by Supabase
  if (typeof EdgeRuntime !== "undefined" && reason !== "sync") EdgeRuntime.waitUntil(run(reason));
  else await run(reason);
  return json({ ok: true });
});
