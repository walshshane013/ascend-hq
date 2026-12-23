/* Ascend assistant panel (Launch 1, items 1-7, 9, 46-48). One assistant for typing and talking, on every tab.
   It docks above the bottom bar instead of covering the screen, shrinks to a one-line strip, and closes to a button,
   so you can keep using the app while you talk. The thinking and every change to HQ happen in the ascend-assist edge
   function; this file shows the chat, listens, speaks, and lists rundowns, reminders, changes and this month's cost.
   Listening: the phone's own speech recognition where the page can use it; otherwise the keyboard's mic (iPhone home-screen
   apps). Speaking: the phone's own voice. */
(function () {
  "use strict";
  const sb = window.__ascSupabase;
  const DEMO = !!window.__ascDemo;
  const FN = "https://sydpdrhkvwrztadrvirp.supabase.co/functions/v1/ascend-assist";
  const KEY = "asc.assist.v1", IDLE_MS = 45 * 60 * 1000;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const STANDALONE = navigator.standalone === true || !!(window.matchMedia && matchMedia("(display-mode: standalone)").matches);
  const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const LIVE_OK = !!SR && !(IOS && STANDALONE); // iPhone home-screen apps refuse live speech recognition
  const LS = { get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const ymNow = () => new Date().toLocaleDateString("en-CA").slice(0, 7);
  const money = (n) => "$" + (Number(n) || 0).toFixed(Number(n) >= 10 ? 0 : 2);
  const RUNDOWNS = {
    morning: { name: "Morning rundown", phrases: ["morning rundown", "start my day"], when: "Weekday mornings", steps: ["Today's calendar, in order, with anything that needs prep", "Today's 3 goals (apps/hq/goals/<today>): read them, or ask for 3 and save them", "OCI follow-ups due today or late, hottest first", "COIs due a touch, Push first", "Reminders due today", "Roadmap items due this week", "Today's training from the plan", "Anything else on his mind"] },
    monday: { name: "Monday rundown", phrases: ["monday rundown", "week ahead"], when: "Monday mornings", steps: ["This week's meetings, by day", "OCI follow-ups due this week", "Push COIs due a touch this week", "LinkedIn: the post planned for this week (usually Tuesday), and whether its draft is ready", "Seminar tasks due this week, with owners", "Last week's Pod numbers (apps/pod/days, Monday to Friday totals) against his goals", "Roadmap items due this week"] },
    eod: { name: "End of day", phrases: ["end of day", "wrap up my day"], when: "Evenings", steps: ["What got done today: tick off goals, roadmap items and OCI moves he names", "Today's Pod numbers: ask for dials, new names, meetings, intros and posts, and log them on apps/pod/days/<today>", "Who he talked to: log COI touches, referrals and intros, with a thank-you follow-up where one is owed", "OCI case updates: status, next move and date", "Training notes from today's session", "Anything to remind him about tomorrow"] },
    "coi-walk": { name: "COI Roster Walk", phrases: ["coi roster walk", "roster walk"], when: "When you have time, like in the car", steps: ["Go person by person through apps/ascend/people: Push first, then Grow, Hold, Next chance, Demote and Not set; skip anyone already in apps/hq/walks/coi done", "For each person, say their name and what's missing: who they serve, location, notes, profession, last touch", "Save what he says on that person (merge), add it to their memory, then mark them done in apps/hq/walks/coi", "He can say skip, back, or stop at any time; when stopped, say how many are left"] },
    "oci-walk": { name: "OCI Case Walk", phrases: ["oci case walk", "case walk"], when: "Weekly", steps: ["Go client by client through open OCI cases (not Placed/Paid or Lost), hottest first; skip any already in apps/hq/walks/oci done", "If the client has no name, ask for their first name and last initial and save it as name on every case of theirs", "Confirm status, the next move, the next date and who it's waiting on; save, and set lastTouch to today", "Mark the client done in apps/hq/walks/oci, then move to the next; he can say skip or stop"] },
    "date-sweep": { name: "Date sweep", phrases: ["date sweep"], when: "When the roadmap has undated items", steps: ["Go one at a time through visible roadmap items with no due date that aren't done and have no sweptAt", "Offer: this week (Friday), next week (Friday), end of month, end of quarter, a date he names, or no date", "With a date, save due, quarter and theme and create the item's calendar event (roadmap rules); with no date, set sweptAt to now"] },
  };
  const ORDER = ["morning", "monday", "eod", "coi-walk", "oci-walk", "date-sweep"];
  const crumb = (stage, extra) => { try { window.__ascCrumb && window.__ascCrumb("assist_" + stage, extra); } catch (e) {} };

  /* ---------------- markup ---------------- */
  const css = `#asx{position:fixed;left:max(8px,env(safe-area-inset-left));right:max(8px,env(safe-area-inset-right));bottom:calc(var(--abh,62px) + 8px);z-index:16;display:none;flex-direction:column;
  max-width:720px;margin:0 auto;background:rgba(var(--y30302e,48,48,46),.97);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);border:1px solid var(--x4a4a48,#4a4a48);border-radius:18px;box-shadow:0 10px 30px rgba(0,0,0,.5);
  color:var(--xf5f5f7,#f5f5f7);font:15px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;overflow:hidden}
#asx.on{display:flex}#asx.full{height:min(52vh,520px);height:min(52dvh,520px)}
#asx button{font:inherit;color:inherit;background:none;border:0;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
#asx .hd{display:flex;align-items:center;gap:6px;padding:6px 6px 6px 12px;min-height:44px;border-bottom:1px solid var(--x444442,#444442)}
#asx:not(.full) .hd,#asx:not(.full) .bd,#asx:not(.full) .chips{display:none}
#asx .hd b{font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:var(--x9d9c98,#9d9c98);margin-right:auto}
#asx .hd .cost{font-size:12px;color:var(--x9d9c98,#9d9c98);font-variant-numeric:tabular-nums;padding:4px 8px;border-radius:99px;background:var(--x3a3a38,#3a3a38)}
#asx .ib{width:36px;height:36px;border-radius:18px;display:grid;place-items:center;color:var(--xd6d5d1,#d6d5d1);font-size:18px}
#asx .ib:active{background:var(--x444442,#444442)}
#asx .tabs{display:flex;gap:4px;padding:6px 8px 0;overflow-x:auto;scrollbar-width:none}#asx .tabs::-webkit-scrollbar{display:none}
#asx .tabs button{flex:none;min-height:30px;padding:0 10px;border-radius:99px;font-size:13px;color:var(--x9d9c98,#9d9c98);border:1px solid transparent}
#asx .tabs button[aria-pressed=true]{color:var(--xf5f5f7,#f5f5f7);background:var(--x3a3a38,#3a3a38);border-color:var(--x4a4a48,#4a4a48)}
#asx .bd{flex:1;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;padding:8px 12px}
#asx .msg{margin:6px 0;max-width:88%;padding:8px 11px;border-radius:14px;white-space:pre-wrap;word-wrap:break-word}
#asx .msg.me{margin-left:auto;background:var(--x19e68c,#19e68c);color:var(--x000000,#000000);border-bottom-right-radius:4px}
#asx .msg.it{background:var(--x3a3a38,#3a3a38);border-bottom-left-radius:4px}
#asx .msg.sys{max-width:100%;background:none;color:var(--x9d9c98,#9d9c98);font-size:13px;padding:2px 2px}
#asx .chg{display:flex;align-items:center;gap:8px;margin:2px 0 6px;font-size:13px;color:var(--x19e68c,#19e68c)}
#asx .chg span{flex:1;min-width:0}#asx .chg.undone{color:var(--x9d9c98,#9d9c98);text-decoration:line-through}
#asx .sm{min-height:30px;padding:0 10px;border-radius:10px;font-size:13px;background:var(--x3a3a38,#3a3a38)!important;border:1px solid var(--x4a4a48,#4a4a48)!important;color:var(--xf5f5f7,#f5f5f7)}
#asx .sm.pri{background:var(--x19e68c,#19e68c)!important;color:var(--x000000,#000000)!important;border-color:var(--x19e68c,#19e68c)!important;font-weight:600}
#asx .think{color:var(--x9d9c98,#9d9c98);font-size:13px;padding:2px}
#asx .chips{display:flex;gap:6px;overflow-x:auto;padding:6px 8px 0;scrollbar-width:none}#asx .chips::-webkit-scrollbar{display:none}
#asx .chips button{flex:none;min-height:32px;padding:0 12px;border-radius:99px;font-size:13px;background:var(--x3a3a38,#3a3a38);border:1px solid var(--x4a4a48,#4a4a48);color:var(--xf5f5f7,#f5f5f7)}
#asx .last{padding:8px 12px 0;font-size:14px;color:var(--xd6d5d1,#d6d5d1);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
#asx.full .last{display:none!important}#asx:not(.full) .tabs,#asx.full #asxUp{display:none!important}#asx .last{width:100%;text-align:left;-webkit-line-clamp:1}#asx .last:empty{display:none!important}
#asx .in{display:flex;align-items:flex-end;gap:6px;padding:8px}
#asx textarea{flex:1;min-height:40px;max-height:96px;border-radius:12px;border:1px solid var(--x4a4a48,#4a4a48);background:var(--x262624,#262624);color:var(--xf5f5f7,#f5f5f7);font:16px/1.3 -apple-system,system-ui,sans-serif;padding:9px 10px;resize:none}
#asx .mic,#asx .go{width:40px;height:40px;border-radius:20px;display:grid;place-items:center;flex:none}
#asx .mic{background:var(--x3a3a38,#3a3a38)!important;color:var(--x19e68c,#19e68c)}#asx .mic.on{background:var(--x19e68c,#19e68c)!important;color:var(--x000000,#000000);animation:asxp 1.4s ease-in-out infinite}
#asx .go{background:var(--x19e68c,#19e68c)!important;color:var(--x000000,#000000)}#asx .go:disabled{opacity:.4}
@keyframes asxp{50%{box-shadow:0 0 0 6px rgba(var(--y19e68c,25,230,140),.25)}}
#asx svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
#asx .row{display:flex;align-items:center;gap:8px;padding:9px 0;border-top:1px solid var(--x3e3e3c,#3e3e3c)}#asx .row:first-child{border-top:0}
#asx .row .tx{flex:1;min-width:0}#asx .row .tx b{display:block;font-size:15px}#asx .row .tx small{display:block;color:var(--x9d9c98,#9d9c98);font-size:12px}
#asx .note{color:var(--x9d9c98,#9d9c98);font-size:13px;margin:6px 0}
#asx label.f{display:block;font-size:12px;color:var(--x9d9c98,#9d9c98);margin-top:8px}
#asx label.f input,#asx label.f textarea{display:block;width:100%;margin-top:3px;max-height:none;min-height:38px}
#asx label.f textarea{min-height:120px}
#asx .sug{margin:6px 0;padding:8px;border-radius:10px;background:var(--x262624,#262624);border:1px dashed var(--x4a4a48,#4a4a48);font-size:13px}
#asx .ok{color:var(--x19e68c,#19e68c)}#asx .bad{color:var(--xff8a8f,#ff8a8f)}
#asx .sw{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 0}
#asx .sw input{width:44px;height:26px}
#asxfab{display:none;position:fixed;left:max(14px,env(safe-area-inset-left));bottom:calc(var(--abh,62px) + 12px);z-index:14;min-height:46px;padding:0 16px 0 12px;border-radius:99px;border:0;gap:6px;align-items:center;
  background:var(--x19e68c,#19e68c);color:var(--x000000,#000000);font:700 15px/1 -apple-system,system-ui,sans-serif;box-shadow:0 8px 22px rgba(0,0,0,.5);cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
#asxfab svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
body.tabbed #asxfab{display:flex}
body.asx-on #asxfab,body.sheet-open #asxfab{display:none!important}
body.tabbed:not(.asx-on) #appbar-pad{height:calc(var(--abh,62px) + 72px)!important}
body.asx-on #appbar-pad{height:calc(var(--abh) + 12px + var(--asxh,0px))!important}
html body.tabbed #qlfab,html body #avcfab{display:none!important}
html.d2 body:not(.tabbed):not(.full) #asx{bottom:max(10px,env(safe-area-inset-bottom))}
html.d2 body:not(.tabbed):not(.full).asx-on #home{padding-bottom:var(--asxh,0px)}
@media(min-width:901px) and (hover:hover) and (pointer:fine){#asx{left:auto;right:18px;bottom:76px;width:420px}body.tabbed #asxfab{bottom:18px;left:18px}}
@media(prefers-reduced-motion:reduce){#asx .mic.on{animation:none}}`;
  const MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>';
  const SEND = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>';
  const el = document.createElement("section");
  el.id = "asx";
  el.setAttribute("aria-label", "Ascend assistant");
  el.innerHTML = `<style>${css}</style>
<div class="hd"><b>Ascend</b><span class="cost" id="asxCost" title="This month's assistant cost"></span><button class="ib" data-a="min" aria-label="Shrink to one line">⌄</button><button class="ib" data-a="x" aria-label="Close the assistant">×</button></div>
<div class="tabs" role="group" aria-label="Assistant sections"><button data-v="chat" aria-pressed="true">Chat</button><button data-v="rundowns">Rundowns</button><button data-v="reminders">Reminders</button><button data-v="changes">Changes</button><button data-v="settings">Settings</button></div>
<div class="bd" id="asxBody" aria-live="polite"></div>
<div class="chips" id="asxChips"></div>
<button class="last" id="asxLast" data-a="max" aria-label="Open the assistant"></button>
<div class="in"><button class="mic" id="asxMic" aria-label="Talk">${MIC}</button><textarea id="asxBox" rows="1" placeholder="Type or talk to Ascend" enterkeyhint="send"></textarea><button class="go" id="asxGo" aria-label="Send" disabled>${SEND}</button><button class="ib" data-a="max" id="asxUp" aria-label="Open the assistant" hidden>⌃</button></div>`;
  const fab = document.createElement("button");
  fab.id = "asxfab"; fab.type = "button"; fab.setAttribute("aria-label", "Open the Ascend assistant");
  fab.innerHTML = MIC + "<span>Ascend</span>";
  const q = (s) => el.querySelector(s);
  const ui = { body: q("#asxBody"), box: q("#asxBox"), go: q("#asxGo"), mic: q("#asxMic"), cost: q("#asxCost"), chips: q("#asxChips"), last: q("#asxLast"), up: q("#asxUp") };
  const mount = () => { if (!el.isConnected) document.body.appendChild(el); if (!fab.isConnected) document.body.appendChild(fab); };

  /* ---------------- state ---------------- */
  let history = [], log = [], open = false, full = true, view = "chat", busy = false, rec = null, kbVoice = false, voiceOut = LS.get("asc.assist.voice", "1") === "1", autoT = 0, wake = null;
  let db = null, usage = null, cap = 100, reminders = [], changes = [], rundownDocs = {}, pushState = "", micResult = null, hfResult = null, editing = null;
  try { const s = JSON.parse(sessionStorage.getItem(KEY) || "null"); if (s && Date.now() - s.at < IDLE_MS) { history = s.history || []; log = s.log || []; } } catch (e) {}
  const keep = () => { try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), history, log: log.slice(-60) })); } catch (e) { history = history.slice(-30); } };
  const screenName = () => { const a = document.querySelector("#appbar a[aria-current]"); const t = a && a.textContent.replace(/\d+$/, "").trim(); return document.body.classList.contains("tabbed") && t ? t : "Home"; };
  const size = () => { const h = open ? el.getBoundingClientRect().height + 8 : 0; document.documentElement.style.setProperty("--asxh", h + "px"); };

  /* ---------------- speaking ---------------- */
  let voice = null;
  const pickVoice = () => { const vs = (window.speechSynthesis && speechSynthesis.getVoices()) || []; voice = vs.find((v) => /en-US/.test(v.lang) && /premium|enhanced/i.test(v.name)) || vs.find((v) => /en-US/.test(v.lang) && /Samantha|Ava|Allison/.test(v.name)) || null; };
  if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  const hush = () => { try { const S = window.speechSynthesis; if (S && (S.speaking || S.pending)) S.cancel(); } catch (e) {} };
  // iPhones only let a page talk after the page has spoken once inside a tap. The answer arrives seconds after the tap,
  // so every tap in the assistant (and on its button, the home mic and Enter) first speaks a silent space to unlock speech.
  let unlocked = false;
  const unlock = () => {
    const S = window.speechSynthesis;
    if (!S || typeof SpeechSynthesisUtterance !== "function") return;
    try { if (S.paused) S.resume(); if (S.speaking || S.pending) return; const u = new SpeechSynthesisUtterance(" "); u.volume = 0; u.rate = 2; S.speak(u); unlocked = true; } catch (e) {}
  };
  const pieces = (t) => String(t).replace(/\s+/g, " ").trim().match(/[^.!?]+[.!?]*\s*/g) || [String(t)];
  const say = (text) => new Promise((done) => {
    const S = window.speechSynthesis;
    if (!voiceOut || !S || typeof SpeechSynthesisUtterance !== "function" || !text) return done();
    hush();
    let fin = false, t = 0;
    const end = () => { if (!fin) { fin = true; clearTimeout(t); done(); } };
    t = setTimeout(end, 6000 + String(text).length * 90); // iOS sometimes never fires onend
    // Short pieces, one sentence each, so a long answer doesn't stall partway.
    const P = []; for (const x of pieces(text)) { const y = x.trim(); if (!y) continue; if (P.length && (P[P.length - 1] + " " + y).length < 160) P[P.length - 1] += " " + y; else P.push(y); }
    let i = 0;
    const next = () => {
      if (fin) return;
      if (i >= P.length) return end();
      const u = new SpeechSynthesisUtterance(P[i++]);
      if (voice) u.voice = voice;
      u.lang = (voice && voice.lang) || "en-US";
      u.rate = 1.05;
      u.onend = next; u.onerror = (e) => { crumb("tts_err", { e: String(e && e.error || "") }); end(); };
      try { if (S.paused) S.resume(); S.speak(u); } catch (e) { end(); }
    };
    setTimeout(next, 80); // iOS drops a speak() that comes right after cancel()
  });

  /* ---------------- listening ---------------- */
  const stopRec = () => { if (rec) { try { rec.abort(); } catch (e) {} rec = null; } ui.mic.classList.remove("on"); };
  const listen = () => {
    if (!LIVE_OK) { kbVoice = true; try { ui.box.focus(); } catch (e) {} note("Tap your keyboard's mic and talk. It sends when you pause."); return; }
    stopRec(); hush();
    let r; try { r = new SR(); } catch (e) { kbVoice = true; ui.box.focus(); return; }
    rec = r; let heard = "";
    r.lang = navigator.language || "en-US"; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
    ui.mic.classList.add("on");
    r.onresult = (ev) => { let fin = "", tmp = ""; for (let i = 0; i < ev.results.length; i++) { const x = ev.results[i]; if (x.isFinal) fin += x[0].transcript; else tmp += x[0].transcript; } heard = fin || tmp; ui.box.value = heard; grow(); };
    r.onerror = (ev) => { crumb("sr_err", { e: String(ev.error || "") }); if (ev.error === "not-allowed" || ev.error === "service-not-allowed" || ev.error === "audio-capture") { kbVoice = true; note("The live mic isn't allowed here, so use your keyboard's mic."); } };
    r.onend = () => { if (rec !== r) return; rec = null; ui.mic.classList.remove("on"); const t = heard.trim(); if (t) { ui.box.value = ""; grow(); send(t, { voice: true }); } };
    try { r.start(); } catch (e) { stopRec(); }
  };

  /* ---------------- chat ---------------- */
  const note = (t) => { log.push({ k: "sys", t }); paint(); };
  const grow = () => { ui.box.style.height = "auto"; ui.box.style.height = Math.min(96, ui.box.scrollHeight) + "px"; ui.go.disabled = !ui.box.value.trim() || busy; };
  const context = () => {
    const P = window.ascProgram, d = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString("en-CA"); };
    const c = { screen: screenName() };
    try { if (P && P.plan) { c.todayPlan = { date: d(0), ...P.plan(d(0)) }; c.tomorrowPlan = { date: d(1), ...P.plan(d(1)) }; } } catch (e) {}
    return c;
  };
  async function call(body) {
    if (DEMO) return { ok: false, out: { code: "demo" } };
    const { data } = await sb.auth.getSession();
    const tok = data && data.session && data.session.access_token;
    if (!tok) return { ok: false, out: { code: "signed_out" } };
    const r = await fetch(FN, { method: "POST", headers: { authorization: "Bearer " + tok, "content-type": "application/json" }, body: JSON.stringify({ now: new Date().toISOString(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, ...body }) });
    const out = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, out };
  }
  const ERR = { demo: "This is the preview with sample data, so I'm not connected. In your real HQ I answer here.", sampling_disabled: "The assistant isn't switched on yet. It needs the Claude key in Supabase.", not_granted: "This account can't use the assistant.", signed_out: "You're signed out. Open HQ and sign in again.", rate_limited: "I'm a little busy. Try again in a moment.", prompt_too_large: "This chat got long. Start a new chat and keep going.", over_budget: "You've reached this month's assistant budget. You can raise it in Settings here.", offline: "I couldn't reach HQ just then. Try again." };
  async function send(text, opts) {
    opts = opts || {};
    text = String(text || "").trim();
    if (!text || busy) return;
    if (!open) show(true);
    busy = true; clearTimeout(autoT); stopRec(); hush(); grow();
    if (opts.voice) voiceOut = true;
    log.push({ k: "me", t: text }); view = "chat"; paint(true);
    let res;
    try { res = await call({ said: text, history, context: context(), run: opts.run || undefined, voice: !!opts.voice || (voiceOut && kbVoice), features: ["food"] }); }
    catch (e) { res = { ok: false, out: { code: "offline" } }; }
    busy = false; grow();
    if (!res.ok) { const m = ERR[res.out && res.out.code] || ERR.offline; crumb("fn_err", { code: String(res.out && res.out.code), st: String(res.status || "") }); log.push({ k: "it", t: m }); paint(true); await say(m); return; }
    const out = res.out;
    history = Array.isArray(out.history) ? out.history : history;
    log.push({ k: "it", t: out.say || "Done.", ch: (out.changes || []).map((c) => ({ s: c.summary, id: c.log })) });
    if (out.usage && typeof out.usage.month === "number") usage = { ...(usage || {}), cost: out.usage.month };
    keep(); paint(true);
    await say(out.say || "");
    if (out.end) { setTimeout(() => show(false), 600); return; }
    if (opts.voice && LIVE_OK && open) listen();
  }
  async function undoChange(id, btn) {
    if (btn) btn.disabled = true;
    const res = await call({ op: "undo", id }).catch(() => ({ ok: false, out: {} }));
    if (res.ok && res.out.ok) { for (const m of log) (m.ch || []).forEach((c) => { if (c.id === id) c.undone = true; }); keep(); note("Undone: " + (res.out.undid || "that change") + "."); }
    else { note((res.out && res.out.error) || "Couldn't undo that one."); if (btn) btn.disabled = false; }
  }

  /* ---------------- views ---------------- */
  function paint(scroll) {
    el.querySelectorAll(".tabs button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === view)));
    ui.chips.innerHTML = view === "chat" ? ORDER.map((id) => `<button data-run="${id}">${esc(rd(id).name)}</button>`).join("") : "";
    const lastIt = [...log].reverse().find((m) => m.k === "it");
    ui.last.textContent = busy ? "Thinking…" : lastIt ? lastIt.t : "";
    ui.cost.textContent = usage ? money(usage.cost) + " this month" : "";
    let h = "";
    if (view === "chat") {
      if (!log.length) h = `<p class="note">Ask anything, log anything, or start a rundown below. For example: "I talked to Ben today, he referred me to Kelly, remind me to thank him", or "who was I supposed to hit today?"</p>`;
      h += log.slice(-40).map((m) => m.k === "sys" ? `<div class="msg sys">${esc(m.t)}</div>` :
        `<div class="msg ${m.k}">${esc(m.t)}</div>` + (m.ch || []).map((c) => `<div class="chg${c.undone ? " undone" : ""}"><span>Changed: ${esc(c.s)}</span>${c.undone || !c.id ? "" : `<button class="sm" data-undo="${esc(c.id)}">Undo</button>`}</div>`).join("")).join("");
      if (busy) h += `<div class="think">Thinking…</div>`;
    } else if (view === "rundowns") h = rundownsView();
    else if (view === "reminders") h = remindersView();
    else if (view === "changes") h = changesView();
    else h = settingsView();
    ui.body.innerHTML = h;
    if (scroll || view === "chat") ui.body.scrollTop = ui.body.scrollHeight;
    requestAnimationFrame(size);
  }
  const rd = (id) => ({ ...RUNDOWNS[id], ...(rundownDocs[id] || {}) });
  function rundownsView() {
    if (editing) {
      const r = rd(editing);
      return `<div class="row"><div class="tx"><b>Edit ${esc(r.name)}</b><small>Changes save to HQ. Ascend follows these steps in order.</small></div></div>
      <label class="f">Name<input id="rdN" value="${esc(r.name)}"></label>
      <label class="f">Phrases that start it (comma between)<input id="rdP" value="${esc((r.phrases || []).join(", "))}"></label>
      <label class="f">When<input id="rdW" value="${esc(r.when || "")}"></label>
      <label class="f">Steps, one per line<textarea id="rdS">${esc((r.steps || []).join("\n"))}</textarea></label>
      <div class="row"><button class="sm pri" data-rsave="${esc(editing)}">Save</button><button class="sm" data-rcancel="1">Cancel</button>${rundownDocs[editing] ? `<button class="sm" data-rreset="${esc(editing)}">Back to the starter</button>` : ""}</div>`;
    }
    return `<p class="note">Say the phrase, or tap Start. Ascend may suggest a step after a run; it waits here for your yes.</p>` + ORDER.map((id) => {
      const r = rd(id), sug = (r.suggestions || []);
      return `<div class="row"><div class="tx"><b>${esc(r.name)}</b><small>"${esc((r.phrases || [])[0] || "")}" · ${esc(r.when || "")} · ${(r.steps || []).length} steps</small></div><button class="sm" data-redit="${id}">Edit</button><button class="sm pri" data-run="${id}">Start</button></div>` +
        sug.map((s) => `<div class="sug">Suggested: ${esc(s.text)}${s.why ? ` <span class="note">(${esc(s.why)})</span>` : ""}<div class="row" style="border:0;padding:6px 0 0"><button class="sm pri" data-sadd="${id}|${esc(s.id)}">Add it</button><button class="sm" data-sdrop="${id}|${esc(s.id)}">No thanks</button></div></div>`).join("");
    }).join("");
  }
  function remindersView() {
    const L = reminders.filter((r) => r.status !== "done" && r.kind !== "test").sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const when = (r) => { const d = new Date(r.at); return isNaN(d) ? r.local || "" : d.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };
    return (pushState === "on" ? "" : `<div class="sug">Get these as phone notifications.${IOS && !STANDALONE ? " On iPhone, open HQ from your home screen first." : ""}<div class="row" style="border:0;padding:6px 0 0"><button class="sm pri" data-push="on">Turn on notifications</button></div></div>`) +
      (L.length ? L.map((r) => `<div class="row"><div class="tx"><b>${esc(r.text)}</b><small>${esc(when(r))}${r.status === "sent" ? " · sent" : ""}</small></div><button class="sm" data-rdone="${esc(r.id)}">Done</button></div>`).join("")
        : `<p class="note">No reminders. Say something like "remind me tomorrow morning to call Ben".</p>`);
  }
  function changesView() {
    const L = changes.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 40);
    return `<p class="note">Everything Ascend changed in HQ, newest first. Undo puts a record back the way it was.</p>` +
      (L.length ? L.map((c) => `<div class="row"><div class="tx"><b>${esc(c.summary || c.path)}</b><small>${esc(new Date(c.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}${c.undone ? " · undone" : ""}</small></div>${c.undone ? "" : `<button class="sm" data-undo="${esc(c.id)}">Undo</button>`}</div>`).join("") : `<p class="note">No changes yet.</p>`);
  }
  function settingsView() {
    const spent = usage ? +usage.cost || 0 : 0;
    const m = micResult;
    return `<div class="row"><div class="tx"><b>${money(spent)} of ${money(cap)} this month</b><small>${usage ? (usage.turns || 0) + " turns" : "No turns yet"} on Claude Sonnet. Ascend stops at the limit until next month.</small></div></div>
    <label class="f">Monthly limit in dollars<input id="asxCap" type="number" inputmode="decimal" min="5" step="5" value="${esc(cap)}"></label>
    <p class="note">Also set a spending limit in your Anthropic account (Console, then Billing, then Limits). That one is the hard stop.</p>
    <div class="sw"><span>Read replies out loud</span><input type="checkbox" id="asxVoice" ${voiceOut ? "checked" : ""}></div>
    <div class="row"><div class="tx"><b>Voice test</b><small>Plays a short line. If you hear nothing, check the phone's volume and the silent switch.</small></div><button class="sm" data-vtest="1">Play</button></div>
    <div class="row"><div class="tx"><b>Notifications</b><small>${pushState === "on" ? "On for this device" : pushState === "denied" ? "Blocked. Allow them for HQ in your phone's Settings." : "Off"}</small></div>${pushState === "on" ? `<button class="sm" data-push="test">Send a test</button>` : `<button class="sm pri" data-push="on">Turn on</button>`}</div>
    <div class="row"><div class="tx"><b>Mic test</b><small>Checks whether this app can hear you without the keyboard, which live voice needs. Run it from your home-screen HQ and talk for 3 seconds.</small></div><button class="sm pri" data-mictest="1">Run it</button></div>
    ${m ? `<div class="sug">${m.running ? "Listening for 3 seconds… say anything." : `<b class="${m.gum && m.level > 0.02 ? "ok" : "bad"}">${m.gum ? (m.level > 0.02 ? "This app can hear you." : "The mic opened but heard nothing.") : "This app can't open the mic."}</b><br>Home-screen app: ${m.standalone ? "yes" : "no"} · Mic: ${m.gum ? "opened" : esc(m.gumErr || "blocked")} · Level: ${(m.level || 0).toFixed(3)} · Recorder: ${m.rec ? "yes" : "no"} · Phone speech recognition: ${m.sr ? "available" : "not here"}${m.standalone ? "" : "<br>Open HQ from your home screen and run it there too."}`}</div>` : ""}
    <div class="row"><div class="tx"><b>Hands-free test</b><small>${IOS && STANDALONE ? "This one only works in Safari, not the home-screen app. Open HQ in Safari, open Ascend, then Settings, and run it there." : "Three rounds: you say anything, it answers out loud, then it should start listening again with no tap. Free, no Claude turns."}</small></div><button class="sm pri" data-hftest="1"${IOS && STANDALONE ? " disabled" : ""}>Run it</button></div>
    ${hfResult ? `<div class="sug">${hfResult.running ? esc(hfResult.step || "Starting…") : hfLine(hfResult.r)}</div>` : ""}
    <div class="row"><div class="tx"><b>New chat</b><small>Clears this conversation. Memory and changes stay.</small></div><button class="sm" data-a="new">New chat</button></div>`;
  }

  /* ---------------- open and close ---------------- */
  function show(on, wantFull) {
    mount();
    open = !!on;
    if (wantFull !== undefined) full = wantFull;
    el.classList.toggle("on", open); el.classList.toggle("full", full);
    ui.up.hidden = full;
    document.body.classList.toggle("asx-on", open);
    if (!open) { stopRec(); hush(); try { wake && wake.release(); } catch (e) {} wake = null; }
    else { try { navigator.wakeLock && navigator.wakeLock.request("screen").then((w) => { wake = w; }, () => {}); } catch (e) {} }
    paint(true);
  }
  el.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const a = b.dataset.a;
    if (a === "x") { show(false); return; }
    if (a === "min") { show(true, false); return; }
    if (a === "max") { show(true, true); return; }
    if (a === "new") { history = []; log = []; keep(); view = "chat"; paint(); return; }
    if (b.dataset.v) { view = b.dataset.v; editing = null; paint(); return; }
    if (b.dataset.run) { run(b.dataset.run); return; }
    if (b.dataset.undo) { undoChange(b.dataset.undo, b); return; }
    if (b.dataset.redit) { editing = b.dataset.redit; paint(); return; }
    if (b.dataset.rcancel) { editing = null; paint(); return; }
    if (b.dataset.rsave) { saveRundown(b.dataset.rsave); return; }
    if (b.dataset.rreset) { resetRundown(b.dataset.rreset); return; }
    if (b.dataset.sadd || b.dataset.sdrop) { suggestion(b.dataset.sadd || b.dataset.sdrop, !!b.dataset.sadd); return; }
    if (b.dataset.rdone) { if (db) db.doc("apps/hq/reminders/" + b.dataset.rdone).update({ status: "done", doneAt: new Date().toISOString() }).catch(() => note("Couldn't save. Try again.")); return; }
    if (b.dataset.push) { b.dataset.push === "test" ? pushTest() : pushOn(); return; }
    if (b.dataset.mictest) { micTest(); return; }
    if (b.dataset.hftest) { hfTest(); return; }
    if (b.dataset.vtest) { const was = voiceOut; voiceOut = true; say("Hey Shane, this is how I'll sound when I answer.").then(() => { voiceOut = was; }); return; }
  });
  el.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "asxVoice") { voiceOut = t.checked; LS.set("asc.assist.voice", voiceOut ? "1" : "0"); if (!voiceOut) hush(); else say("Okay, I'll read my replies out loud."); }
    if (t.id === "asxCap") { const v = Math.max(5, Math.round(+t.value || 0)); if (db && v) db.doc("apps/hq/settings/assistant").set({ capUSD: v, updatedAt: new Date().toISOString() }).then(() => { cap = v; note("Monthly limit set to " + money(v) + "."); }, () => note("Couldn't save the limit.")); }
  });
  ui.box.addEventListener("input", () => { grow(); clearTimeout(autoT); if (kbVoice && ui.box.value.trim()) autoT = setTimeout(sendBox, 2500); });
  ui.box.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); unlock(); sendBox(); } kbVoice = false; });
  ["touchend", "click"].forEach((ev) => { el.addEventListener(ev, () => { if (voiceOut) unlock(); }, true); fab.addEventListener(ev, () => { if (voiceOut) unlock(); }, true); });
  ui.box.addEventListener("focus", () => { if (!full) show(true, true); });
  const sendBox = () => { clearTimeout(autoT); const t = ui.box.value.trim(); if (!t) return; const v = kbVoice; ui.box.value = ""; grow(); send(t, { voice: v }); };
  ui.go.addEventListener("click", sendBox);
  ui.mic.addEventListener("click", () => { if (rec) { stopRec(); return; } voiceOut = LS.get("asc.assist.voice", "1") === "1"; listen(); });
  fab.addEventListener("click", () => show(true, true));
  window.addEventListener("resize", () => requestAnimationFrame(size));
  document.addEventListener("visibilitychange", () => { if (document.hidden) { stopRec(); hush(); } });
  // The home screen's mic and the old + Log button open the assistant (one assistant, Launch 1 item 2).
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("#hmTalk,#qlfab");
    if (!b) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (voiceOut) unlock();
    show(true, true);
    if (b.id === "hmTalk") listen(); else try { ui.box.focus(); } catch (x) {}
  }, true);

  function run(id) {
    const r = rd(id);
    if (!r || !r.name) return;
    view = "chat"; editing = null;
    show(true, true);
    send("Let's do the " + r.name + ".", { run: id, voice: kbVoice || !!rec });
  }

  /* ---------------- rundowns ---------------- */
  async function saveRundown(id) {
    const g = (x) => (el.querySelector(x) || {}).value || "";
    const steps = g("#rdS").split("\n").map((s) => s.trim()).filter(Boolean);
    if (!steps.length) { note("Add at least one step."); return; }
    const d = { ...(rundownDocs[id] || {}), name: g("#rdN").trim() || RUNDOWNS[id].name, phrases: g("#rdP").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean), when: g("#rdW").trim(), steps, updatedAt: new Date().toISOString() };
    try { await db.doc("apps/hq/rundowns/" + id).set(d); editing = null; paint(); } catch (e) { note("Couldn't save. Try again."); }
  }
  async function resetRundown(id) { try { await db.doc("apps/hq/rundowns/" + id).delete(); editing = null; paint(); } catch (e) { note("Couldn't reset. Try again."); } }
  async function suggestion(key, add) {
    const [id, sid] = key.split("|"), r = rd(id), s = (r.suggestions || []).find((x) => x.id === sid);
    if (!s) return;
    const rest = (r.suggestions || []).filter((x) => x.id !== sid);
    const d = { ...RUNDOWNS[id], ...(rundownDocs[id] || {}), suggestions: rest, steps: add ? [...(r.steps || []), s.text] : r.steps, updatedAt: new Date().toISOString() };
    try { await db.doc("apps/hq/rundowns/" + id).set(d); if (add) note("Added to " + r.name + ": " + s.text); } catch (e) { note("Couldn't save. Try again."); }
  }

  /* ---------------- notifications ---------------- */
  const b64u = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4), b = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
  async function pushOn() {
    if (DEMO) { note("Notifications turn on in your real HQ, not this sample-data preview."); return; }
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || typeof Notification === "undefined") { note(IOS && !STANDALONE ? "On iPhone, add HQ to your home screen and open it from there, then turn notifications on." : "This browser can't show notifications."); return; }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { pushState = "denied"; paint(); note("Notifications are blocked. Allow them for HQ in Settings, then try again."); return; }
      const reg = await navigator.serviceWorker.register("sw.js");
      await navigator.serviceWorker.ready;
      const k = await call({ op: "push_key" });
      if (!k.ok || !k.out.publicKey) throw new Error("key");
      const key = b64u(k.out.publicKey);
      let sub = await reg.pushManager.getSubscription();
      // A subscription made with an older server key can't receive pushes, so replace it.
      if (sub) { const old = sub.options && sub.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null; if (!old || old.length !== key.length || old.some((x, i) => x !== key[i])) { try { await sub.unsubscribe(); } catch (e) {} sub = null; } }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const s = await call({ op: "push_subscribe", sub: sub.toJSON(), ua: navigator.userAgent });
      if (!s.ok) throw new Error("save");
      pushState = "on"; LS.set("asc.assist.push", "on"); paint();
      pushTest();
    } catch (e) { crumb("push_err", { m: String(e && e.message || e).slice(0, 80) }); note("Couldn't turn notifications on. Try again in a minute."); }
  }
  // The test goes out through the same 1-minute reminder check as real reminders, so he can lock the phone first
  // (iPhones may not show a banner while HQ is open in front).
  async function pushTest() {
    if (!db) { note("Couldn't set the test. Try again in a moment."); return; }
    try { const reg = await navigator.serviceWorker.getRegistration(); if (reg) await reg.update().catch(() => {}); const sub = reg && (await reg.pushManager.getSubscription()); crumb("push_state", { perm: typeof Notification !== "undefined" ? Notification.permission : "none", sw: reg ? (reg.active ? "active" : "waiting") : "none", scope: reg ? new URL(reg.scope).pathname : "", sub: sub ? new URL(sub.endpoint).host : "none" }); } catch (e) { crumb("push_state", { err: String(e && e.message || e).slice(0, 80) }); }
    const at = new Date(Date.now() + 60000).toISOString(), id = "rtest" + Date.now().toString(36);
    try { await db.doc("apps/hq/reminders/" + id).set({ text: "Test: reminders from Ascend reach this phone.", at, status: "pending", kind: "test", via: "settings", createdAt: new Date().toISOString() }); note("Test set for about a minute from now. Lock your phone or go to the home screen and watch for it."); }
    catch (e) { note("Couldn't set the test. Try again in a moment."); }
  }
  (async () => { try { if ("serviceWorker" in navigator && typeof Notification !== "undefined" && Notification.permission === "granted") { const reg = await navigator.serviceWorker.getRegistration(); const s = reg && (await reg.pushManager.getSubscription()); pushState = s ? "on" : ""; } else if (typeof Notification !== "undefined" && Notification.permission === "denied") pushState = "denied"; } catch (e) {} })();

  /* ---------------- mic test (Launch 1, item 48) ---------------- */
  async function micTest() {
    micResult = { running: true }; paint();
    const r = { standalone: STANDALONE, ios: IOS, ua: navigator.userAgent.slice(0, 160), gum: false, gumErr: "", level: 0, rec: typeof MediaRecorder !== "undefined", sr: !!SR, at: new Date().toISOString() };
    let stream = null, ac = null;
    // The audio context starts inside the tap, before anything waits, or iPhone keeps it silent.
    try { const AC = window.AudioContext || window.webkitAudioContext; ac = new AC(); ac.resume && ac.resume(); } catch (e) {}
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      r.gum = true;
      if (!ac) throw new Error("no audio context");
      try { await ac.resume(); } catch (e) {}
      const src = ac.createMediaStreamSource(stream), an = ac.createAnalyser();
      an.fftSize = 1024; src.connect(an);
      const buf = new Float32Array(an.fftSize), t0 = Date.now();
      await new Promise((done) => { const tick = () => { an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v; r.level = Math.max(r.level, Math.sqrt(s / buf.length)); if (Date.now() - t0 < 3000) requestAnimationFrame(tick); else done(); }; tick(); });
      try { ac.close(); } catch (e) {}
    } catch (e) { r.gumErr = String((e && e.name) || e).slice(0, 60); }
    try { stream && stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
    micResult = r; paint();
    if (db && !DEMO) db.doc("apps/hq/mictest/m" + Date.now().toString(36)).set(r).catch(() => {});
  }

  /* Launch 3, hands-free test: can Safari listen again by itself after HQ speaks? Free: no Claude turns. */
  function hfLine(R) {
    const ok = R.rounds.filter((x) => x.heard).length, rows = R.rounds.map((x) => "Round " + x.n + (x.auto ? " (no tap)" : " (your tap)") + ": " + (x.heard ? "heard \u201c" + esc(x.heard) + "\u201d" : esc(x.err || "heard nothing"))).join("<br>");
    const head = R.result === "pass" ? `<b class="ok">Hands-free works here: it listened again by itself ${ok - 1} times.</b>`
      : R.result === "standalone" ? `<b class="bad">The home-screen app can't do this. Run it in Safari.</b>`
      : R.result === "no-sr" ? `<b class="bad">This browser has no speech recognition, so hands-free can't work here.</b>`
      : R.result === "blocked" ? `<b class="bad">${R.rounds.length > 1 ? "It heard you once, then the browser blocked listening again without a tap." : "The browser blocked listening. Allow the mic and speech recognition for this site and try again."}</b>`
      : `<b class="bad">${ok ? "It heard you " + ok + " time" + (ok === 1 ? "" : "s") + ", then heard nothing." : "It heard nothing. Talk right after you tap Run it."}</b>`;
    return head + (rows ? "<br>" + rows : "");
  }
  function hfDone(R) {
    hfResult = { running: false, r: R }; paint();
    crumb("hf", { res: R.result, n: String(R.rounds.length) });
    if (db && !DEMO) db.doc("apps/hq/handsfree/h" + Date.now().toString(36)).set(R).catch(() => {});
  }
  function hfTest() {
    const R = { standalone: STANDALONE, ios: IOS, sr: !!SR, ua: navigator.userAgent.slice(0, 160), rounds: [], result: "", at: new Date().toISOString() };
    hfResult = { running: true, step: "Listening… say anything, like testing one two.", r: R }; paint();
    if (!SR) { R.result = "no-sr"; hfDone(R); return; }
    if (IOS && STANDALONE) { R.result = "standalone"; hfDone(R); return; }
    const syn = window.speechSynthesis;
    try { if (syn) { const u0 = new SpeechSynthesisUtterance(" "); u0.volume = 0; syn.speak(u0); } } catch (e) {} // unlock speech inside the tap
    let n = 0;
    const next = () => {
      n++;
      if (n > 3) { R.result = R.rounds.every((x) => x.heard) ? "pass" : "partial"; hfDone(R); return; }
      const x = { n, auto: n > 1, heard: "", err: "" }; R.rounds.push(x);
      hfResult.step = n === 1 ? "Listening… say anything, like testing one two." : "Round " + n + " of 3: listening again by itself… say anything."; paint();
      let rec; try { rec = new SR(); } catch (e) { x.err = "couldn't start"; R.result = "blocked"; hfDone(R); return; }
      rec.lang = "en-US"; rec.interimResults = false; rec.continuous = false; rec.maxAlternatives = 1;
      let got = false; const stopT = setTimeout(() => { try { rec.stop(); } catch (e) {} }, 9000);
      rec.onresult = (e) => { try { got = true; x.heard = String(e.results[0][0].transcript || "").slice(0, 80); } catch (er) {} };
      rec.onerror = (e) => { x.err = String((e && e.error) || "error"); };
      rec.onend = () => {
        clearTimeout(stopT);
        if (!got) { R.result = /not-allowed|service-not-allowed/.test(x.err) ? "blocked" : "partial"; hfDone(R); return; }
        hfResult.step = "Heard \u201c" + x.heard + "\u201d. Answering out loud…"; paint();
        let fired = false; const go = () => { if (fired) return; fired = true; setTimeout(next, 300); };
        try { const u = new SpeechSynthesisUtterance("Got it. Round " + n + " done."); u.onend = go; u.onerror = go; syn.speak(u); } catch (e) { go(); }
        setTimeout(go, 6000);
      };
      try { rec.start(); } catch (e) { x.err = String((e && e.name) || e).slice(0, 40); R.result = "blocked"; hfDone(R); }
    };
    next();
  }

  /* ---------------- live data from HQ ---------------- */
  Promise.resolve(window.claude && window.claude.use ? window.claude.use("db") : null).then((d) => {
    db = d; if (!d || !d.collection) return;
    d.doc("apps/hq/usage/" + ymNow()).onSnapshot((s) => { usage = s.exists ? s.data() : { cost: 0, turns: 0 }; if (open) paint(); }, () => {});
    d.doc("apps/hq/settings/assistant").onSnapshot((s) => { const v = s.exists && s.data() && +s.data().capUSD; cap = v > 0 ? v : 100; if (open && view === "settings") paint(); }, () => {});
    d.collection("apps/hq/reminders").onSnapshot((x) => { reminders = x.docs.map((y) => ({ id: y.id, ...(y.data() || {}) })); if (open && view === "reminders") paint(); }, () => {});
    d.collection("apps/hq/voicelog").onSnapshot((x) => { changes = x.docs.map((y) => ({ id: y.id, ...(y.data() || {}) })); if (open && view === "changes") paint(); }, () => {});
    d.collection("apps/hq/rundowns").onSnapshot((x) => { rundownDocs = {}; x.docs.forEach((y) => { rundownDocs[y.id] = y.data() || {}; }); if (open && (view === "rundowns" || view === "chat")) paint(); }, () => {});
  }).catch(() => {});

  if (DEMO && !log.length) log = [
    { k: "me", t: "Hey, I talked to Ben today. He referred me to Kelly at Harbor Dental. Remind me to thank him." },
    { k: "it", t: "Nice. I logged Ben's referral, set his last touch to today, and added \"Thank Ben for the Kelly intro\" to your moves with a reminder tomorrow at 9.", ch: [{ s: "Ascend log: Ben referred Kelly", id: "" }, { s: "reminder: Thank Ben for the Kelly intro at 2026-12-23 09:00", id: "" }] },
    { k: "me", t: "Who was I supposed to hit today?" },
    { k: "it", t: "Three COIs are due a touch: Maya R, Dev P and Tom W, all on Push. You also have Chris T's plan follow-up on OCI." },
  ];
  window.ascendAssist = { open: () => show(true, true), close: () => show(false), send: (t, o) => send(t, o), run };
  window.ascendVoice = { open: () => { show(true, true); listen(); }, close: () => show(false) };
  const boot = () => { mount(); if (DEMO && !document.querySelector(".demo-tag")) { const t = document.createElement("div"); t.className = "demo-tag"; t.textContent = "Preview · sample data"; document.body.appendChild(t); } if (/[?&](assist|talk)\b/.test(location.search)) show(true, true); };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", boot) : boot();
})();
