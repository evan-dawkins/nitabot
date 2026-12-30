"""Builds night.json: when each night begins and ends on the CTA, from its official timetable (GTFS), for night mode.

It's night while fewer than half of the day's routes, 'L' and bus, have anything out on the road. That is about midnight to 5 AM,
and different on weekends and holidays. The page asks which lines are really asleep from the live trains, not from this.
[[start, end], ...] in Chicago time, as YYYYMMDDHHMM. Run from the repo root:   python3 tools/build_night.py [google_transit.zip]
"""
import collections, csv, datetime, io, json, os, sys, tempfile, urllib.request, zipfile
from build_busstops import URL, rows

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "night.json")
DAY = 1440


def build(path, days=60, today=None):
    z = zipfile.ZipFile(path)
    today = today or (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=6)).date()
    trip = {t["trip_id"]: (t["route_id"], t["service_id"]) for t in rows(z, "trips.txt")}
    span = {}                                                               # trip -> first and last minute, past 1440 for after midnight
    with z.open("stop_times.txt") as f:
        rd = csv.reader(io.TextIOWrapper(f, "utf-8-sig")); h = next(rd); ti, ai = h.index("trip_id"), h.index("arrival_time")
        for r in rd:
            m = int(r[ai][:-6]) * 60 + int(r[ai][-5:-3]); s = span.get(r[ti])
            span[r[ti]] = (min(s[0], m), max(s[1], m)) if s else (m, m)
    out = collections.defaultdict(lambda: collections.defaultdict(set))      # service -> route -> its trips' spans
    for t, (rt, sid) in trip.items():
        if t in span:
            out[sid][rt].add(span[t])
    cal, extra = list(rows(z, "calendar.txt")), collections.defaultdict(dict)
    for r in rows(z, "calendar_dates.txt"):
        extra[r["date"]][r["service_id"]] = r["exception_type"] == "1"

    def service(d):
        k = d.strftime("%Y%m%d"); s = {c["service_id"] for c in cal if c[d.strftime("%A").lower()] == "1" and c["start_date"] <= k <= c["end_date"]}
        return {i for i in s | set(extra[k]) if extra[k].get(i, True)}

    def busy(d):                                                            # how many routes are out, each minute from noon to noon
        on = collections.defaultdict(lambda: bytearray(DAY))
        for back, off in ((-1, -DAY), (0, 0), (1, DAY)):
            for sid in service(d + datetime.timedelta(back)):
                for rt, spans in out[sid].items():
                    for a, b in spans:
                        a, b = max(a + off - 720, 0), min(b + off - 720, DAY - 1)
                        if a <= b:
                            on[rt][a:b + 1] = b"\1" * (b - a + 1)
        return [sum(m) for m in zip(*on.values())]
    nights = []
    for i in range(-1, days):
        d = today + datetime.timedelta(i)
        if not (service(d) and service(d + datetime.timedelta(1))):
            break                                                           # the timetable ends here
        n = busy(d); half = max(n) / 2; low = [x < half for x in n]; at = 900   # 3 AM
        if not low[at]:
            continue
        a = at
        while a and low[a - 1]: a -= 1
        b = at
        while b < DAY and low[b]: b += 1
        noon = datetime.datetime.combine(d, datetime.time(12))
        nights.append([(noon + datetime.timedelta(minutes=m)).strftime("%Y%m%d%H%M") for m in (a, b)])
    return nights


def main():
    if len(sys.argv) > 1:
        nights = build(sys.argv[1])
    else:
        with tempfile.NamedTemporaryFile(suffix=".zip") as f:
            with urllib.request.urlopen(URL, timeout=120) as r:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            f.flush()
            nights = build(f.name)
    assert len(nights) >= 7 and all(a[8:] > "2100" or a[8:] < "0300" for a, _ in nights) and all("0330" < b[8:] < "0900" for _, b in nights), f"these nights look wrong, keeping the old list: {nights[:9]}"
    open(OUT, "w").write("[" + ",\n".join(json.dumps(n, separators=(",", ":")) for n in nights) + "]\n")
    print(f"{len(nights)} nights, {nights[0]} to {nights[-1]}")


if __name__ == "__main__":
    main()
