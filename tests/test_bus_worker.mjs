// The bus Worker against a pretend CTA: node tests/test_bus_worker.mjs (the live feed is not tested here)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../workers/nitabot-bus.js", import.meta.url), "utf8");
const KEY = "SECRETKEY123", ORIGIN = "https://evan-dawkins.github.io";
let calls, fail, err, passed = 0, n = 0;
const stamp = ms => new Date(ms).toLocaleString("sv-SE", { timeZone: "America/Chicago" }).replaceAll("-", "");
const reply = o => new Response(JSON.stringify({ "bustime-response": o }));
globalThis.fetch = async u => {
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
  calls = []; fail = err = null; const store = new Map();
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
await test("other sites, odd input and other methods are turned away without asking CTA", async get => {
  assert.equal((await get("/buses", { origin: "https://evil.test" })).status, 403);
  for (const p of ["/", "/pattern", "/pattern?pid=1%2C2", "/next?vid=abc", "/pattern?pid=1234567"]) assert.equal((await get(p)).status, 404);
  assert.equal((await get("/buses", { method: "POST" })).status, 405); assert.equal(calls.length, 0);
});
// Cloudflare's free plan allows about 10 ms of work a request: time the Worker on ready-made answers
const real = globalThis.fetch, ready = new Map();
globalThis.fetch = async u => { const k = String(u); if (!ready.has(k)) ready.set(k, await (await real(u)).text()); return new Response(ready.get(k)); };
await (await fresh())("/buses");
const ms = [];
for (let i = 0; i < 40; i++) { const get = await fresh(), c = process.cpuUsage(); await (await get("/buses")).text(); const u = process.cpuUsage(c); ms.push((u.user + u.system) / 1000); }
ms.sort((a, b) => a - b);
console.log(`${passed} of 6 bus Worker checks passed (pretend CTA); a fresh answer takes about ${ms[20].toFixed(1)} ms of work here`);
