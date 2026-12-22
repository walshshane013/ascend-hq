/* Ascend HQ voice chat: tap the mic on home and talk with HQ. It answers out loud, then listens again,
   until you say you're done. The thinking and every change to HQ happen in the ascend-voice edge function
   (Claude); this file only listens, speaks and shows the words.
   Listening uses the phone's own speech recognition. Where a page can't use it, it falls back to the
   keyboard's mic: HQ still talks back, and you tap the keyboard mic to answer. */
(function () {
  "use strict";
  const sb = window.__ascSupabase;
  if (!sb) return; // inside Claude there is no Supabase session; leave the old walkthrough alone
  const FN = "https://sydpdrhkvwrztadrvirp.supabase.co/functions/v1/ascend-voice";
  const KEY = "asc.voice.v1", IDLE_MS = 30 * 60 * 1000;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  // iPhone home-screen apps refuse the live mic (his phone logged audio-capture every time), so there the chat
  // starts in typing mode: the keyboard opens and its own mic button does the dictation. HQ still talks back.
  const IOS_APP = navigator.standalone === true || (/iPhone|iPad|iPod/.test(navigator.userAgent) && !!(window.matchMedia && matchMedia("(display-mode: standalone)").matches));
  const crumb = (stage, extra) => { try { window.__ascCrumb && window.__ascCrumb("voice_" + stage, extra); } catch (e) {} };

  const css = `#avc{position:fixed;inset:0;z-index:2147483000;background:#262624;color:#f5f5f7;display:none;flex-direction:column;
  font:16px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text",system-ui,sans-serif;padding:max(16px,env(safe-area-inset-top)) 20px max(20px,env(safe-area-inset-bottom))}
#avc.on{display:flex}#avc .top{display:flex;justify-content:space-between;align-items:center}
#avc .top b{font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#9d9c98}
#avc button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
#avc .x{width:40px;height:40px;border-radius:20px;background:#373735;font-size:22px;line-height:40px}
#avc .mid{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;text-align:center}
#avc .orb{width:148px;height:148px;border-radius:50%;background:radial-gradient(circle at 40% 35%,#4b4b49,#30302e);box-shadow:0 0 0 2px #444442;transition:box-shadow .25s,transform .25s}
#avc[data-s=listening] .orb{box-shadow:0 0 0 3px #19e68c,0 0 48px #19e68c55;animation:avcp 1.6s ease-in-out infinite}
#avc[data-s=thinking] .orb{box-shadow:0 0 0 3px #9d9c98;animation:avcp .9s ease-in-out infinite}
#avc[data-s=speaking] .orb{box-shadow:0 0 0 3px #4aa8ff,0 0 48px #4aa8ff55}
@keyframes avcp{50%{transform:scale(1.06)}}
#avc .st{font-size:14px;color:#9d9c98;min-height:20px}
#avc .you{font-size:17px;color:#b9b9c0;min-height:24px;max-width:520px}
#avc .hq{font-size:22px;font-weight:600;line-height:1.35;max-width:520px;min-height:30px}
#avc .chg{font-size:13px;color:#19e68c;min-height:18px}
#avc .kb{display:none;gap:8px}#avc.kbm .kb{display:flex}
#avc textarea{flex:1;min-height:48px;max-height:120px;border-radius:14px;border:1px solid #444442;background:#333331;color:#f5f5f7;font:inherit;padding:12px;resize:none}
#avc .send{padding:0 16px;border-radius:14px;background:#19e68c;color:#000;font-weight:600}
#avc .row{display:flex;justify-content:center;gap:10px;margin-top:12px}
#avc .row button{padding:10px 14px;border-radius:12px;background:#373735;color:#b9b9c0;font-size:14px}
#avc .mcl,#avc.kbm .kbl{display:none}#avc.kbm .mcl{display:inline}
#avcfab{display:none;position:fixed;left:max(14px,env(safe-area-inset-left));bottom:calc(var(--abh,62px) + 12px);z-index:14;width:46px;height:46px;border-radius:50%;border:0;
  background:#373735;color:#19e68c;box-shadow:0 0 0 1px rgba(255,255,255,.14),0 6px 16px rgba(0,0,0,.45);align-items:center;justify-content:center;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
#avcfab svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
#avcfab:active{transform:scale(.95)}
body.tabbed #avcfab{display:flex}
body.sheet-open #avcfab,body.ab-typing #avcfab,body.avc-open #avcfab{display:none}`;
  const el = document.createElement("div");
  el.id = "avc";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Talk with Ascend HQ");
  el.innerHTML = `<style>${css}</style><div class="top"><b>Ascend HQ</b><button class="x" aria-label="Close">×</button></div>
<div class="mid"><button class="orb" aria-label="Tap to talk"></button><div class="st"></div><div class="you"></div><div class="hq"></div><div class="chg"></div></div>
<div class="kb"><textarea rows="1" placeholder="Type or dictate"></textarea><button class="send">Send</button></div>
<div class="row"><button data-a="new">New chat</button><button data-a="kb"><span class="kbl">Keyboard</span><span class="mcl">Live mic</span></button><button data-a="old">Walkthrough</button></div>`;
  const q = (s) => el.querySelector(s);
  const ui = { orb: q(".orb"), st: q(".st"), you: q(".you"), hq: q(".hq"), chg: q(".chg"), box: q("textarea") };
  // A mic on every tab (home already has its own), bottom left, opposite + Log. Talking never moves you off your screen.
  const fab = document.createElement("button");
  fab.id = "avcfab"; fab.type = "button"; fab.setAttribute("aria-label", "Talk with Ascend HQ");
  fab.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>';
  const mount = () => { if (!el.isConnected) document.body.appendChild(el); if (!fab.isConnected) document.body.appendChild(fab); };
  const screenName = () => { const a = document.querySelector("#appbar a[aria-current]"); const t = a && a.textContent.replace(/\d+$/, "").trim(); return document.body.classList.contains("tabbed") && t ? t : "Home"; };

  let failed = false, unlocked = false, history = [], open = false, state = "idle", rec = null, heard = "", kb = !SR || IOS_APP, misses = 0, busy = false, wake = null, autoT = 0, voice = null;
  try { const s = JSON.parse(sessionStorage.getItem(KEY) || "null"); if (s && Date.now() - s.at < IDLE_MS) history = s.history || []; } catch (e) {}
  const keep = () => { try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), history })); } catch (e) { history = history.slice(-40); } };
  const set = (s, msg) => { state = s; el.dataset.s = s; ui.st.textContent = msg != null ? msg : { listening: "Listening…", thinking: "Thinking…", speaking: "", idle: kb ? "Tap the box, then your keyboard's mic, and talk" : "Tap the circle to talk" }[s] || ""; };

  /* speaking: the phone's own voice */
  const pickVoice = () => { const vs = (window.speechSynthesis && speechSynthesis.getVoices()) || []; voice = vs.find((v) => /en-US/.test(v.lang) && /premium|enhanced/i.test(v.name)) || vs.find((v) => /en-US/.test(v.lang) && /Samantha|Ava|Allison/.test(v.name)) || null; };
  if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  const hush = () => { try { window.speechSynthesis && speechSynthesis.cancel(); } catch (e) {} };
  const say = (text) => new Promise((done) => {
    unlocked = true; ui.hq.textContent = text;
    const S = window.speechSynthesis;
    if (!S || typeof SpeechSynthesisUtterance !== "function") return done();
    hush();
    const u = new SpeechSynthesisUtterance(text);
    if (voice) u.voice = voice;
    u.rate = 1.05;
    let fin = false; const end = () => { if (!fin) { fin = true; clearTimeout(t); done(); } };
    const t = setTimeout(end, 4000 + text.length * 90); // iOS sometimes never fires onend
    u.onend = end; u.onerror = end;
    set("speaking");
    try { S.speak(u); } catch (e) { end(); }
  });

  /* listening */
  const stopRec = () => { if (rec) { try { rec.abort(); } catch (e) {} rec = null; } };
  const listen = () => {
    if (!open || busy) return;
    if (kb) { set("idle"); try { ui.box.focus(); } catch (e) {} return; }
    stopRec(); heard = ""; set("listening");
    let r; try { r = new SR(); } catch (e) { crumb("sr_new", { m: String(e.message || e).slice(0, 80) }); toKb(NOMIC); return; }
    rec = r; let heardAudio = false;
    const dog = setTimeout(() => { if (rec === r && !heardAudio) { crumb("sr_timeout"); toKb(NOMIC); } }, 5000);
    r.lang = navigator.language || "en-US"; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
    r.onstart = () => set("listening");
    r.onaudiostart = r.onsoundstart = r.onspeechstart = () => { heardAudio = true; clearTimeout(dog); };
    r.onresult = (ev) => { let fin = "", tmp = ""; for (let i = 0; i < ev.results.length; i++) { const x = ev.results[i]; if (x.isFinal) fin += x[0].transcript; else tmp += x[0].transcript; } heard = fin || heard; ui.you.textContent = (fin || tmp) ? "“" + (fin || tmp) + "”" : ""; if (tmp && !fin) heard = tmp; };
    r.onerror = (ev) => { crumb("sr_err", { e: String(ev.error || "") }); if (ev.error !== "no-speech" && ev.error !== "aborted") { failed = true; toKb(NOMIC); } };
    r.onend = () => {
      clearTimeout(dog);
      if (rec !== r) return; rec = null;
      const t = heard.trim();
      if (t) { misses = 0; send(t); return; }
      if (!open || kb || state === "thinking") return;
      // The phone never opened the mic (iPhone home-screen apps often can't): use the keyboard's mic instead.
      if (!heardAudio) { crumb("sr_silent"); toKb(NOMIC); return; }
      if (++misses < 3) listen(); else { misses = 0; set("idle"); }
    };
    try { r.start(); } catch (e) { crumb("sr_start", { m: String(e.message || e).slice(0, 80) }); toKb(NOMIC); }
  };
  const NOMIC = "The live mic doesn't work in this app, so tap the box and use your keyboard's mic. I'll still talk back.";
  const toKb = (why) => { kb = true; el.classList.add("kbm"); stopRec(); set("idle", why || ""); try { ui.box.focus(); } catch (e) {} };

  /* thinking: the edge function */
  const context = () => {
    const P = window.ascProgram, d = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString("en-CA"); };
    const c = { screen: screenName() };
    try { if (P && P.plan) { c.todayPlan = { date: d(0), ...P.plan(d(0)) }; c.tomorrowPlan = { date: d(1), ...P.plan(d(1)) }; } } catch (e) {}
    return c;
  };
  const send = async (text) => {
    if (busy) return; busy = true; stopRec(); clearTimeout(autoT);
    ui.you.textContent = "“" + text + "”"; ui.chg.textContent = ""; set("thinking");
    let out = null, err = "";
    try {
      const { data } = await sb.auth.getSession();
      const tok = data && data.session && data.session.access_token;
      if (!tok) throw new Error("signed out");
      const r = await fetch(FN, { method: "POST", headers: { authorization: "Bearer " + tok, "content-type": "application/json" },
        body: JSON.stringify({ said: text, history, now: new Date().toISOString(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, context: context() }) });
      out = await r.json().catch(() => null);
      if (!r.ok) { err = (out && out.code) || "error"; crumb("fn_err", { code: err, st: String(r.status) }); }
    } catch (e) { err = String(e.message || e) === "signed out" ? "signed_out" : "offline"; }
    busy = false;
    if (err) {
      const msg = { sampling_disabled: "Voice chat isn't switched on yet. It needs the Claude key added in Supabase.", not_granted: "This account can't use voice chat.", signed_out: "You're signed out. Open HQ and sign in again.", rate_limited: "I'm a little busy. Try again in a moment.", prompt_too_large: "This chat got long. Tap New chat and keep going." }[err] || "I couldn't reach HQ just then. Try again.";
      await say(msg); if (open) listen(); return;
    }
    history = Array.isArray(out.history) ? out.history : history; keep();
    if (out.changes && out.changes.length) ui.chg.textContent = "Changed: " + out.changes.map((c) => c.summary).join(" · ");
    await say(out.say || "Done.");
    if (!open) return;
    if (out.end) { setTimeout(close, 400); return; }
    listen();
  };

  /* keyboard fallback: sends after a short pause, like the old walkthrough */
  ui.box.addEventListener("input", () => { clearTimeout(autoT); if (ui.box.value.trim()) { set("idle", "Sending in a moment… keep talking to add more"); autoT = setTimeout(sendBox, 2500); } });
  ui.box.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendBox(); } });
  const sendBox = () => { clearTimeout(autoT); const t = ui.box.value.trim(); if (!t) return; ui.box.value = ""; send(t); };
  q(".send").addEventListener("click", sendBox);

  /* open, close */
  const openChat = async () => {
    crumb("open", { sr: SR ? "1" : "0", scr: screenName() });
    mount(); open = true; el.classList.add("on"); document.body.classList.add("avc-open"); el.classList.toggle("kbm", kb); ui.you.textContent = ""; ui.chg.textContent = "";
    // Speaking and opening the keyboard must both start inside the tap, before anything waits.
    const hello = say(history.length ? "I'm here." : "Hey Shane. What's up?");
    if (kb) { set("idle"); try { ui.box.focus(); } catch (e) {} }
    try { navigator.wakeLock && navigator.wakeLock.request("screen").then((w) => { wake = w; }, () => {}); } catch (e) {}
    await hello;
    listen();
  };
  const close = () => { open = false; stopRec(); hush(); clearTimeout(autoT); el.classList.remove("on"); document.body.classList.remove("avc-open"); set("idle"); try { wake && wake.release(); } catch (e) {} wake = null; };
  q(".x").addEventListener("click", close);
  ui.orb.addEventListener("click", () => {
    if (!unlocked) { say("Hey Shane. What's up?").then(listen); return; } // first sound must come from a tap
    if (state === "speaking") { hush(); listen(); } else if (state === "listening") { stopRec(); set("idle"); } else if (!busy) listen();
  });
  q(".row").addEventListener("click", (e) => {
    const a = e.target.closest("[data-a]"); if (!a) return;
    if (a.dataset.a === "new") { history = []; keep(); ui.hq.textContent = ""; ui.you.textContent = ""; ui.chg.textContent = ""; hush(); say("New chat. What's up?").then(listen); }
    else if (a.dataset.a === "kb") { if (kb && SR) { kb = false; el.classList.remove("kbm"); listen(); } else toKb(""); }
    else if (a.dataset.a === "old" && typeof window.ascendTalk === "function") { close(); window.ascendTalk(); }
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden && open) { stopRec(); hush(); set("idle"); } });

  // The home mic opens voice chat. Capture phase, so it runs before the old walkthrough's handler.
  fab.addEventListener("click", () => openChat());
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", mount) : mount();
  document.addEventListener("click", (e) => { const b = e.target.closest && e.target.closest("#hmTalk"); if (!b) return; e.preventDefault(); e.stopImmediatePropagation(); openChat(); }, true);
  // ascend.html?talk (for a Siri shortcut): shows the chat; one tap on the circle starts it, because phones only allow sound after a tap.
  if (/[?&]talk\b/.test(location.search)) { const go = () => { mount(); open = true; el.classList.add("on"); document.body.classList.add("avc-open"); el.classList.toggle("kbm", kb); set("idle", "Tap the circle to start"); }; document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", go) : go(); }
  window.ascendVoice = { open: openChat, close };
})();
