/* Ascend HQ preview: phone notifications for assistant reminders (Launch 1, item 9). No fetch handler on purpose:
   it never caches or serves the app, so updates load the same way they always have. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
// Stage names only, no content: lets us see whether a push reached this phone and whether it showed.
const DIAG = "https://sydpdrhkvwrztadrvirp.supabase.co/functions/v1/ascend-diag";
const crumb = (s, extra) => fetch(DIAG + "?" + new URLSearchParams({ a: "sw-preview", s, ...(extra || {}) }), { method: "POST", headers: { "content-type": "text/plain" }, body: "" }).catch(() => {});
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(Promise.all([crumb("sw_push", { has: e.data ? "1" : "0" }), self.registration.showNotification(d.title || "Ascend", {
    body: d.body || "", tag: d.tag || undefined, data: { url: d.url || "./?assist" },
    icon: "../icons/icon-192.png", badge: "../icons/icon-192.png",
    }).then(() => crumb("sw_shown"), (err) => crumb("sw_show_err", { m: String(err && err.message || err).slice(0, 120) }))]));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if (c.url.startsWith(self.registration.scope)) { c.focus(); if (c.navigate) c.navigate(url); return; }
    return self.clients.openWindow(url);
  }));
});
