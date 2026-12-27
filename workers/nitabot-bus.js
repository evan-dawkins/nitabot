// NITABot's bus feed: a Cloudflare Worker that asks CTA Bus Tracker for buses and keeps the key out of the page.
// Paste this whole file into the Worker "nitabot-bus". The key lives there as the secret CTA_BUS_KEY, never here.
//   /buses            every CTA bus running now
//   /pattern?pid=954  one route's path and stops
//   /next?vid=8184    a bus's next stops      /next?stop=456  a stop's next buses
const CTA = "https://www.ctabustracker.com/bustime/api/v3/";
const SITE = "https://evan-dawkins.github.io";
const DAY = 86400;
const memory = new Map();   // finished public answers only, shared by every visitor

class Trouble extends Error {}   // its message is safe to show; anything else could hold the key

async function ask(env, call, params) {
  if (!env.CTA_BUS_KEY) throw new Trouble("CTA_BUS_KEY is not set");
  const q = new URLSearchParams({ ...params, key: env.CTA_BUS_KEY, format: "json" });
  let r;
  try {
    const res = await fetch(`${CTA}${call}?${q}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw 0;
    r = (await res.json())["bustime-response"];
  } catch { throw new Trouble("CTA did not answer"); }
  if (!r) throw new Trouble("CTA did not answer");
  // "No data found" for a route only means nothing is running on it
  const bad = [].concat(r.error || []).map(e => String(e.msg || "")).find(m => !/^no (data|arrival|service)/i.test(m));
  if (bad) throw new Trouble(/key/i.test(bad) ? "CTA refused the key" : /limit/i.test(bad) ? "CTA's daily limit is used up" : "CTA reported an error");
  return r;
}

// CTA writes Chicago clock time with no zone: the age is the gap to Chicago's clock now
// shortcut: off by an hour in the one hour a year when clocks go back
function chicago(now) {
  const here = Date.parse(new Date(now).toLocaleString("sv-SE", { timeZone: "America/Chicago" }).replace(" ", "T") + "Z");
  return s => {
    const m = /^(\d{4})(\d\d)(\d\d) (\d\d:\d\d(?::\d\d)?)$/.exec(s || "");
    return m ? now - (here - Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4].length < 8 ? m[4] + ":00" : m[4]}Z`)) : null;
  };
}

// The answer for a path, made at most once per `seconds` in each Cloudflare city
async function kept(request, ctx, path, seconds, make) {
  const had = memory.get(path);
  if (had && had.until > Date.now()) return had.body;
  const at = new Request(new URL(path, request.url)), hit = await caches.default.match(at);
  let body, left = seconds * 1000;
  if (hit) {
    body = await hit.text();
    left = Number(hit.headers.get("x-until")) - Date.now();
  }
  if (!hit || left <= 0) {
    body = JSON.stringify(await make());
    left = seconds * 1000;
    ctx.waitUntil(caches.default.put(at, new Response(body, {
      headers: { "Cache-Control": `max-age=${seconds}`, "x-until": String(Date.now() + left) } })));
  }
  if (memory.size > 300) memory.clear();
  memory.set(path, { body, until: Date.now() + left });
  return body;
}

async function buses(request, env, ctx) {
  const routes = JSON.parse(await kept(request, ctx, "/routes", DAY, async () => {
    const list = ((await ask(env, "getroutes", {})).routes || []).map(r => r.rt);
    if (!list.length) throw new Trouble("CTA did not answer");
    return list;
  }));
  const groups = [];
  for (let i = 0; i < routes.length; i += 10) groups.push(routes.slice(i, i + 10));
  const got = await Promise.allSettled(groups.map(g => ask(env, "getvehicles", { rt: g.join(","), tmres: "s" })));
  if (got.every(g => g.status === "rejected")) throw got[0].reason;
  const now = Date.now(), when = chicago(now), out = [];
  for (const g of got) for (const v of g.value?.vehicle || []) {
    const lat = +v.lat, lon = +v.lon, t = when(v.tmstmp);
    if (lat && lon && t) out.push({ id: String(v.vid), rt: v.rt, to: v.des, lat, lon, hdg: +v.hdg, pid: +v.pid, at: +v.pdist, t, late: v.dly === true || v.dly === "true" });
  }
  // routes we could not ask about: their buses are unknown, not gone
  return { t: now, buses: out, missing: groups.filter((_, i) => got[i].status === "rejected").flat() };
}

async function pattern(env, pid) {
  const p = (await ask(env, "getpatterns", { pid })).ptr?.[0];
  if (!p) throw new Trouble("No such route path");
  return { pid: +p.pid, dir: p.rtdir, feet: +p.ln, detour: !!p.dtrid, pts: p.pt.map(q => q.typ === "S" ? [+q.lat, +q.lon, +q.pdist, q.stpid, q.stpnm] : [+q.lat, +q.lon]) };
}

async function next(env, params) {
  const r = await ask(env, "getpredictions", { ...params, tmres: "s" }), when = chicago(Date.now());
  return { t: Date.now(), next: (r.prd || []).map(p => ({ id: String(p.vid), rt: p.rtdd || p.rt, dir: p.rtdir, to: p.des, stop: p.stpid, name: p.stpnm, t: when(p.prdtm), leaves: p.typ === "D", late: p.dly === true || p.dly === "true" })) };
}

export default {
  async fetch(request, env, ctx) {
    const headers = { "Content-Type": "application/json", "Access-Control-Allow-Origin": SITE, "Vary": "Origin", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
    const say = (status, error) => new Response(JSON.stringify({ error }), { status, headers });
    if (request.method !== "GET") return say(405, "Only GET");
    const from = request.headers.get("Origin");
    if (from && from !== SITE) return say(403, "This feed is for NITABot");
    const { pathname, searchParams } = new URL(request.url);
    const num = k => /^\d{1,6}$/.test(searchParams.get(k) || "") ? searchParams.get(k) : null;
    const pid = num("pid"), vid = num("vid"), stop = num("stop");
    const job = pathname === "/buses" ? ["/buses", 25, () => buses(request, env, ctx)]
      : pathname === "/pattern" && pid ? [`/pattern?pid=${pid}`, 6 * 3600, () => pattern(env, pid)]
      : pathname === "/next" && vid ? [`/next?vid=${vid}`, 25, () => next(env, { vid })]
      : pathname === "/next" && stop ? [`/next?stop=${stop}`, 25, () => next(env, { stpid: stop })]
      : null;
    if (!job) return say(404, "Ask for /buses, /pattern?pid=, /next?vid= or /next?stop=");
    try {
      return new Response(await kept(request, ctx, ...job), { headers });
    } catch (e) {
      const error = e instanceof Trouble ? e.message : "Something went wrong";
      console.error(JSON.stringify({ path: pathname, error }));
      return say(502, error);
    }
  },
};
