# Ascend HQ

Personal operating system (2027 Roadmap, COI tracker, OCI, Pod, LinkedIn, Seminars, Fundraising, Health and Training), hosted on GitHub Pages with Supabase behind it.

- `index.html`: the app, unchanged from the claude.ai version except two script tags at the top.
- `ascend-cloud.js`: stands in for Claude's artifact runtime (`window.claude.use`) so the same page runs anywhere:
  - `db` → Supabase table `ascend_docs` (one row per document, live updates over Realtime)
  - `sample` → Supabase edge function `ascend-ai` → Claude API
  - `dictation` → the browser's speech recognition
  - `downloads`, `user` → plain browser equivalents
  - `mcp` → Supabase edge function `ascend-mcp` → athletedata MCP (live Garmin + food log). Needs the `ATHLETEDATA_API_KEY` secret.
  - `tts` → off; the app uses the phone's own voice
- `vendor/supabase.js`: supabase-js 2.120.1 (UMD build), vendored so nothing loads from a CDN.
- `supabase/functions/ascend-ai/index.ts`: the AI proxy. Needs the `ANTHROPIC_API_KEY` secret.
- `supabase/functions/ascend-mcp/index.ts`: the athletedata proxy, limited to the 15 tools the app uses.
- `ascend-voice.js` + `supabase/functions/ascend-voice/index.ts`: two-way voice chat from the home mic, or the round mic at bottom left on every other tab. Talking never moves you off your screen; the screen you are on is sent along, but Claude can read and change any tab from anywhere. The phone listens (its own speech recognition, or the keyboard mic where a page can't use it) and speaks (its own voice); the edge function runs Claude with tools that read HQ, change docs under `apps/` and `inbox/`, and undo the last change. Every change is logged in `apps/hq/voicelog/` so "undo" can put it back. Uses the same `ANTHROPIC_API_KEY` secret. The old walkthrough is still one tap away inside the chat. Open the site with `?talk` (for a Siri shortcut) to land straight in the chat.

## Security
The publishable key in `ascend-cloud.js` is meant to be public. Row Level Security lets only accounts listed in `ascend_owners` read or write `ascend_docs`, and the AI function checks the same list.

## Sign out
Open the site with `?signout` on the end of the address. `?import` reopens the one-time backup import.

## Roadmap tab
`apps/roadmap/items/rm-01..rm-45` is the 2027 plan. The tab opens on Now (the item being worked on, then anything late or due within 7 days, then the rest in roadmap order), then Next 7 days, then the rest grouped by its `group` field ("part of", named by him; no group goes under Other; done at the bottom) (dates further out are not shown; quarter and theme stay in the data but not on screen), and shows only the business-plan items. An item with `hidden: true` is kept but not shown; an item with no `hidden` field falls back to the ids in `HIDE` (script `asc-roadmap-js`); `hidden: false` always shows it. Hidden items stay on the calendar and sit behind a "Show" button. "+ Add" creates `rm-<next>`; the due date is optional. With a date, the order slots in by date, quarter and theme come from the date, and it gets an event; without one it joins the Anytime group at the end with no event (adding a date later creates the event, clearing it deletes the event); Remove deletes both, with Undo. Every status, title or date change also updates the item's all-day event `apps/cal/events/<calId>`, so the Calendar and home screen stay in step.

## Roadmap search
A search box under the Roadmap progress bar filters as you type. It looks at every roadmap item, hidden and done ones too (hidden ones say "Not in plan"); every word has to match the title, the group, the lane or the due date. Tap a result to open it; the × or Escape clears it.

## Colors
The dark look uses a warm dark gray, close to the Claude app's own, not pure black: background `#262624`, panels `#333331`, raised `#3a3a38`, lines `#444442`, muted text `#9d9c98` (Dec 22, v26). Black stays only as text on the green buttons. The Classic look keeps its own colors.

## Computer screens
On a screen 901px or wider with a mouse or trackpad, the bottom bar is hidden and one menu button (bottom right, `#tabmenu`) lists every tab. Phones and tablets keep the bottom bar. CSS in `<style id="asc-desk">`; any new body-level element still needs adding to the two allow-rules.

## Search (computer menu)
The computer menu has a search box: tab names first, then matching roadmap items, COIs, OCI cases, calendar events, seminar tasks, LinkedIn posts and fundraising asks. Picking one opens its tab, and the record itself where the tab supports `#rec-<id>`.

## Google Calendar and Google Tasks sync
Shane's personal Google Calendar is his main calendar (Dec 21, 2026). HQ keeps it in step:
- **HQ → Google Calendar:** every event in `apps/cal/events` (typed, by voice, by the router) goes to his primary Google Calendar. Canceled events are removed; past events aren't copied. The `roadmap-*` events are skipped, because Roadmap items show as tasks instead.
- **HQ → Google Tasks:** every visible Roadmap item (`apps/roadmap/items`, same hidden rule as the tab) goes to the Google Tasks list "Roadmap", with its due date, so it also shows on the calendar day. Hidden or removed items are taken off.
- **Google → HQ:** ticking a Roadmap task done (or not done) in Google Tasks marks the item, and its calendar event, done in HQ. Nothing else comes back. A task he deletes in Google stays deleted until the item changes in HQ.
- **How:** statement triggers on `ascend_docs` (`gsync_ping`) call the edge function `ascend-gsync` on every change to those two collections, and pg_cron job `ascend-gsync` runs it every 10 minutes. It diffs against table `gsync_map` (path → Google id + hash), so unchanged items cost nothing. It talks to Google through a small Apps Script web app in Shane's own Google account (`google/ascend-sync.txt`, Calendar + Tasks advanced services), at secrets `GSYNC_URL` and `GSYNC_KEY` that he set himself. Status: doc `apps/cal/gsync/status`, shown under the Cal tab header with Sync now and the setup steps.

## Goals tab (trophy room, v52)
Opens from Goals in the home Areas list and the bottom bar (key `goals`, script `asc-wins-js`). Top: totals (wins, countries, continents, races, book, Boston raised, run miles, roadmap done), then the latest wins, Roadmap items ticked in the last 45 days that aren't wins yet (Add / Skip), the world map, live goals, and the trophy case by area (Fitness, Work, Travel, Adventure, Life and fun, Giving).
- `apps/goals/wins/<id>` {title, area, when ("YYYY-MM-DD" | "YYYY-MM" | "YYYY" | ""), detail, kind ("race" or ""), country (ISO2, optional), source, roadmapId?, at, updatedAt}
- `apps/goals/countries/<ISO2>` {name, status "been" | "ask", when, note, source, at}. "ask" shows amber as "to confirm".
- `apps/goals/goals/<id>` {title, area, cur, target, unit ("$" or a word), by, done, order, at}
- `apps/goals/settings/main` {dismissed: [roadmap ids], hide: [auto goal keys: aum, boston, race-<id>, roadmap]}
- Auto goals (read only): AUM from `apps/book`, Boston from `apps/fundraising`, races from `apps/health/races`, Garmin best efforts from `apps/training/meta/runRecords`, run miles from `apps/health/deep/acts` + `apps/training/logs`, roadmap counts from `apps/roadmap/items`.
- Ticking a Roadmap item done shows "Add to wins" on its toast, which writes `apps/goals/wins/rm-<id>`. + Log on this tab opens Add a win.
- The map is Natural Earth 110m (world-atlas 2, public domain), projected and embedded; microstates show as dots.

## Partners tab (AUM partner tracker, v55)
Key `partners`, script `asc-partners-js`, after OCI in the bar. Moved in from Shane's "AUM Partner Tracker" Claude Sheet on Dec 29, 2026 (9 managers, 19 strategies, 27 accounts). Totals are the tracker's own; the OCI AUM card is separate.
- `apps/partners/managers/<id>` {name, contact, lastContact, notes, order}
- `apps/partners/strategies/<id>` {name, managerId, status Keep|Watch|Replace, ticker, benchmark (ticker he picks), benchmarkName, since, risk, assetClass, fee, notes, returns: {"YYYY-Qn": {r, b}} in %, order}
- `apps/partners/accounts/<id>` {strategyId, type, aum, buyDate, buyAmount, client (initials only), account, notes, order}
- `apps/partners/prices/<SYM>` {sym, d: [days], c: [dividend-adjusted closes], src, name, lastDate, updatedAt}, written only by the edge function
- `apps/partners/settings/main` {flagGap: points behind before it's flagged, 0 = any amount}; `apps/partners/settings/prices` {at, ok, failed, by}
- **Tracking:** a strategy with a ticker is measured from each account's buy-in date (or the strategy's "Track from" date) to the latest close, against its benchmark over the same days, weighted by buy-in amount. No buy-in date yet: the past year, labeled as such. A model with no ticker uses quarterly returns he types in; the benchmark's quarter comes from prices unless he types it. Red "Trailing by X pts" when it's behind by more than flagGap.
- **Prices:** edge function `ascend-prices` (Yahoo Finance chart data, no key; Stooq fallback without dividends). pg_cron job `ascend-prices` weekdays 22:15 UTC with the key in `public.prices_state`; the tab's Refresh prices button and any save of a ticker, benchmark or date call it as the owner.
- Benchmarks are his pick. The ETF chips in the strategy form only fill the box when tapped.
