"""Records the bus half of the check-in voice, for Explore (same free voice, sound and pack format as build_voice.py).

  voice/bus/, voice/pace/     one folder for each agency
    core.mp3                  "Checking in on", "Next stop,", "in about N minutes." and the late line
    <route>.mp3               "the 9 Ashland bus." and "It's headed to X." for every place the timetable sends that route
    manifest.json             where each piece starts and how long it is
  voice/fly/                  Explore taking off, for trains too
    core.mp3                  "Let's catch a Metra train."
    <place>.mp3               "Heading way up north to Wilmette.": every way of getting to a neighborhood or town (places.json)
Pieces are named after what the live feed calls the place (vslug), so a place with a new name is left out, never guessed.
CTA's stops (busstops.json) are named by their cross street, as the bus itself does: st_xx.mp3, by the first two letters.
Pace's aren't recorded (over 5,000 street names).

Run:  python3 tools/build_bus_voice.py <folder with kokoro-v1.0.onnx + voices-v1.0.bin> [bus|pace|fly] [say] [only=core,st_]
      "say" prints every sentence instead of recording it; "only" records just the packs that start that way, keeping the rest.
"""
import collections, csv, glob, io, json, os, re, subprocess, sys, tempfile, urllib.request, zipfile
from multiprocessing import Pool
import numpy as np
from num2words import num2words
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pronounce import needs_fix, phonemes

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
FEED = {"bus": "https://www.transitchicago.com/downloads/sch_data/google_transit.zip", "pace": "https://www.pacebus.com/gtfsdownload"}
SPEED = 0.88                                   # these four match build_voice.py
SOFTEN = ("lowpass=f=7000,equalizer=f=6500:t=q:w=1.5:g=-5,equalizer=f=250:t=q:w=1:g=2,"
          "acompressor=threshold=-22dB:ratio=2.5:attack=15:release=200,volume=-3dB")
WAY = {"midn": "Heading north, up to", "mids": "Heading south, down to", "midw": "Heading west, out to", "mide": "Swinging east, over to",
       "farn0": "Heading way up north to", "fars0": "Heading way down south to", "farw0": "Going all the way out west to", "fare0": "Going all the way back east to",
       "farn1": "All the way up north to", "fars1": "A proper trek down south to", "farw1": "A proper trek out west to", "fare1": "A long way back east to"}
LEAD, TAIL, GAP = 0.06, 0.10, 0.25
WORDS = {"St": "Street", "Ave": "Avenue", "Rd": "Road", "Dr": "Drive", "Pl": "Place", "Blvd": "Boulevard", "Ln": "Lane", "Ct": "Court", "Pkwy": "Parkway",
         "Hwy": "Highway", "Rte": "Route", "Rt": "Route", "Ctr": "Center", "Bldg": "Building", "TC": "Transit Center", "Hgts": "Heights", "Apts": "Apartments",
         "Ent": "Entrance", "N": "North", "S": "South", "E": "East", "W": "West", "H.S": "High School", "FORD": "Ford", "CITY": "City",
         "IMD": "I M D", "MMF": "M M F", "UPS": "U P S", "Ups": "U P S", "HS": "High School", "Sb": "Southbound", "Sreeet": "Street", "ETHS": "E T H S", "CLC": "C L C", "UChicago": "U Chicago", "Wal-Mart": "Walmart", "Park-n-Ride": "Park and Ride", "Park-N-Ride": "Park and Ride"}


def vslug(s):                                  # must match the page
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")


def digits(n):
    """how riders say a route: 9 nine, 82 eighty-two, 103 one oh three, 270 two seventy, 100 one hundred"""
    n = int(n)
    if n < 100 or n % 100 == 0:
        return num2words(n)
    return num2words(n // 100) + (" oh " if n % 100 < 10 else " ") + num2words(n % 100)


def number(rt):
    return " ".join(digits(p) if p.isdigit() else " ".join(p) for p in re.findall(r"\d+|[A-Z]+", rt))


def say(s):
    s = re.sub(r"\s*\([^)]*\)?", "", s)                                     # notes for drivers and street addresses
    s = re.sub(r"\s*(- )?(Bus Stop|Terminal Bay|Bay) [A-Z\d]{1,2}$", "", s)            # which bay is no use from the air
    s = re.sub(r"^St\.? |\bSt\.? (?=Louis|Joseph|Charles)", "Saint ", s)
    s = re.sub(r"\bI-(\d+)", lambda m: "I " + num2words(int(m[1])), s)
    s = re.sub(r"\b(\d+)(st|nd|rd|th)\b", lambda m: num2words(int(m[1]), to="ordinal").replace(" and ", " ").replace("-", " ").capitalize(), s)
    s = re.sub(r"\b(" + "|".join(re.escape(w) for w in sorted(WORDS, key=len, reverse=True)) + r")\b(?!['’])\.?", lambda m: WORDS[m[1]], s)
    s = re.sub(r"\b\d{3,5}\b", lambda m: (num2words(int(m[0])) if int(m[0]) % 1000 == 0 else num2words(int(m[0][:-2])) + " hundred") if m[0][-2:] == "00" else f"{digits(m[0][:-2])} {num2words(int(m[0][-2:]))}", s)
    s = re.sub(r"\bU\. of\b", "U of", re.sub(r"\s*#\d+", "", s))
    s = re.sub(r"\s*[/&]\s*", " and ", re.sub(r"\s+[-–]\s*", ", ", s)).replace("-", " ")
    return re.sub(r"\s+", " ", s).strip(" ,.")


def cross(name):                               # must match crossOf in checkins.js: "Damen & Addison (Brown Line)" -> Addison
    return re.sub(r"\s*\([^)]*\)?", "", name.split(" & ")[-1]).strip()


def feed(sys_, *names):
    path = os.path.join(tempfile.gettempdir(), f"nitabot-{sys_}-gtfs.zip")
    if not os.path.exists(path):
        urllib.request.urlretrieve(FEED[sys_], path)
    z = zipfile.ZipFile(path)
    return [csv.DictReader(io.TextIOWrapper(z.open(n), "utf-8-sig")) for n in names]


def far_ways():
    """{place: the (mid or far, n/s/e/w) flights that often end there}: Wilmette is hardly ever reached by flying south"""
    mid, n = {}, collections.defaultdict(collections.Counter)
    for name, rings in json.load(open(os.path.join(ROOT, "places.json"))):
        r = max(rings, key=len); xy = np.cumsum(np.array(r).reshape(-1, 2), axis=0) / 1e4
        mid.setdefault(name, (xy.min(0) + xy.max(0)) / 2)
    for a, p in mid.items():
        for b, q in mid.items():
            dx, dy = (q - p) * (82.9, 111.2)                                 # km
            if np.hypot(dx, dy) >= 10:                                       # as HOP and HAUL in checkins.js
                n[b][("far" if np.hypot(dx, dy) >= 22 else "mid", ("n" if dy > 0 else "s") if abs(dy) >= abs(dx) else ("e" if dx > 0 else "w"))] += 1
    return {b: [k for k, v in sorted(c.items()) if v > .15 * sum(u for q, u in c.items() if q[0] == k[0])] for b, c in n.items()}


def fly_packs():
    """Explore's take-off lines: whole sentences, one file per place, so they never sound spliced. Then what it's off to see."""
    lines = json.load(open(os.path.join(ROOT, "data", "network.json")))["lines"]
    go = {"bus": "CTA bus", "pace": "Pace bus", "metra": "Metra train", **{k: f"{L['name']} train" for k, L in lines.items()}}
    a = lambda t: f"{'an' if t[0] in 'AEIO' else 'a'} {t}"
    out = {"core": [("long_0", "This is a long one."), ("long_1", "This one's a bit of a trip.")] + [x for k, t in go.items() for x in (
        (f"see_{k}_0", f"Let's catch {a(t)}."), (f"see_{k}_1", f"We'll hop on {a(t)}."), (f"fly_{k}_0", f"Let's fly over to {a(t)}."), (f"fly_{k}_1", f"Let's check out this {t}."))]}
    for name, ways in far_ways().items():
        p = say(name)
        out[vslug(name)] = [("first", f"Let's start in {p}."), ("same", f"Sticking around {p}."), ("next_0", f"Right next door, in {p}."), ("next_1", f"Next one over, {p}."), ("next_2", f"Just around the corner, in {p}."),
                            ("near_0", f"Just a short hop over to {p}."), ("near_1", f"Popping over to {p}."),
                            *((f"mid_{d}", WAY["mid" + d] + f" {p}.") for far, d in ways if far == "mid"),
                            *((f"far_{d}_{v}", WAY[f"far{d}{v}"] + f" {p}.") for far, d in ways if far == "far" for v in (0, 1))]
    return out


def packs(sys_):
    """{pack: [(key, text)]}"""
    if sys_ == "fly":
        return fly_packs()
    agency = "CTA says it's running late." if sys_ == "bus" else "It's running late, by Pace's times."
    out = {"core": [("op_0", "Checking in on"), ("op_1", "Let's ride along with"), ("s_dly", agency), ("ns", "Next stop,"),
                    ("t_now", "coming up now."), ("t_1", "in about a minute."), *((f"t_{n}", f"in about {num2words(n)} minutes.") for n in range(2, 31))]}
    if sys_ == "bus":
        for c in sorted({cross(s[1]) for s in json.load(open(os.path.join(ROOT, "busstops.json")))}):
            out.setdefault("st_" + vslug(c)[:2], []).append((vslug(c), say(re.sub(r"^(\d+)([NSEW]) ", r"\1 \2 ", c)) + ","))
        routes, trips, times = feed(sys_, "routes.txt", "trips.txt", "stop_times.txt")
        names = {r["route_id"]: r["route_long_name"].strip() for r in routes if r["route_type"] == "3"}
        trip = {t["trip_id"]: t["route_id"] for t in trips if t["route_id"] in names}
        to = collections.defaultdict(set)
        for t in times:
            if t["trip_id"] in trip:
                to[trip[t["trip_id"]]].add(t["stop_headsign"])
    else:                                      # the page takes a Pace bus's end stop from these same files
        names = {r["route_short_name"] or r["route_id"]: r["route_long_name"].strip() for r in feed(sys_, "routes.txt")[0]}
        to = {os.path.basename(f)[:-5]: {p["to"] for p in json.load(open(f))["paths"]} for f in glob.glob(os.path.join(ROOT, "pace", "*.json"))}
    for rt, places in sorted(to.items()):
        name = names.get(rt, "")
        if sys_ == "pace":
            who = f"a Pace {say(name)} bus." if name.startswith("Pulse") else f"Pace route {number(rt)}, {say(name)}."
        elif not name or re.match(re.sub(r"\D", "", rt) + r"(st|nd|rd|th)\b", name):    # "the 47 47th bus" helps nobody
            who = f"the number {number(rt)} bus."
        else:
            who = f"the {number(rt)} {say({'North': 'North Avenue'}.get(name, name))} bus.".replace("Bus bus", "bus")
        out[rt] = [("rt", who)] + [(f"to_{vslug(p)}", f"It's headed to {say(p)}.") for p in sorted(places) if p]
    return out


def start(model):
    global k, VOICE
    from kokoro_onnx import Kokoro
    import onnxruntime as rt
    one = rt.SessionOptions(); one.intra_op_num_threads = 1        # one core each, or the four of them fight over all of them
    k = Kokoro.from_session(rt.InferenceSession(os.path.join(model, "kokoro-v1.0.onnx"), one, providers=["CPUExecutionProvider"]), os.path.join(model, "voices-v1.0.bin"))
    VOICE = k.get_voice_style("af_heart") * 0.7 + k.get_voice_style("af_nicole") * 0.3


def render(text, speed=SPEED):                              # as build_voice.py: trimmed, every piece at the same loudness
    fix = needs_fix(text)
    a, sr = k.create(phonemes(k, text) if fix else text, voice=VOICE, speed=speed, lang="en-us", is_phonemes=fix)
    nz = np.where(np.abs(a) > 0.008)[0]
    a = a[max(0, nz[0] - int(sr * .02)):nz[-1] + int(sr * .06)] if len(nz) else a
    return np.clip(a * min(4.0, 0.075 / (np.sqrt(np.mean(a ** 2)) or 1)), -.98, .98), sr


def pack(job):
    import soundfile as sf
    sys_, name, items = job
    parts, idx, t = [], {}, 0.0
    for key, text in items:
        a, sr = render(text, 1.0 if sys_ == "fly" else SPEED)                  # a little brisker: it is on its way somewhere
        n = LEAD + len(a) / sr + TAIL
        idx[key] = [round(t, 3), round(n, 3)]
        parts += [np.zeros(int(sr * LEAD)), a, np.zeros(int(sr * (TAIL + GAP)))]
        t += n + GAP
    wav = os.path.join(tempfile.gettempdir(), f"busvoice-{sys_}-{name}.wav")
    sf.write(wav, np.concatenate(parts), sr)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-af", SOFTEN, "-ac", "1", "-ar", "24000", "-b:a", "32k" if sys_ == "fly" else "48k",
                    os.path.join(ROOT, "voice", sys_, f"{name}.mp3")], check=True)
    os.remove(wav)
    return name, idx


if __name__ == "__main__":
    model, only = sys.argv[1], [a for a in sys.argv[2:] if a in (*FEED, "fly")] or [*FEED, "fly"]
    some = tuple(x for a in sys.argv if a.startswith("only=") for x in a[5:].split(","))
    for sys_ in only:
        P = {k: v for k, v in packs(sys_).items() if not some or k.startswith(some)}
        if "say" in sys.argv:
            print("\n".join(f"{sys_} {n}: " + " ".join(t for _, t in items) for n, items in P.items()))
            continue
        os.makedirs(os.path.join(ROOT, "voice", sys_), exist_ok=True)
        with Pool(4, start, (model,)) as pool:
            idx = dict(pool.imap_unordered(pack, [(sys_, n, i) for n, i in P.items()]))
        man = os.path.join(ROOT, "voice", sys_, "manifest.json")
        old = json.load(open(man)) if some and os.path.exists(man) else {"core": {}, "lines": {}}
        core = idx.pop("core", old["core"])
        json.dump({"core": core, "lines": dict(sorted({**old["lines"], **idx}.items()))}, open(man, "w"), separators=(",", ":"))
        print(f"{sys_}: {len(P)} packs, {sum(map(len, P.values()))} pieces")
