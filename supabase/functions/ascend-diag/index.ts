// ascend-diag: write-only breadcrumbs from Ascend HQ devices, for debugging launches
// that never reach sign-in. Reads nothing, stores nothing: it only logs a short line.
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type, apikey, authorization",
  "access-control-allow-methods": "POST, OPTIONS",
};
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const t = (await req.text()).slice(0, 1500);
    console.log("ascend-diag " + t);
  } catch (_) { /* ignore */ }
  return new Response("ok", { headers: CORS });
});
