"""How close to the real trains does the map draw them? Replays a recording (tools/record_positions.py) through the
real page on a sped-up clock. Each report says where a train was at its own time, so it can mark the map: where had
the map drawn that train at that moment?

    python3 tools/score_positions.py rec.jsonl.gz [page.html]

What it can't tell: how exact the reports are themselves, and what a train did between two of them.
"""
import bisect, collections, functools, gzip, http.server, json, math, os, statistics, sys, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
STEP = 1000                                                                   # ms of the recording between looks at the map
LOOK = """()=>__cta.trains.map(t=>{const r=t.L.routes[t.ri],ds=r.ds,d=t.pose?t.pose.d:0;let i=1;while(i<ds.length-1&&ds[i]<d)i++;
  const s=i-1+(d-ds[i-1])/((ds[i]-ds[i-1])||1);return[t.id,...__cta.llAt(t.L.key,t.ri,s),t.hidden?1:0,t.held?1:0,t.stale?1:0,s,...__cta.llAt(t.L.key,t.ri,Math.round(s)),t.ri]})"""


def feet(a, b):
    return math.hypot((a[0] - b[0]) * 110574, (a[1] - b[1]) * 111320 * math.cos(math.radians(41.9))) * 3.28084


def load(path):
    out = {"cta": [], "metra": []}
    with gzip.open(path, "rt") as f:
        for line in f:
            r = json.loads(line)
            if "body" in r:
                out[r["feed"]].append((r["t"], r["body"]))
    return out


STOPS = json.load(open(os.path.join(ROOT, "data", "network.json")))["stations"]


def reports(rec, keys):
    """train id -> [(its own time, first moment it could be fetched, (lat, lon))], as the page names trains.
    Left out: CTA reports that put a train at its next station when a later one, within 3 minutes, has it still well short
    of that same station. That's hindsight the page doesn't have, so the page's own rule isn't what decides."""
    out = collections.defaultdict(dict)
    for feed, lines, no, when, la, lo in (("cta", "lines", "run", "predicted_at", "lat", "lon"), ("metra", "metra_lines", "vehicle_id", "updated_at", "latitude", "longitude")):
        for t, body in rec[feed]:
            for api, vs in (body.get(lines) or {}).items():
                for v in vs:
                    ts = float(v.get(when) or 0); ts = ts * 1000 if ts < 1e12 else ts
                    if ts and v.get(la) and v.get(lo) and (feed, api) in keys:
                        at, nx = (float(v[la]), float(v[lo])), str(v.get("next_sta_id")); q = STOPS.get(nx)
                        out[f"{keys[feed, api]}:{v[no]}"].setdefault(ts, (t, at, nx, feet((q["lat"], q["lon"]), at) if q else 1e9))
    kept, skipped = {}, 0
    for k, d in out.items():
        ts = sorted(d); rs = kept[k] = []
        for i, a in enumerate(ts):
            if d[a][3] < 492 and any(d[b][2] == d[a][2] and d[b][3] > 1000 for b in ts[i + 1:] if b - a < 180000):
                skipped += 1; continue
            rs.append((a, *d[a][:2]))
    return kept, skipped


def replay(rec, page):
    start = max(rec["cta"][0][0], rec["metra"][0][0]); end = min(rec["cta"][-1][0], rec["metra"][-1][0])
    now, seen, looks, errs = [start], {"cta": [], "metra": []}, [], []
    H = {"access-control-allow-origin": "*"}

    def worker(route):
        path = route.request.url.split("workers.dev", 1)[1]
        feed = "cta" if path.startswith("/cta/positions") else "metra" if path.startswith("/?") else None
        if not feed:
            return route.fulfill(json={"alerts": [], "stations": {}, "stops": [], "fetched_at": now[0]}, headers=H)
        i = bisect.bisect_right([t for t, _ in rec[feed]], now[0]) - 1; seen[feed].append((now[0], rec[feed][i][0]))
        route.fulfill(json={**rec[feed][i][1], "fetched_at": now[0]}, headers=H)

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT)); threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        br = p.chromium.launch(); c = br.new_context(viewport={"width": 900, "height": 600}, reduced_motion="reduce")       # no rides
        c.add_init_script("localStorage.setItem('nitabot.hideIntro','1');localStorage.setItem('nitabot.sound','off')")
        c.route("**/*", lambda r: r.continue_() if "127.0.0.1" in r.request.url and "/vendor/" not in r.request.url else r.abort()); c.route("**/*workers.dev/**", worker)
        pg = c.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.clock.install(time=start / 1000); pg.goto(f"http://127.0.0.1:{srv.server_address[1]}/{page}?xmas=0"); pg.clock.pause_at(start / 1000 + 3); now[0] = start + 3000
        keys = pg.evaluate("Object.entries(__cta.LINES).map(([k,L])=>[L.sys==='metra'?'metra':'cta',L.api,k])")
        while now[0] < end:
            pg.clock.fast_forward(STEP); now[0] += STEP
            looks.append((now[0], {q[0]: q[1:] for q in pg.evaluate(LOOK)}))
        br.close()
    srv.shutdown()
    return {(a, b): k for a, b, k in keys}, looks, seen, errs


def row(name, v, unit):
    v = sorted(v); q = lambda f: v[int(f * (len(v) - 1))]
    print(f"  {name:44} typical {statistics.median(v):6,.0f} {unit}   9 in 10 under {q(.9):7,.0f}   99 in 100 under {q(.99):7,.0f}" if v else f"  {name:44} none")


def pauses(looks, mine):
    """for every station a drawn train went through: how many seconds it stood still there"""
    out, was = [], {}                                                        # train -> [route, station, seconds still, last place, side it came from]
    for t, trains in looks[120:]:
        for id_, q in trains.items():
            if id_.split(":")[0] not in mine or q[2]:
                continue
            k, ri, w = round(q[5]), q[8], was.get(id_)
            if not w or w[0] != ri:
                was[id_] = [ri, k, 0, q, None]; continue
            if k != w[1]:
                if abs(k - w[1]) == 1 and w[4] == (k > w[1]):                   # in from one side, out the other
                    out.append(w[2])
                w[4] = (k > w[1]) if abs(k - w[1]) == 1 else None; w[1], w[2] = k, 0
            elif feet(q, q[6:8]) < 120 and feet(q, w[3]) < 3:
                w[2] += STEP / 1000
            w[3] = q
    return out


def motion(looks, mine, reps):
    """how the drawn trains move from one second to the next. Laps of the Loop and branch switches don't count"""
    still = busy = hours = 0; leaps, slides = [], []
    for id_ in {k for _, l in looks for k in l if k.split(":")[0] in mine}:
        tr = [(t, l[id_]) for t, l in looks[120:] if id_ in l and not l[id_][2]]; rs = reps.get(id_, []); ts = [r[0] for r in rs]; fwd = bwd = 0; hours += len(tr) * STEP / 3.6e6
        for i, ((t0, a), (t1, b)) in enumerate(zip(tr, tr[1:])):
            if t1 - t0 > 1.5 * STEP or a[8] != b[8] or a[5] <= 0 or abs(a[5] - b[5]) > 3:
                continue
            v = feet(a, b) * 1000 / STEP; way = tr[min(len(tr) - 1, i + 150)][1][5] - tr[max(0, i - 150)][1][5]; k = bisect.bisect_left(ts, t1)
            real = feet(rs[k - 1][2], rs[k][2]) * 1000 / (ts[k] - ts[k - 1]) if 0 < k < len(ts) else 0
            if real > 30:                                                    # its reports say it was under way
                busy += 1; still += v < 3
            if v > max(150, 2 * real):
                fwd += v
            else:
                leaps += [fwd] if fwd > 1000 else []; fwd = 0
            if v > 3 and (b[5] - a[5]) * way < 0:
                bwd += v
            else:
                slides += [bwd] if bwd > 100 else []; bwd = 0
    print(f"  standing still while its reports say it's under way: {100 * still / max(1, busy):.0f}% of the time; per train and hour: {len(leaps) / hours:.1f} leaps over 1,000 ft, {len(slides) / hours:.1f} slides back over 100 ft")


def main(path, page="index.html"):
    rec = load(path); keys, looks, seen, errs = replay(rec, page); T = [t for t, _ in looks]; reps, skipped = reports(rec, keys)
    print(f"{path}: {(T[-1] - T[0]) / 60000:.0f} minutes, {page}, page errors {errs[:2]}; {skipped} reports left out: at the next station, but a later one was still short of it")
    for sys_, on in (("cta", "CTA"), ("metra", "Metra")):
        mine = {k for (s, _), k in keys.items() if s == sys_}; err, moving, late, old, wait, glide, missing, held, n = [], [], [], [], [], [], 0, 0, 0
        polls = [a for a, _ in seen[sys_]]
        for id_, rs in reps.items():
            if id_.split(":")[0] not in mine:
                continue
            for j, (ts, first, at) in enumerate(rs):
                if not T[0] + 120000 < ts < T[-1] - 180000:                   # the page has settled, and there's time to see it catch up
                    continue
                n += 1; i = min(len(T) - 1, bisect.bisect_left(T, ts)); q = looks[i][1].get(id_)
                if not q or q[2]:
                    missing += 1; continue
                e = feet(q, at); err.append(e); held += q[3]
                go = j and feet(rs[j - 1][2], at) > 300
                if not go:
                    continue
                moving.append(e)
                k = bisect.bisect_left(polls, first); got = polls[k] if k < len(polls) else None
                if got is None:
                    continue
                # how long until the map had it where the report said it was
                near = [(feet(l[1][id_], at), l[0]) for l in looks[i:i + 180] if id_ in l[1]]
                hit = next((t for d, t in near if d < 165), None)
                if hit:
                    late.append((hit - ts) / 1000); old.append((first - ts) / 1000); wait.append((got - first) / 1000); glide.append(max(0, hit - got) / 1000)
        print(f"\n{on}: {n} reports"); row("off by, every report", err, "ft"); row("off by, trains on the move", moving, "ft")
        row("the map gets there this much later", late, "s "); row("  of that, the report was already this old", old, "s "); row("  then waited for the page to ask", wait, "s "); row("  then the glide", glide, "s ")
        drawn = [set(k for k in l[1] if k.split(":")[0] in mine and not l[1][k][2]) for l in looks[120:]]
        stops = pauses(looks, mine); long = sum(x >= 5 for x in stops)
        print(f"  stations gone through: {len(stops)}; stopped there for 5 s or more: {100 * long / max(1, len(stops)):.0f}%"); row("  how long those stops were", [x for x in stops if x >= 5], "s ")
        motion(looks, mine, reps)
        print(f"  not on the map at that moment: {missing} of {n}; waiting on an odd report: {held}; trains drawn at once: {statistics.median([len(d) for d in drawn] or [0]):.0f}")


if __name__ == "__main__":
    main(*sys.argv[1:])
