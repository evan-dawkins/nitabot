"""Builds pace/<route>.json, each Pace bus route's paths, stops and trips, and pacestops.json, every Pace stop, from
Pace's official timetable (GTFS).

The page downloads a route's file only when you look at one of its buses up close. Pace's live feed gives a trip number
and nothing else, so where a bus is headed and which streets it follows come from here.
Each file: stops [id, name, lat, lon, the number the live positions call it]; paths {to, dir, pts [lat, lon, ...], stops [row in stops], at [metres along]};
trips: one line of trip numbers per path.
pacestops.json has the same rows as busstops.json; a Pace stop's id always has a letter in it, CTA's never do.
Run from the repo root:   python3 tools/build_pace.py [GTFS.zip]
"""
import collections, csv, io, json, math, os, sys, tempfile, urllib.request, zipfile

URL = "https://www.pacebus.com/gtfsdownload"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "pace")
KY, KX = 111200.0, 111200.0 * math.cos(math.radians(41.85))                   # metres in a degree


def rows(z, name):
    return csv.DictReader(io.TextIOWrapper(z.open(name), "utf-8-sig"))


def off(p, a, b):
    """How far p is from the line a-b in metres, and how far along it (0 to 1)."""
    ax, ay, dx, dy = (p[1] - a[1]) * KX, (p[0] - a[0]) * KY, (b[1] - a[1]) * KX, (b[0] - a[0]) * KY
    u = max(0, min(1, (ax * dx + ay * dy) / ((dx * dx + dy * dy) or 1)))
    return math.hypot(ax - u * dx, ay - u * dy), u


def thin(pts, tol=4):
    """The same line with fewer points, never more than tol metres away."""
    keep, todo = {0, len(pts) - 1}, [(0, len(pts) - 1)]
    while todo:
        i, j = todo.pop()
        far, k = max(((off(pts[n], pts[i], pts[j])[0], n) for n in range(i + 1, j)), default=(0, 0))
        if far > tol:
            keep.add(k); todo += [(i, k), (k, j)]
    return [pts[i] for i in sorted(keep)]


def along(pts, stops):
    """Metres along the line for each stop, in order: never backwards, and the nearer pass when it doubles back."""
    out, at, seg = [], 0, [math.hypot((b[1] - a[1]) * KX, (b[0] - a[0]) * KY) for a, b in zip(pts, pts[1:])]
    for s in stops:
        best, d0 = None, 0
        for a, b, n in zip(pts, pts[1:], seg):
            m, u = off(s, a, b); d = d0 + u * n; d0 += n
            if d >= at - 1:
                cost = m + max(0, d - at) * .01
                if best is None or cost < best[0]:
                    best = (cost, d)
        at = best[1] if best else at
        out.append(round(at))
    return out


def build(path):
    z = zipfile.ZipFile(path)
    trip = {t["trip_id"]: t for t in rows(z, "trips.txt")}
    stop = {s["stop_id"]: [s["stop_id"], " ".join(s["stop_name"].split()), round(float(s["stop_lat"]), 5), round(float(s["stop_lon"]), 5), s["geo_node_id"]] for s in rows(z, "stops.txt")}
    calls = collections.defaultdict(list)
    for s in rows(z, "stop_times.txt"):
        calls[s["trip_id"]].append((int(s["stop_sequence"]), s["stop_id"]))
    shape = collections.defaultdict(list)
    for p in rows(z, "shapes.txt"):
        shape[p["shape_id"]].append((int(p["shape_pt_sequence"]), float(p["shape_pt_lat"]), float(p["shape_pt_lon"])))
    line = {k: thin([(a, b) for _, a, b in sorted(v)]) for k, v in shape.items()}
    same = collections.defaultdict(list)                                     # trips that make the same stops along the same streets
    for t, c in calls.items():
        r = trip[t]
        if r["shape_id"] in line and len(c) > 1:
            same[r["route_id"], r["shape_id"], r["direction_text"], tuple(s for _, s in sorted(c))].append(t)
    out = collections.defaultdict(lambda: {"stops": [], "paths": [], "trips": []})
    row = collections.defaultdict(dict)
    for (rt, sh, way, ids), trips in sorted(same.items()):
        f, r = out[rt], row[rt]
        for i in ids:
            if i not in r:
                r[i] = len(f["stops"]); f["stops"].append(stop[i])
        f["paths"].append({"to": stop[ids[-1]][1], "dir": way, "pts": [round(x, 5) for p in line[sh] for x in p], "stops": [r[i] for i in ids], "at": along(line[sh], [stop[i][2:4] for i in ids])})
        f["trips"].append(" ".join(sorted(trips)))
    return out


def every_stop(out):
    """[id, name, direction most of its trips go, lat, lon, routes], as in busstops.json."""
    way, routes, seen = collections.defaultdict(collections.Counter), collections.defaultdict(set), {}
    for rt, f in out.items():
        for p, trips in zip(f["paths"], f["trips"]):
            for i in p["stops"][:-1] if len(p["stops"]) > 1 else p["stops"]:
                s = f["stops"][i]; seen[s[0]] = s; way[s[0]][p["dir"]] += len(trips.split()); routes[s[0]].add(rt)
    side = {"North": "N", "South": "S", "East": "E", "West": "W"}
    return [[k, s[1], side.get(way[k].most_common(1)[0][0], ""), s[2], s[3], ",".join(sorted(routes[k]))] for k, s in sorted(seen.items())]


def main():
    if len(sys.argv) > 1:
        out = build(sys.argv[1])
    else:
        with tempfile.NamedTemporaryFile(suffix=".zip") as f:
            with urllib.request.urlopen(URL, timeout=120) as r:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            f.flush()
            out = build(f.name)
    n = sum(len(t.split()) for f in out.values() for t in f["trips"])
    assert len(out) > 80 and n > 8000 and all(rt.isalnum() for rt in out), f"only {len(out)} routes, {n} trips: keeping the old files"
    os.makedirs(OUT, exist_ok=True)
    for old in os.listdir(OUT):
        if old.endswith(".json") and old[:-5] not in out:
            os.remove(os.path.join(OUT, old))
    for rt, f in out.items():
        with open(os.path.join(OUT, rt + ".json"), "w", encoding="utf-8") as o:
            o.write(json.dumps(f, ensure_ascii=False, separators=(",", ":")) + "\n")
    stops = every_stop(out)
    assert len(stops) > 8000 and all(s[0].isalnum() and not s[0].isdigit() for s in stops), f"only {len(stops)} stops, or an odd id: keeping the old list"
    with open(OUT + "stops.json", "w", encoding="utf-8") as o:
        o.write("[" + ",\n".join(json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in stops) + "]\n")
    print(f"{len(stops)} Pace stops, {os.path.getsize(OUT + 'stops.json') // 1000} KB")
    size = [os.path.getsize(os.path.join(OUT, rt + ".json")) for rt in out]
    print(f"{len(out)} Pace routes, {n} trips, {sum(size) // 1000} KB in all, the biggest {max(size) // 1000} KB")


if __name__ == "__main__":
    main()
