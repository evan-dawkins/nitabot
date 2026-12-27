// The bus Worker against a pretend CTA and Pace: node tests/test_bus_worker.mjs (the live feed is not tested here)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../workers/nitabot-bus.js", import.meta.url), "utf8");
const KEY = "SECRETKEY123", ORIGIN = "https://evan-dawkins.github.io";
let calls, fail, err, passed = 0, n = 0;
const stamp = ms => new Date(ms).toLocaleString("sv-SE", { timeZone: "America/Chicago" }).replaceAll("-", "");
const reply = o => new Response(JSON.stringify({ "bustime-response": o }));
// Pace's feed is protobuf: V a number, B text or a nested message, F a float
const vi = n => { const o = []; do { o.push(n % 128 + (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return o; };
const V = (f, n) => [...vi(f * 8), ...vi(n)], B = (f, x) => { const b = typeof x === "string" ? [...Buffer.from(x)] : x.flat(); return [...vi(f * 8 + 2), ...vi(b.length), ...b]; };
const F = (f, x) => { const b = Buffer.alloc(4); b.writeFloatLE(x); return [...vi(f * 8 + 5), ...b]; };
const secs = d => Math.round(Date.now() / 1000) + d;
let paceAge, paceErr, paceN;
const feed = list => Uint8Array.from([B(1, [B(1, "2.0"), V(3, secs(-paceAge))]), ...list].flat());
const paceBus = i => B(2, [B(1, "e" + i), B(4, [B(1, [B(1, "1594" + i), B(3, "20261227"), B(5, "352")]), B(2, [F(1, 41.665), F(2, -87.6414), ...(i ? [F(3, 90)] : []), [4 * 8 + 1, ...Array(8).fill(9)], F(5, 13)]), V(3, 321), V(5, secs(-40)), B(7, "2427"), B(8, [B(1, "47" + i), B(2, "x")]), V(9, 1)])]);
const call = (id, due, at, skip) => B(2, [V(1, 3), B(3, [V(2, secs(at)), V(4, secs(due))]), B(4, id), ...(skip ? [V(5, 1)] : [])]);
const paceTrip = i => B(2, [B(1, "1594" + i), B(3, [B(1, [B(1, "1594" + i), B(5, "352")]), call("352s1", 60, 90), call("352s2", 120, 900), call("352s3", 200, 200, true)])]);
globalThis.fetch = async u => {
  if (String(u).includes("pacebus")) {
    calls.push("pace"); assert.match(String(u), /\?t=\d+$/); assert(!String(u).includes("key"));
    if (paceErr) return new Response(paceErr);
    return new Response(feed(Array.from({ length: paceN }, (_, i) => String(u).includes("Vehicle") ? paceBus(i) : paceTrip(i))));
  }
  u = new URL(u); const call = u.pathname.split("/").pop(), rt = u.searchParams.get("rt"); calls.push(call);
  assert.equal(u.searchParams.get("key"), KEY);
  if (err) return reply({ error: [{ msg: err }] });
  if (call === "getroutes") return reply({ routes: Array.from({ length: 127 }, (_, i) => ({ rt: String(i + 1) })) });
  if (call === "getvehicles") {
    const rts = rt.split(","); assert(rts.length <= 10);
    if (fail && rts.includes(fail)) throw new Error("boom " + u);
    return reply({ error: [{ rt: rts[0], msg: "No data found for parameter" }], vehicle: rts.slice(1).flatMap(r => Array.from({ length: 10 }, (_, i) => ({ vid: r + "0" + i, tmstmp: stamp(Date.now() - 40000), lat: "41.88", lon: "-87.63", hdg: "90", pid: 954, rt: r, des: "Austin", pdist: 3481, dly: i === 0, tablockid: "20 -803", tatripid: "1040713", origtatripno: "262522629", zone: "", mode: 1, psgld: "", stst: 57120, stsd: "2026-12-27" }))) });
  }
  if (call === "getpatterns") return reply({ ptr: [{ pid: 954, ln: 41113, rtdir: "Westbound", pt: [{ seq: 1, lat: 41.88, lon: -87.62, typ: "W", pdist: 0 }, { seq: 2, lat: 41.88, lon: -87.63, typ: "S", stpid: "450", stpnm: "Madison & Wabash", pdist: 500 }] }] });
  return reply({ prd: [{ typ: "A", vid: "8184", rt: "20", rtdir: "Westbound", des: "Austin", stpid: "456", stpnm: "Madison & Jefferson", prdtm: stamp(Date.now() + 120000), dly: false }] });
};
async function fresh() {
  calls = []; fail = err = paceErr = null; paceAge = 20; paceN = 3; const store = new Map();
  globalThis.caches = { default: { match: async r => store.get(r.url)?.clone(), put: async (r, v) => { store.set(r.url, v); } } };
  const w = (await import("data:text/javascript," + encodeURIComponent(src + "\n//" + n++))).default;
  return (path, { env = { CTA_BUS_KEY: KEY }, origin = ORIGIN, method = "GET" } = {}) =>
    w.fetch(new Request("https://bus.test" + path, { method, headers: origin ? { Origin: origin } : {} }), env, { waitUntil() {} });
}
async function test(name, f) { console.error = () => {}; await f(await fresh()); passed++; console.log("PASS " + name); }

await test("every route is asked for in groups of ten, with right ages", async get => {
  const r = await get("/buses"), d = await r.json();
  assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(calls.length, 14); assert.equal(d.buses.length, 1140); assert.deepEqual(d.missing, []);
  const b = d.buses[0]; assert(Math.abs(d.t - b.t - 40000) < 2500); assert.equal(b.late, true); assert.equal(b.at, 3481);
});
await test("a second visitor costs CTA nothing", async get => { await get("/buses"); const c = calls.length; await get("/buses"); assert.equal(calls.length, c); });
await test("one failed group is named as missing, the rest still show", async get => {
  fail = "25"; const t = await (await get("/buses")).text(), d = JSON.parse(t);
  assert.equal(d.missing.length, 10); assert(d.missing.includes("25")); assert(d.buses.length > 1000); assert(!t.includes(KEY));
});
await test("the key never appears in an answer, and trouble is said plainly", async get => {
  err = "Invalid API access key supplied: " + KEY; let r = await get("/buses"), t = await r.text();
  assert.equal(r.status, 502); assert(!t.includes(KEY)); assert.match(t, /refused the key/);
  err = "Transaction limit for current day has been exceeded."; assert.match(await (await get("/buses")).text(), /daily limit/);
  assert.match(await (await get("/buses", { env: {} })).text(), /not set/);
});
await test("route path and next stops", async get => {
  const p = await (await get("/pattern?pid=954")).json(); assert.deepEqual(p.pts[1], [41.88, -87.63, 500, "450", "Madison & Wabash"]);
  const x = await (await get("/next?vid=8184")).json(); assert(Math.abs(x.next[0].t - Date.now() - 120000) < 2500);
  assert.equal((await get("/next?stop=456")).status, 200);
});
await test("both agencies in one answer, and either can fail alone", async get => {
  let d = await (await get("/all")).json(); assert.equal(d.cta.buses.length, 1140);
  const [a, b] = d.pace.buses; assert.equal(d.pace.buses.length, 3); assert.equal(a.hdg, null); assert.equal(b.hdg, 90);
  assert.deepEqual([b.id, b.trip, b.rt, b.lat, b.lon, b.stop], ["p471", "15941", "352", 41.665, -87.6414, "2427"]); assert(Math.abs(Date.now() - 40000 - b.t) < 2500);
});
await test("Pace silent, garbled or hours old: CTA's buses still come", async get => {
  for (const bad of ["<html>sorry</html>", Uint8Array.from([18, 200, 1, 9])]) { paceErr = bad; const d = await (await get("/all")).json(); assert.equal(d.pace, null); assert.equal(d.cta.buses.length, 1140); }
  paceErr = null; paceAge = 40000; assert.equal((await (await get("/all")).json()).pace, null);
});
await test("CTA silent: Pace's buses still come; both silent says so", async get => {
  err = "Invalid API access key supplied: " + KEY; const t = await (await get("/all")).text(); assert(!t.includes(KEY)); assert.equal(JSON.parse(t).cta, null); assert.equal(JSON.parse(t).pace.buses.length, 3);
});
await test("both silent says so", async get => { err = "x"; paceErr = "nope"; assert.equal((await get("/all")).status, 502); });
await test("a Pace bus's next stops: only its trip, late ones marked, skipped ones left out", async get => {
  const d = await (await get("/next?trip=15941")).json(); assert.deepEqual(d.next.map(n => [n.stop, n.late]), [["352s1", false], ["352s2", true]]);
  assert.deepEqual((await (await get("/next?trip=999")).json()).next, []);
});
await test("a Pace stop's next buses: soonest first, not the ones ending there", async get => {
  const d = await (await get("/next?pstop=352s1")).json(); assert.deepEqual(d.next.map(n => [n.stop, n.rt, n.trip, n.late]), [0, 1, 2].map(i => ["352s1", "352", "1594" + i, false]));
  assert.equal((await (await get("/next?pstop=352s2")).json()).next[0].late, true);
  for (const none of ["352s3", "352s", "352s11", "zzz9"]) assert.deepEqual((await (await get("/next?pstop=" + none)).json()).next, []);   // skipped by the bus, part of an id, longer than one, unknown
  for (const bad of ["a", "352s1%22", "x".repeat(17)]) assert.equal((await get("/next?pstop=" + bad)).status, 404);
});
await test("other sites, odd input and other methods are turned away without asking CTA", async get => {
  assert.equal((await get("/buses", { origin: "https://evil.test" })).status, 403);
  for (const p of ["/", "/pattern", "/pattern?pid=1%2C2", "/next?vid=abc", "/next?trip=1%2C2", "/next?trip=x", "/pattern?pid=1234567"]) assert.equal((await get(p)).status, 404);
  assert.equal((await get("/buses", { method: "POST" })).status, 405); assert.equal(calls.length, 0);
});
// Cloudflare's free plan allows about 10 ms of work a request: time the Worker on ready-made answers
const real = globalThis.fetch, ready = new Map();
globalThis.fetch = async u => { const k = String(u).replace(/.*Vehicle.*\?/, "https://tmweb.pacebus.com/Vehicle?"); if (!ready.has(k)) ready.set(k, await (await real(u)).arrayBuffer()); return new Response(ready.get(k)); };
// a weekday rush: 1,140 CTA buses and 700 of Pace's
// (time on the clock: nothing waits here, and process time would count Node's background compiling too)
const cost = async path => {
  const get = await fresh(), first = [], later = [], clock = Date.now; let skew = 0; paceN = 700; await get(path);
  const time = async (get, ms) => { const t = performance.now(); await (await get(path)).text(); ms.push(performance.now() - t); }, mid = a => a.sort((x, y) => x - y)[a.length >> 1].toFixed(1);
  for (let i = 0; i < 25; i++) await time(await fresh(), first);
  const kept = await fresh(); Date.now = () => clock() + skew;
  for (let i = 0; i < 25; i++) { skew += 26000; ready.forEach((_, k) => k.includes("pacebus") && ready.delete(k)); paceN = 700; await globalThis.fetch(`https://tmweb.pacebus.com/Vehicle?t=${Math.floor(Date.now() / 25000)}`); await time(kept, later); }
  Date.now = clock; return `${mid(first)} ms just started, ${mid(later)} ms once running`;
};
console.log(`${passed} of 12 bus Worker checks passed (pretend CTA and Pace); a fresh answer at rush hour takes, here: CTA alone ${await cost("/buses")}; both ${await cost("/all")}`);
