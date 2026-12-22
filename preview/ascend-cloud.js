/* Ascend HQ cloud adapter.
   The app was written for Claude's artifact runtime, which exposes window.claude.use(name).
   Off Claude, this file provides the same window.claude.use() on top of Supabase:
   db (Firestore-style docs), sample (Claude via a Supabase edge function), mcp (athletedata
   via a Supabase edge function), dictation (browser speech recognition), downloads, user.
   tts resolves null, so the app uses the phone's own voice.
   Nothing here is secret: the publishable key only works with Row Level Security,
   which lets the approved owner account alone read or write. */
(function () {
  "use strict";
  if (window.claude && window.claude.use) return; // running inside Claude: leave the real runtime alone

  const ADAPTER = "28";
  // Demo mode (?demo): made-up sample data held in memory only, for screenshots. Nothing is read from or written to Supabase.
  const DEMO = (() => { try { if (new URLSearchParams(location.search).has("demo")) sessionStorage.setItem("asc.demo", "1"); return sessionStorage.getItem("asc.demo") === "1"; } catch (e) { return false; } })();
  window.__ascDemo = DEMO;
  const CFG = {
    url: "https://sydpdrhkvwrztadrvirp.supabase.co",
    key: "sb_publishable_l-GkeoKCHpkqoQ1dTjQ00Q_ZJrM3J88",
    table: "ascend_docs",
    ai: "https://sydpdrhkvwrztadrvirp.supabase.co/functions/v1/ascend-ai",
    mcp: "https://sydpdrhkvwrztadrvirp.supabase.co/functions/v1/ascend-mcp",
  };

  // Breadcrumbs for launches that go wrong before sign-in. No personal data: stage names only.
  const SA = !!(window.navigator.standalone || (window.matchMedia && matchMedia("(display-mode: standalone)").matches));
  const T0 = Date.now();
  const crumb = (stage, extra) => {
    if (DEMO) return;
    try {
      const q = new URLSearchParams({ a: ADAPTER, sa: SA ? "1" : "0", t: String(Date.now() - T0), s: stage, ...(extra || {}) });
      fetch(CFG.url + "/functions/v1/ascend-diag?" + q, { method: "POST", keepalive: true, headers: { "content-type": "text/plain" }, body: "" }).catch(() => {});
    } catch (e) {}
  };
  window.__ascCrumb = crumb;
  window.addEventListener("error", (e) => crumb("error", { m: String(e.message).slice(0, 200), f: String(e.filename || "").split("/").pop(), l: e.lineno, c: e.colno, st: String((e.error && e.error.stack) || "").split("\n").slice(0, 4).join(" | ").slice(0, 400) }));
  window.addEventListener("unhandledrejection", (e) => crumb("rejection", { m: String((e.reason && (e.reason.message || e.reason.code)) || e.reason).slice(0, 200) }));
  crumb("start");

  const sb = window.supabase.createClient(CFG.url, CFG.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  window.__ascSupabase = sb;

  /* ---------------- sign-in gate ---------------- */
  let session = null;
  let readyResolve;
  const ready = new Promise((r) => (readyResolve = r)); // resolves once signed in, approved and loaded

  const CSS = `html.asc-gated body>*:not(#asc-gate){display:none!important}
html.asc-gated,html.asc-gated body{background:#262624!important}
#asc-gate::backdrop{background:#262624}
#asc-gate{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0;box-sizing:border-box;z-index:2147483647;background:#262624;color:#f5f5f7;display:flex;align-items:center;justify-content:center;font:16px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;padding:24px}
#asc-gate .box{width:100%;max-width:360px}
#asc-gate h1{font-size:28px;margin:0 0 4px;letter-spacing:-.02em}
#asc-gate p{color:#9d9c98;margin:0 0 20px}
#asc-gate input{display:block;width:100%;box-sizing:border-box;margin:0 0 10px;padding:14px;border-radius:12px;border:1px solid #444442;background:#333331;color:#f5f5f7;font:inherit}
#asc-gate button{width:100%;padding:14px;border:0;border-radius:12px;background:#19e68c;color:#000;font:600 16px/1 inherit;font-family:inherit;cursor:pointer;margin-top:4px}
#asc-gate button.ghost{background:transparent;color:#9d9c98;border:1px solid #444442}
#asc-gate .msg{min-height:22px;color:#ffb547;font-size:14px;margin:8px 0 0}`;

  function gate(mode, note) {
    let g = document.getElementById("asc-gate");
    if (!g) {
      const st = document.createElement("style");
      st.textContent = CSS;
      document.head.appendChild(st);
      g = document.createElement("dialog"); // a modal dialog sits in the top layer, above anything the app draws
      g.id = "asc-gate";
      g.addEventListener("cancel", (e) => e.preventDefault());
      // Mount on <html>, not <body>: one of the app's looks hides every unknown child of <body>.
      document.documentElement.appendChild(g);
      try { g.showModal(); } catch (e) { g.setAttribute("open", ""); }
      document.documentElement.classList.add("asc-gated");
      setTimeout(() => {
        try {
          const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
          crumb("gate-check", { top: hit && hit.closest && hit.closest("#asc-gate") ? "1" : "0", tag: hit ? hit.tagName + "#" + (hit.id || "") : "none" });
        } catch (e) {}
      }, 1500);
    }
    const box = document.createElement("div");
    box.className = "box";
    const h = document.createElement("h1");
    h.textContent = "Ascend HQ";
    const p = document.createElement("p");
    const msg = document.createElement("div");
    msg.className = "msg";
    box.append(h, p);
    if (mode === "loading") {
      p.textContent = note || "Loading your data…";
    } else if (mode === "pending") {
      p.textContent = "Signed in. This account still needs to be approved as the owner before your data loads.";
      const out = document.createElement("button");
      out.className = "ghost";
      out.textContent = "Sign out";
      out.addEventListener("click", () => sb.auth.signOut().then(() => location.reload()));
      box.append(out);
    } else {
      p.textContent = note || "Sign in to load your data.";
      const em = document.createElement("input");
      em.type = "email";
      em.autocomplete = "email";
      em.placeholder = "Email";
      const pw = document.createElement("input");
      pw.type = "password";
      pw.autocomplete = "current-password";
      pw.placeholder = "Password";
      const go = document.createElement("button");
      go.textContent = "Sign in";
      const make = document.createElement("button");
      make.className = "ghost";
      make.textContent = "Create account";
      const run = async (fn) => {
        msg.textContent = "";
        go.disabled = make.disabled = true;
        try {
          const { data, error } = await fn({ email: em.value.trim(), password: pw.value });
          if (error) throw error;
          if (!data.session) msg.textContent = "Check your email to confirm, then sign in here.";
        } catch (e) {
          msg.textContent = (e && e.message) || "Couldn't sign in.";
        } finally {
          go.disabled = make.disabled = false;
        }
      };
      go.addEventListener("click", () => run((c) => sb.auth.signInWithPassword(c)));
      pw.addEventListener("keydown", (e) => { if (e.key === "Enter") go.click(); });
      make.addEventListener("click", () => run((c) => sb.auth.signUp({ ...c, options: { emailRedirectTo: location.origin + location.pathname } })));
      box.append(em, pw, go, make, msg);
    }
    g.replaceChildren(box);
    crumb("gate", { mode });
    if (!gateGuard) gateGuard = setInterval(() => {
      const el = document.getElementById("asc-gate");
      if (!el) { clearInterval(gateGuard); gateGuard = null; return; }
      if (!el.isConnected) { document.documentElement.appendChild(el); try { el.showModal(); } catch (e) {} crumb("gate-reattached"); }
    }, 1000);
  }
  let gateGuard = null;
  function ungate() {
    const g = document.getElementById("asc-gate");
    if (gateGuard) { clearInterval(gateGuard); gateGuard = null; }
    document.documentElement.classList.remove("asc-gated");
    if (g) { try { g.close(); } catch (e) {} g.remove(); }
  }
  const whenBody = (f) => (document.body ? f() : document.addEventListener("DOMContentLoaded", f, { once: true }));

  /* ---------------- local cache of every document ---------------- */
  const cache = new Map(); // path -> { data (frozen), snap }
  const docSubs = new Map(); // path -> Set<listener>
  const colSubs = new Map(); // parent -> Set<query listener>

  const deepFreeze = (o) => {
    if (o && typeof o === "object" && !Object.isFrozen(o)) {
      Object.freeze(o);
      for (const k of Object.keys(o)) deepFreeze(o[k]);
    }
    return o;
  };
  const canon = (v) => Array.isArray(v) ? "[" + v.map(canon).join(",") + "]"
    : v && typeof v === "object" ? "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}"
    : JSON.stringify(v);
  const META = Object.freeze({ fromCache: false, hasPendingWrites: false });
  const segs = (p) => String(p).split("/");
  const lastSeg = (p) => segs(p).pop();
  const parentOf = (p) => segs(p).slice(0, -1).join("/");
  const SEG = /^[A-Za-z0-9_\-.~:@+]+$/;
  function checkPath(p, wantEven) {
    if (typeof p !== "string" || !p) throw new TypeError("db path must be a non-empty string");
    const s = segs(p);
    for (const x of s) if (!SEG.test(x) || x === "." || x === "..") throw new TypeError("bad db path segment in " + p);
    if ((s.length % 2 === 0) !== wantEven)
      throw new TypeError((wantEven ? "document" : "collection") + " path needs an " + (wantEven ? "even" : "odd") + " segment count: " + p);
  }
  function snapOf(path) {
    const e = cache.get(path);
    if (e) return e.snap;
    return Object.freeze({ id: lastSeg(path), exists: false, data: () => undefined, metadata: META });
  }
  function put(path, data) {
    const frozen = deepFreeze(data);
    const snap = Object.freeze({ id: lastSeg(path), exists: true, data: () => frozen, metadata: META });
    cache.set(path, { data: frozen, snap, json: canon(data) });
  }
  const pendingNotify = new Set();
  let notifyQueued = false;
  function touch(path) {
    pendingNotify.add(path);
    if (!notifyQueued) {
      notifyQueued = true;
      setTimeout(flush, 0);
    }
  }
  function flush() {
    notifyQueued = false;
    const paths = [...pendingNotify];
    pendingNotify.clear();
    const parents = new Set();
    for (const p of paths) {
      parents.add(parentOf(p));
      const subs = docSubs.get(p);
      if (subs) for (const l of [...subs]) l.fire();
    }
    for (const par of parents) {
      const subs = colSubs.get(par);
      if (subs) for (const l of [...subs]) l.fire();
    }
  }
  function applyRemote(path, data) {
    const cur = cache.get(path);
    if (data === null) {
      if (!cur) return;
      cache.delete(path);
    } else {
      if (cur && cur.json === canon(data)) return;
      put(path, data);
    }
    touch(path);
  }

  /* ---------------- talking to Supabase ---------------- */
  async function loadAll() {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(CFG.table).select("path,data").order("path").range(from, from + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) break;
    }
    return rows;
  }
  async function resync() {
    try {
      const rows = await loadAll();
      const seen = new Set();
      for (const r of rows) { seen.add(r.path); applyRemote(r.path, r.data); }
      for (const p of [...cache.keys()]) if (!seen.has(p)) applyRemote(p, null);
    } catch (e) { console.warn("[ascend] resync failed", e); }
  }
  let channel = null, subscribedOnce = false;
  function listen() {
    channel = sb
      .channel("ascend-docs")
      .on("postgres_changes", { event: "*", schema: "public", table: CFG.table }, (ev) => {
        if (ev.eventType === "DELETE") { if (ev.old && ev.old.path) applyRemote(ev.old.path, null); }
        else if (ev.new && ev.new.path) applyRemote(ev.new.path, ev.new.data);
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") { if (subscribedOnce) resync(); subscribedOnce = true; }
      });
    let hiddenAt = 0;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 60000) resync();
    });
  }
  const dbErr = (code, message) => ({ code, message });
  async function remoteSet(path, data) {
    if (DEMO) return;
    const { error } = await sb.from(CFG.table).upsert({ path, parent: parentOf(path), id: lastSeg(path), data, updated_at: new Date().toISOString() });
    if (error) throw dbErr(/quota|size/i.test(error.message) ? "quota_exceeded" : "unavailable", error.message);
  }
  async function remoteDelete(path) {
    if (DEMO) return;
    const { error } = await sb.from(CFG.table).delete().eq("path", path);
    if (error) throw dbErr("unavailable", error.message);
  }
  // One write at a time per document, in order.
  const chains = new Map();
  function serial(path, fn) {
    const prev = chains.get(path) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    chains.set(path, next);
    next.finally(() => { if (chains.get(path) === next) chains.delete(path); }).catch(() => {});
    return next;
  }
  const plain = (o) => JSON.parse(JSON.stringify(o));
  const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
  function merge(base, patch) {
    const out = { ...base };
    for (const [k, v] of Object.entries(patch)) out[k] = isObj(v) && isObj(out[k]) ? merge(out[k], v) : v;
    return out;
  }
  async function writeLocal(path, next) {
    const before = cache.get(path);
    if (next === null) cache.delete(path); else put(path, next);
    touch(path);
    try {
      await serial(path, () => (next === null ? remoteDelete(path) : remoteSet(path, next)));
    } catch (e) {
      // put things back the way the server has them
      if (before) cache.set(path, before); else cache.delete(path);
      touch(path);
      console.error("[ascend] save failed", path, e);
      throw e && e.code ? e : dbErr("unavailable", String((e && e.message) || e));
    }
  }

  /* ---------------- Firestore-style API ---------------- */
  const newId = () => {
    const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const b = crypto.getRandomValues(new Uint8Array(20));
    return Array.from(b, (x) => a[x % 62]).join("");
  };

  function docRef(path) {
    checkPath(path, true);
    return {
      id: lastSeg(path),
      path,
      get: async () => snapOf(path),
      set: async (data) => {
        if (!isObj(data)) throw dbErr("invalid_argument", "set() needs an object");
        await writeLocal(path, plain(data));
      },
      update: async (data) => {
        if (!isObj(data)) throw dbErr("invalid_argument", "update() needs an object");
        const cur = cache.get(path);
        if (!cur) throw dbErr("invalid_argument", "update() on a document that does not exist: " + path);
        await writeLocal(path, merge(plain(cur.data), plain(data)));
      },
      delete: async () => { if (cache.has(path)) await writeLocal(path, null); },
      acquire: async (o) => ({ acquired: true, version: 1, expiresAt: new Date(Date.now() + ((o && o.ttlMs) || 30000)).toISOString(), holder: o && o.holder }),
      onSnapshot(next, error) {
        let last, live = true;
        const l = { fire() { if (!live) return; const s = snapOf(path); if (s === last) return; last = s; try { next(s); } catch (e) { console.error(e); } } };
        let set = docSubs.get(path);
        if (!set) docSubs.set(path, (set = new Set()));
        set.add(l);
        setTimeout(() => l.fire(), 0);
        return () => { live = false; set.delete(l); };
      },
      collection: (sub) => colRef(path + "/" + sub),
    };
  }

  const OPS = {
    "==": (a, b) => JSON.stringify(a) === JSON.stringify(b),
    "!=": (a, b) => JSON.stringify(a) !== JSON.stringify(b),
    "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b,
    in: (a, b) => Array.isArray(b) && b.some((x) => JSON.stringify(x) === JSON.stringify(a)),
    "not-in": (a, b) => Array.isArray(b) && !b.some((x) => JSON.stringify(x) === JSON.stringify(a)),
    "array-contains": (a, b) => Array.isArray(a) && a.some((x) => JSON.stringify(x) === JSON.stringify(b)),
  };
  function query(path, q) {
    const run = () => {
      const pre = path + "/";
      let docs = [];
      for (const [p, e] of cache) if (p.startsWith(pre) && p.indexOf("/", pre.length) === -1) docs.push(e.snap);
      for (const [f, op, v] of q.where) docs = docs.filter((s) => { const d = s.data(); return d && f in d && OPS[op](d[f], v); });
      if (q.order) {
        const [f, dir] = q.order, m = dir === "desc" ? -1 : 1;
        docs.sort((x, y) => {
          const a = x.data()[f], b = y.data()[f];
          if (a === undefined && b === undefined) return x.id < y.id ? -1 : 1;
          if (a === undefined) return 1;
          if (b === undefined) return -1;
          return a < b ? -m : a > b ? m : x.id < y.id ? -1 : 1;
        });
      } else docs.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
      if (q.limit) docs = docs.slice(0, q.limit);
      return docs;
    };
    const mkSnap = (docs, prev) => {
      const changes = [];
      const prevIdx = new Map((prev || []).map((s, i) => [s.id, i]));
      docs.forEach((s, i) => {
        if (!prevIdx.has(s.id)) changes.push({ type: "added", doc: s, oldIndex: -1, newIndex: i });
        else if (prev[prevIdx.get(s.id)] !== s) changes.push({ type: "modified", doc: s, oldIndex: prevIdx.get(s.id), newIndex: i });
      });
      const now = new Set(docs.map((s) => s.id));
      (prev || []).forEach((s, i) => { if (!now.has(s.id)) changes.push({ type: "removed", doc: s, oldIndex: i, newIndex: -1 }); });
      return Object.freeze({ docs, size: docs.length, empty: !docs.length, docChanges: () => changes, metadata: META });
    };
    const api = {
      where: (f, op, v) => { if (!OPS[op]) throw dbErr("invalid_argument", "unknown operator " + op); return query(path, { ...q, where: [...q.where, [f, op, v]] }); },
      orderBy: (f, dir) => query(path, { ...q, order: [f, dir || "asc"] }),
      limit: (n) => query(path, { ...q, limit: n }),
      get: async () => mkSnap(run(), null),
      onSnapshot(next, error) {
        let prev = null, live = true;
        const l = {
          fire() {
            if (!live) return;
            const docs = run();
            if (prev && docs.length === prev.length && docs.every((s, i) => s === prev[i])) return;
            const snap = mkSnap(docs, prev);
            prev = docs;
            try { next(snap); } catch (e) { console.error(e); }
          },
        };
        let set = colSubs.get(path);
        if (!set) colSubs.set(path, (set = new Set()));
        set.add(l);
        setTimeout(() => l.fire(), 0);
        return () => { live = false; set.delete(l); };
      },
    };
    return api;
  }
  function colRef(path) {
    checkPath(path, false);
    const base = query(path, { where: [], order: null, limit: 0 });
    return Object.assign(base, {
      path,
      doc: (id) => docRef(path + "/" + (id || newId())),
      add: async (data) => { const r = docRef(path + "/" + newId()); await r.set(data); return r; },
    });
  }
  const DB = Object.freeze({ doc: docRef, collection: colRef });

  /* ---------------- sample: Claude through the ascend-ai edge function ---------------- */
  async function toImage(blob) {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, Math.sqrt(1200000 / (bmp.width * bmp.height)));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const url = c.toDataURL("image/jpeg", 0.85);
    return { media_type: "image/jpeg", data: url.slice(url.indexOf(",") + 1) };
  }
  function parseJson(text) {
    const t = String(text).trim();
    try { return JSON.parse(t); } catch (e) {}
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) { try { return JSON.parse(fence[1]); } catch (e) {} }
    const a = t.search(/[[{]/), b = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
    if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e) {} }
    throw { code: "invalid_json", message: "reply held no JSON", text: t };
  }
  async function ask(input, opts, asJson) {
    opts = opts || {};
    if (opts.signal && opts.signal.aborted) throw { code: "cancelled", message: "aborted" };
    let images = [];
    if (opts.images) {
      const list = opts.images instanceof Blob ? [opts.images] : Array.from(opts.images);
      images = await Promise.all(list.slice(0, 4).map(toImage));
    }
    const { data: s } = await sb.auth.getSession();
    if (!s.session) throw { code: "session_expired", message: "signed out" };
    let res;
    try {
      res = await fetch(CFG.ai, {
        method: "POST",
        signal: opts.signal,
        headers: { "content-type": "application/json", apikey: CFG.key, authorization: "Bearer " + s.session.access_token },
        body: JSON.stringify({ input, modelTier: opts.modelTier || "default", images, json: !!asJson }),
      });
    } catch (e) {
      if (opts.signal && opts.signal.aborted) throw { code: "cancelled", message: "aborted" };
      throw { code: "upstream_error", message: String(e) };
    }
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw { code: out.code || "upstream_error", message: out.message || "HTTP " + res.status };
    if (typeof opts.onText === "function") { try { opts.onText({ text: out.text, delta: out.text }); } catch (e) { console.error(e); } }
    return out;
  }
  const sample = async (input, opts) => {
    const out = await ask(input, opts, false);
    return { text: out.text, truncated: !!out.truncated, modelTierApplied: out.modelTier || "default" };
  };
  sample.json = async (input, opts) => parseJson((await ask(input, opts, true)).text);
  sample.limits = async () => ({
    maxPromptBytes: 262144,
    images: { maxCount: 4, maxInputBytes: 20000000, mediaTypes: ["image/jpeg", "image/png", "image/webp", "image/gif"] },
    modelTiers: ["default", "complex", "quick"],
  });

  /* ---------------- mcp: athletedata through the ascend-mcp edge function ---------------- */
  const mcpCache = new Map(); // key -> { at, value } or { at, pending }
  const LS = "asc.mcp.";
  const mcpKey = (server, tool, args) => server + "|" + tool + "|" + canon(args || {});
  function lsGet(k) { try { const v = localStorage.getItem(LS + k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function lsPut(k, v) { try { localStorage.setItem(LS + k, JSON.stringify(v)); } catch (e) { /* storage full: memory cache still works */ } }
  async function mcpFetch(server, tool, args, signal) {
    const { data: s } = await sb.auth.getSession();
    if (!s.session) throw { code: "needs_reauth", message: "signed out" };
    let res;
    try {
      res = await fetch(CFG.mcp, {
        method: "POST", signal,
        headers: { "content-type": "application/json", apikey: CFG.key, authorization: "Bearer " + s.session.access_token },
        body: JSON.stringify({ server, tool, args: args || {} }),
      });
    } catch (e) { throw { code: "unavailable", message: String(e) }; }
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { crumb("mcp-fail", { tool, code: out.code, st: res.status }); throw { code: out.code || "unavailable", message: out.message || "HTTP " + res.status }; }
    return Object.freeze({ payload: deepFreeze(out.payload), text: out.text || "" });
  }
  const mcp = Object.freeze({
    callTool: async (server, tool, args, opts) => {
      const k = mcpKey(server, tool, args);
      const c = opts && opts.cache;
      if (c === false) return mcpFetch(server, tool, args, opts && opts.signal);
      const stale = (c && typeof c === "object" && typeof c.staleTime === "number") ? c.staleTime : 15 * 60e3;
      const keep = (c && typeof c === "object" && c.gcTime) || 864e5;
      if (!(c && c.refresh)) {
        const m = mcpCache.get(k) || (() => { const v = lsGet(k); if (v) mcpCache.set(k, v); return v; })();
        if (m && m.pending) return m.pending;
        if (m && m.value && Date.now() - m.at < stale) return m.value;
      }
      const pending = mcpFetch(server, tool, args, opts && opts.signal).then((value) => {
        const e = { at: Date.now(), value };
        mcpCache.set(k, e);
        if (keep > stale) lsPut(k, e);
        return value;
      }, (err) => {
        mcpCache.delete(k);
        const old = lsGet(k); // offline or Garmin down: fall back to the last good answer
        if (old && old.value && Date.now() - old.at < keep && err.code === "unavailable") return Object.freeze({ ...old.value });
        throw err;
      });
      mcpCache.set(k, { pending });
      return pending;
    },
    invalidate: async (server, tool) => {
      const pre = server + "|" + (tool ? tool + "|" : "");
      for (const k of [...mcpCache.keys()]) if (k.startsWith(pre)) mcpCache.delete(k);
      try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith(LS + pre)) localStorage.removeItem(k); } } catch (e) {}
    },
  });

  /* ---------------- dictation: the browser's own speech recognition ---------------- */
  function makeDictation() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return null;
    const L = { state: new Set(), partial: new Set(), final: new Set() };
    const emit = (k, v) => L[k].forEach((f) => { try { f(v); } catch (e) { console.error(e); } });
    const on = (k) => (f) => { L[k].add(f); return () => L[k].delete(f); };
    let rec = null;
    return {
      start: () => new Promise((resolve, reject) => {
        if (rec) { try { rec.abort(); } catch (e) {} }
        rec = new SR();
        rec.lang = navigator.language || "en-US";
        rec.interimResults = true;
        rec.continuous = true;
        let started = false;
        rec.onstart = () => { started = true; emit("state", { state: "listening" }); resolve(); };
        rec.onresult = (ev) => {
          let interim = "";
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const r = ev.results[i];
            if (r.isFinal) emit("final", { text: r[0].transcript });
            else interim += r[0].transcript;
          }
          if (interim) emit("partial", { text: interim });
        };
        rec.onerror = (ev) => {
          const code = ev.error === "not-allowed" || ev.error === "service-not-allowed" ? "not_granted" : "unavailable";
          if (!started) reject({ code, message: code });
        };
        rec.onend = () => { rec = null; emit("state", { state: "idle" }); };
        try { rec.start(); } catch (e) { reject({ code: "unavailable", message: String(e) }); }
      }),
      stop: async () => { if (rec) rec.stop(); },
      onState: on("state"),
      onPartial: on("partial"),
      onFinal: on("final"),
    };
  }

  /* ---------------- the window.claude stand-in ---------------- */
  const dictation = makeDictation();
  const downloads = Object.freeze({
    save: async ({ filename, data, mimeType }) => {
      const blob = data instanceof Blob ? data : new Blob([data], { type: mimeType || "application/octet-stream" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename || "download";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    },
  });
  const user = Object.freeze({
    id: async () => (session ? session.user.id : null),
    isOwner: async () => true,
    canEdit: async () => true,
    can: async () => true,
  });
  const caps = {
    db: () => ready.then(() => DB),
    sample: () => ready.then(() => sample),
    dictation: () => Promise.resolve(dictation),
    downloads: () => Promise.resolve(downloads),
    user: () => ready.then(() => user),
    mcp: () => ready.then(() => mcp),
  };
  window.claude = Object.freeze({ use: (name) => { if (name === "mcp") crumb("use-mcp"); return caps[name] ? caps[name]() : Promise.resolve(null); } });

  /* ---------------- first run: import the backup taken from Claude ---------------- */
  function importGate() {
    return new Promise((resolve) => {
      whenBody(() => {
        gate("loading", "One-time step: pick the backup file (claude-db-backup-….json) to load your data.");
        const box = document.querySelector("#asc-gate .box");
        const file = document.createElement("input");
        file.type = "file";
        file.accept = ".json,application/json";
        const msg = document.createElement("div");
        msg.className = "msg";
        const skip = document.createElement("button");
        skip.className = "ghost";
        skip.textContent = "Skip and start empty";
        skip.addEventListener("click", () => resolve());
        file.addEventListener("change", async () => {
          try {
            const rows = JSON.parse(await file.files[0].text());
            if (!Array.isArray(rows)) throw new Error("That file isn't an Ascend backup.");
            const clean = rows.filter((r) => r && typeof r.path === "string" && r.data && typeof r.data === "object").map((r) => ({
              path: r.path, parent: parentOf(r.path), id: lastSeg(r.path), data: r.data, updated_at: r.updated_at || new Date().toISOString(),
            }));
            for (let i = 0; i < clean.length; i += 200) {
              msg.textContent = "Importing " + Math.min(i + 200, clean.length) + " of " + clean.length + "…";
              const { error } = await sb.from(CFG.table).upsert(clean.slice(i, i + 200));
              if (error) throw error;
            }
            msg.textContent = "Imported " + clean.length + " records.";
            resolve();
          } catch (e) {
            msg.textContent = (e && e.message) || "Import failed.";
          }
        });
        box.append(file, skip, msg);
      });
    });
  }

  /* ---------------- boot ---------------- */
  let booted = false, booting = false;
  async function boot(s) {
    session = s;
    if (!s) { whenBody(() => gate("signin")); return; }
    if (booted || booting) return;
    booting = true;
    try { await bootIn(); } finally { booting = false; }
  }
  async function bootIn() {
    whenBody(() => gate("loading"));
    const { data: owner, error } = await sb.rpc("ascend_is_owner");
    if (error || !owner) { whenBody(() => gate("pending")); return; }
    booted = true;
    try {
      let rows = await loadAll();
      if (!rows.length || new URLSearchParams(location.search).has("import")) {
        await importGate();
        rows = await loadAll();
      }
      for (const r of rows) put(r.path, r.data);
    } catch (e) {
      booted = false;
      whenBody(() => gate("signin", "Couldn't load your data. Check your connection and sign in again."));
      return;
    }
    listen();
    whenBody(ungate);
    readyResolve();
    crumb("ready");
    // A small heartbeat so problems on a device can be diagnosed from Supabase.
    try {
      const dev = (localStorage.getItem("asc.dev") || (() => { const d = newId().slice(0, 8); localStorage.setItem("asc.dev", d); return d; })());
      sb.from(CFG.table).upsert({ path: "diag/" + dev, parent: "diag", id: dev, data: {
        adapter: ADAPTER, at: new Date().toISOString(), ua: navigator.userAgent.slice(0, 160),
        standalone: !!(window.navigator.standalone || (window.matchMedia && matchMedia("(display-mode: standalone)").matches)),
      } }).then(() => {}, () => {});
    } catch (e) {}
  }
  // Stay current: a home-screen app can sit in memory for days, so check for a newer build
  // on launch and whenever it comes back to the foreground, and reload once if there is one.
  async function checkUpdate() {
    try {
      const r = await fetch("version.json?t=" + Date.now(), { cache: "no-store" });
      const v = (await r.json()).v;
      if (v && String(v) !== ADAPTER && sessionStorage.getItem("asc.upd") !== String(v)) {
        sessionStorage.setItem("asc.upd", String(v));
        location.replace(location.pathname + "?v=" + v + location.hash);
      }
    } catch (e) { /* offline: try again next time */ }
  }
  checkUpdate();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkUpdate(); });
  if (DEMO) {
    fetch("demo-seed.json?t=" + Date.now(), { cache: "no-store" }).then((r) => r.json()).then((rows) => {
      // Sample dates are written as "@+3" (days from today), so the preview always looks current.
      const iso = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
      const fix = (v) => typeof v === "string" ? v.replace(/@ym\b/g, () => iso(0).slice(0, 7)).replace(/@([+-]\d+)/g, (m, n) => iso(+n)) : Array.isArray(v) ? v.map(fix) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x)])) : v;
      for (const row of rows) put(fix(row.path), fix(row.data));
      session = { user: { id: "demo" }, access_token: "" };
      booted = true;
      whenBody(ungate);
      readyResolve();
    });
    return;
  }
  if (new URLSearchParams(location.search).has("signout")) sb.auth.signOut().then(() => location.replace(location.pathname));
  sb.auth.onAuthStateChange((event, s) => {
    crumb("auth", { ev: event, has: !!s });
    if (event === "SIGNED_OUT") { session = null; if (booted) location.reload(); else whenBody(() => gate("signin")); }
    else if (s && (event === "SIGNED_IN" || event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED")) { session = s; setTimeout(() => boot(s), 0); }
    else if (event === "INITIAL_SESSION" && !s) boot(null);
  });
})();
