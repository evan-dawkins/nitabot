// NITABot's bus feed: a Cloudflare Worker that asks CTA Bus Tracker for buses and keeps the key out of the page.
// Pace's buses come through here too: its feed needs no key, but a web page isn't allowed to read it directly.
// Paste this whole file into the Worker "nitabot-bus". The key lives there as the secret CTA_BUS_KEY, never here.
//   /all              every CTA and Pace bus running now, each null if that agency didn't answer
//   /buses            every CTA bus running now
//   /pattern?pid=954  one route's path and stops
//   /next?vid=8184    a bus's next stops      /next?stop=456  a stop's next buses
//   /next?trip=159    a Pace bus's next stops, by its trip number      /next?pstop=352s0140  a Pace stop's next buses
const CTA = "https://www.ctabustracker.com/bustime/api/v3/";
const PACE = "https://tmweb.pacebus.com/TMGTFSRealTimeWebService/";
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

// Pace's feed is GTFS-realtime (protobuf): numbered fields, some holding more fields. This reads only the few
// NITABot shows and steps over the rest. It is written to be quick: Cloudflare's free plan allows about 10 ms a request.
class Reader {
  constructor(b) { this.b = b; this.v = new DataView(b.buffer); this.i = 0; this.end = b.length; this.stop = 0; }
  num() { const b = this.b; let c = b[this.i]; if (c < 128) { this.i++; return c; } let n = 0, m = 1; do { if (this.i >= b.length) throw new Trouble("Pace sent something odd"); c = b[this.i++]; n += (c & 127) * m; m *= 128; } while (c > 127); return n; }
  // the next field's number, 0 at the end; for text and nested fields, `stop` is where it ends
  next(end) {
    if (this.i >= end) return 0;
    const tag = this.num(), kind = tag & 7;
    this.kind = kind;
    this.stop = kind === 2 ? this.num() + this.i : kind === 5 ? this.i + 4 : kind === 1 ? this.i + 8 : -1;
    if (this.stop > end || kind === 3 || kind === 4 || kind > 5) throw new Trouble("Pace sent something odd");
    return tag >>> 3;
  }
  skip() { if (this.stop < 0) this.num(); else this.i = this.stop; }
  float() { const x = this.v.getFloat32(this.i, true); this.i += 4; return x; }
  text() { const s = String.fromCharCode.apply(null, this.b.subarray(this.i, this.stop)); this.i = this.stop; return s; }   // ids only: plain letters and digits
}

async function pace(file) {
  try {
    // without a changing ending Pace's server hands out a copy from hours ago; the same ending for 25 s lets Cloudflare share one answer
    const res = await fetch(`${PACE}${file}.pb?t=${Math.floor(Date.now() / 25000)}`, { signal: AbortSignal.timeout(8000), cf: { cacheTtl: 25, cacheEverything: true } });
    if (!res.ok) throw 0;
    return new Uint8Array(await res.arrayBuffer());
  } catch { throw new Trouble("Pace did not answer"); }
}

async function paceBuses() {
  const r = new Reader(await pace("vehicle/VehiclePositions")), out = [];
  let made = 0, n;
  while (n = r.next(r.end)) {
    const end = r.stop;
    if (n === 1) while (n = r.next(end)) { if (n === 3) made = r.num(); else r.skip(); }
    else if (n === 2) while (n = r.next(end)) {
      if (n !== 4) { r.skip(); continue; }
      const o = { hdg: null }, e = r.stop;
      while (n = r.next(e)) {
        const z = r.stop;
        if (n === 1) while (n = r.next(z)) { if (n === 1) o.trip = r.text(); else if (n === 5) o.rt = r.text(); else r.skip(); }
        else if (n === 2) while (n = r.next(z)) { if (n === 1) o.lat = Math.round(r.float() * 1e5) / 1e5; else if (n === 2) o.lon = Math.round(r.float() * 1e5) / 1e5; else if (n === 3) o.hdg = Math.round(r.float()); else r.skip(); }
        else if (n === 5) o.t = r.num() * 1000;
        else if (n === 7) o.stop = r.text();
        else if (n === 8) while (n = r.next(z)) { if (n === 1) o.id = "p" + r.text(); else r.skip(); }
        else r.skip();
      }
      if (o.id && o.rt && o.lat && o.lon && o.t) out.push(o);
    }
    else r.skip();
  }
  if (Date.now() - made * 1000 > 600000) throw new Trouble("Pace's feed has stopped");
  return { buses: out };
}

// one stop on a trip: when the bus gets there, or leaves if it starts there. The reader stands at its first field; z is where it ends.
function paceCall(r, z) {
  const t = [0, 0], due = [0, 0];                                             // arriving, leaving
  let stop = "", skipped = 0, n;
  while (n = r.next(z)) {
    if (n === 2 || n === 3) { const k = n - 2, y = r.stop; while (n = r.next(y)) { if (n === 2) t[k] = r.num() * 1000; else if (n === 4) due[k] = r.num() * 1000; else r.skip(); } }
    else if (n === 4) stop = r.text();
    else if (n === 5) skipped = r.num();
    else r.skip();
  }
  const k = t[0] ? 0 : 1;
  return stop && t[k] && !skipped ? { stop, t: t[k], late: !!due[k] && t[k] - due[k] >= 360000 } : null;
}

async function paceNext(trip) {
  const r = new Reader(await pace("tripupdate/TripUpdates")), out = [];
  let n;
  while (n = r.next(r.end)) {
    const end = r.stop;
    if (n !== 2) { r.skip(); continue; }
    if (r.next(end) !== 1 || r.text() !== trip) { r.i = end; continue; }      // each trip starts with its number: step over all the others
    while (n = r.next(end)) {
      const u = r.stop;
      if (n !== 3) { r.skip(); continue; }
      while (n = r.next(u)) { if (n !== 2) { r.skip(); continue; } const c = paceCall(r, r.stop); if (c) out.push(c); }
    }
    break;
  }
  return { t: Date.now(), next: out };
}

// Every spot in the file where a stop's id is written as a field. It looks at the last byte of a possible match and
// jumps ahead by as much as that byte allows, so most of the file is never read.
function spots(b, id) {
  const p = [34, id.length, ...[...id].map(c => c.charCodeAt(0))], L = p.length, jump = new Uint8Array(256).fill(L), out = [];
  for (let k = 0; k < L - 1; k++) jump[p[k]] = L - 1 - k;
  for (let i = L - 1; i < b.length; i += jump[b[i]]) { let k = L - 1; while (k >= 0 && b[i - L + 1 + k] === p[k]) k--; if (k < 0) out.push(i - L + 1); }
  return out;
}

async function paceStop(id) {
  const b = await pace("tripupdate/TripUpdates"), r = new Reader(b), at = spots(b, id), out = [];
  let k = 0, n;
  while (k < at.length && (n = r.next(r.end))) {
    const end = r.stop;
    if (n !== 2 || at[k] >= end) { r.skip(); continue; }                      // a trip that doesn't come here
    let trip = "", rt = "", last = null;
    while (n = r.next(end)) {
      const u = r.stop;
      if (n !== 3) { r.skip(); continue; }
      while (n = r.next(u)) {
        const z = r.stop;
        if (n === 1) while (n = r.next(z)) { if (n === 1) trip = r.text(); else if (n === 5) rt = r.text(); else r.skip(); }
        else if (n === 2) { last = null; if (k < at.length && at[k] < z) { const c = paceCall(r, z); if (c && c.stop === id) out.push(last = { ...c, rt, trip }); while (at[k] < z) k++; } else r.skip(); }
        else r.skip();
      }
    }
    if (last) out.splice(out.indexOf(last), 1);                               // its last stop: a bus ending here isn't one to catch
  }
  return { t: Date.now(), next: out.sort((a, b) => a.t - b.t).slice(0, 12) };
}

// both agencies in one answer; one that fails doesn't take the other down
async function all(request, env, ctx) {
  const got = await Promise.allSettled([kept(request, ctx, "/buses", 25, () => buses(request, env, ctx)), kept(request, ctx, "/pace", 25, paceBuses)]);
  for (const g of got) if (g.status === "rejected") console.error(JSON.stringify({ path: "/all", error: g.reason instanceof Trouble ? g.reason.message : "Something went wrong" }));
  if (got.every(g => g.status === "rejected")) throw got[0].reason;
  return `{"t":${Date.now()},"cta":${got[0].value || null},"pace":${got[1].value || null}}`;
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
    const pid = num("pid"), vid = num("vid"), stop = num("stop"), trip = /^\d{1,12}$/.test(searchParams.get("trip") || "") ? searchParams.get("trip") : null, pstop = /^[A-Za-z0-9]{3,16}$/.test(searchParams.get("pstop") || "") ? searchParams.get("pstop") : null;
    const job = pathname === "/buses" ? ["/buses", 25, () => buses(request, env, ctx)]
      : pathname === "/pattern" && pid ? [`/pattern?pid=${pid}`, 6 * 3600, () => pattern(env, pid)]
      : pathname === "/next" && vid ? [`/next?vid=${vid}`, 25, () => next(env, { vid })]
      : pathname === "/next" && stop ? [`/next?stop=${stop}`, 25, () => next(env, { stpid: stop })]
      : pathname === "/next" && pstop ? [`/next?pstop=${pstop}`, 25, () => paceStop(pstop)]
      : pathname === "/next" && trip ? [`/next?trip=${trip}`, 25, () => paceNext(trip)]
      : null;
    if (!job && pathname !== "/all") return say(404, "Ask for /all, /buses, /pattern?pid=, /next?vid=, /next?stop=, /next?trip= or /next?pstop=");
    try {
      return new Response(await (job ? kept(request, ctx, ...job) : all(request, env, ctx)), { headers });
    } catch (e) {
      const error = e instanceof Trouble ? e.message : "Something went wrong";
      console.error(JSON.stringify({ path: pathname, error }));
      return say(502, error);
    }
  },
};
