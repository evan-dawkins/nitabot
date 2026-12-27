"""Builds busstops.json: every CTA bus stop with its direction and routes, from CTA's official timetable (GTFS).

The page downloads it only when you search or pick a bus stop. Each row: [stop number, name, direction, lat, lon, routes].
Run from the repo root:   python3 tools/build_busstops.py [google_transit.zip]
"""
import csv, io, json, os, re, sys, tempfile, urllib.request, zipfile

URL = "https://www.transitchicago.com/downloads/sch_data/google_transit.zip"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "busstops.json")
DIRS = {"Northbound": "N", "Southbound": "S", "Eastbound": "E", "Westbound": "W", "Northeastbound": "NE", "Northwestbound": "NW", "Southeastbound": "SE", "Southwestbound": "SW"}


def rows(z, name):
    return csv.DictReader(io.TextIOWrapper(z.open(name), "utf-8-sig"))


def build(path):
    z = zipfile.ZipFile(path)
    bus = {r["route_id"]: r["route_short_name"].strip() or r["route_id"] for r in rows(z, "routes.txt") if r["route_type"] == "3"}
    trip = {t["trip_id"]: bus[t["route_id"]] for t in rows(z, "trips.txt") if t["route_id"] in bus}
    routes = {}
    for s in rows(z, "stop_times.txt"):
        rt = trip.get(s["trip_id"])
        if rt:
            routes.setdefault(s["stop_id"], set()).add(rt)
    key = lambda rt: (int(re.sub(r"\D", "", rt) or 0), rt)                      # 9, X9, 10
    out = []
    for s in rows(z, "stops.txt"):
        if s["stop_id"] in routes:
            side = next((DIRS[w] for w in s["stop_desc"].split(", ") if w in DIRS), "")
            out.append([s["stop_id"], " ".join(s["stop_name"].split()), side, round(float(s["stop_lat"]), 5), round(float(s["stop_lon"]), 5), ",".join(sorted(routes[s["stop_id"]], key=key))])
    return sorted(out, key=lambda r: int(r[0]))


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
    assert len(out) > 8000 and sum(1 for r in out if r[2]) > len(out) * .9, f"only {len(out)} stops: keeping the old list"
    open(OUT, "w", encoding="utf-8").write("[" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in out) + "]\n")
    print(f"{len(out)} bus stops, {os.path.getsize(OUT) // 1000} KB")


if __name__ == "__main__":
    main()
