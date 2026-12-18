# Ascend HQ

Personal operating system (COI tracker, OCI, Pod, LinkedIn, Seminars, Fundraising, Health and Training), hosted on GitHub Pages with Supabase behind it.

- `index.html`: the app, unchanged from the claude.ai version except two script tags at the top.
- `ascend-cloud.js`: stands in for Claude's artifact runtime (`window.claude.use`) so the same page runs anywhere:
  - `db` → Supabase table `ascend_docs` (one row per document, live updates over Realtime)
  - `sample` → Supabase edge function `ascend-ai` → Claude API
  - `dictation` → the browser's speech recognition
  - `downloads`, `user` → plain browser equivalents
  - `mcp` (live Garmin) and `tts` → off; the app shows its saved snapshot and uses the phone's voice
- `vendor/supabase.js`: supabase-js 2.120.1 (UMD build), vendored so nothing loads from a CDN.
- `supabase/functions/ascend-ai/index.ts`: the AI proxy. Needs the `ANTHROPIC_API_KEY` secret.

## Security
The publishable key in `ascend-cloud.js` is meant to be public. Row Level Security lets only accounts listed in `ascend_owners` read or write `ascend_docs`, and the AI function checks the same list.

## Sign out
Open the site with `?signout` on the end of the address. `?import` reopens the one-time backup import.
