# NITABot: technical notes

Moved here from the README on 2026-10-25 so the README can stay plain. Nothing below was changed.

**Status: live at https://evan-dawkins.github.io/nitabot/ (GitHub Pages, from `main`). Phases A–E done; no report card, by choice.** CTA 'L' and Metra trains share one real-geography map that opens on Chicago and zooms out to all of Metra. Metra's lines carry a rail stripe so they never read as L lines. Train cards, station times, Metra's downtown departure boards, both systems' alerts, voice check-ins for both, and checked CTA-Metra transfers.

## Run it

Open `index.html` in a browser. Live data comes through the same Cloudflare Worker that MetraBot and CTABot use.

## Build it

```
python3 tools/build.py && python3 tools/build_layout.py
```

See `src/README.md` for the source files.

## Test it

```
pip install playwright && python3 -m playwright install chromium
python3 tests/test_page.py
```

Everything at once, several suites at a time (about 5 minutes):

```
python3 tests/run_all.py
```

For the long-running checks (background tabs, request budget, memory, keyboard, phone; about 3 minutes):

```
python3 tests/test_hardening.py
```

More suites (each about a minute):

```
python3 tests/test_positions.py      # train-position rules: held jumps, confirmations, blips, stale, hidden, recovery
python3 tests/test_health_alerts.py  # Metra feed health (subtle mark, banner, recovery) and alert filters
python3 tests/test_redesign.py       # drag never selects, crisp pings, transfers, state lines, welcome guide, favicon
python3 tests/test_map_layers.py     # lake glints, satellite sharpness and reloading
python3 tests/test_phone.py          # the phone's opening screen: saved stations, Find my station, fewer names, line buttons tucked away
python3 tests/test_explore.py        # Explore: flights without jumps, who it picks, Exit and Esc, and that every line it can say is recorded
python3 tests/test_newmap.py         # the map: lines up with the markers, 3D trains, backgrounds, rides, and what happens without a graphics card
```

The tests run headless Chromium against a **mock** Worker with fake trains. They prove the page works with data shaped like the Worker's, not that the live feeds work. Screenshots land in `tests/out/`.

## Data

| File | From | Rebuilt by |
| --- | --- | --- |
| `data/stations.json` | CTA's GTFS timetable | `tools/build_stations.py`, weekly Action |
| `data/geo.json` | US Census TIGER shoreline and towns | `tools/build_geo.py` |
| `data/ats.json` | OpenStreetMap (O'Hare airport train) | `tools/build_ats.py` |
| `data/metra.json` | Metra's GTFS timetable (track shapes, stations) | `tools/build_metra.py`, weekly Action; checked by `tools/check_metra.py` and `tools/check_osm.py` |
| `schedule.json` | Metra's timetable, trimmed for the departure boards | `tools/build_schedule.py`, nightly Action |
| `data/network.json` | All of the above | `tools/build_layout.py` (+ `tools/layout_metra.py`) |
| `data/transfers.json` | CTA's station pages: CTA-Metra pairs, and CTA walks between two stations (`cta_pairs`); each entry quotes its page (checked 2026-10-25) | by hand |
| `data/states.json` | Illinois-Wisconsin, Illinois-Indiana and Indiana-Michigan lines from Census state outlines (the CC0 copy at github.com/unitedstates/districts), checked against the TIGER town edges in `geo.json` and census.gov's cb_2023 500k file | `tools/build_states.py`, map outlines Action |
| `voice/cta/` | Kokoro voice clips | `tools/build_voice.py` |
| `voice/metra/` | Kokoro voice clips (recorded for MetraBot) | `tools/build_voice_metra.py` |

Data: Chicago Transit Authority; Metra; US Census Bureau TIGER/Line and cartographic boundary files; OpenStreetMap contributors (ODbL); OpenFreeMap and OpenMapTiles (street map); USDA and USGS The National Map (satellite imagery).

### The map

MapLibre GL draws the land, water, streets and photos and three.js the tracks, tails and 3D trains, in one canvas under the SVG that holds the stations, names, markers and every tap (`src/layers/glmap.js`). The page's own camera (`vb`, `ROT`, `PITCH`) decides what's on screen; MapLibre is told where to look each frame. The SVG can still draw the lines and land, for the second or two while the libraries load and if the graphics card gives up. Both libraries are copies in `vendor/` (MapLibre GL JS 5.24.2, BSD; three.js r180, MIT), so nothing new is loaded from a CDN.

The street map is OpenFreeMap's Positron style (OpenStreetMap data, free, no key), the main map; S switches to satellite. If it doesn't answer, the page says so, shows plain land instead and asks again every 30 seconds. Where the graphics card can't run the new map there are no streets, so that land stands in too.

3D cars appear from about zoom 13.4, only for trains whose position and direction are sure, and their signs fade away; the rest keep their sign in grey or dashes. Each keeps to its own side of the line (right, or left on the Union Pacific lines), so trains pass side by side; ones that would still touch are drawn smaller, down to real size. Every train gets the same number of cars, because neither feed gives a length.

### Geography

Everything is projected the same way (`tools/build_layout.py`): equirectangular around 42.25 N, 88.20 W, 30 map units per km, from WGS84 latitude/longitude. The page then moves it all onto Web Mercator as it loads (`network.js`), so it fits map tiles exactly. Nothing is moved to make the map tidier: lines that share track are drawn side by side (a few metres apart on the ground, a line width apart on screen), and that offset is the only change. State lines come from Census outlines (`data/states.json`); the build records how far they sit from Census TIGER town edges (median 27 m on the Indiana line, 52 m on the Wisconsin line; the Action also measures them against census.gov's 1:500k file, saved as vs_census_m. That file isn't the source because it cuts Wolf Lake out of both states, leaving a gap in the Illinois-Indiana line). Where a state line runs into Lake Michigan, the lake is drawn over it. Attribution for all of it is in the line above; Census data is public domain, the @unitedstates copy is CC0, OpenStreetMap is ODbL.

### Transfers

A station that serves several lines under one id (CTA's station id, Metra's stop id) is an interchange by the agency's own data: a white pill with a dark outline. A walk between two different stations is drawn (a short white link between dark-outlined stations) only when a CTA station page names it; each entry in `data/transfers.json` quotes the page. A line crossing another, or two stations that are merely close, is not shown as a transfer.

## How a train's position is decided

Each train keeps the latest report exactly as it arrived, the last report NITABot trusts, and any report being checked (`src/systems/cta/trains.js`). A report is held back when it would mean an impossible trip from the trusted one (faster than 31 m/s on the L or 37 m/s on Metra, plus 700 m / 450 m of slack for CTA's signal-based positions and Metra's GPS), a hop between branches with neither report on shared track, or a step backwards (three in a row are needed). The marker waits at the trusted spot. The next report decides: back on course means the odd one was a blip; carrying on from it means it was real, and the train is placed there without a made-up path. A timer never accepts a report. A train with no confirmed report for 2.5 minutes turns grey; after 5 it leaves the map until one is confirmed. `__cta.posDiag()` in the browser console lists what was held, confirmed and dropped. These thresholds come from the trains' top speeds and the feeds' 30-second rhythm; they have been tested with simulated reports, not yet measured against a recorded day of live reports.

To measure how close the map is to the real trains, `tools/record_positions.py` records the live feeds and `tools/score_positions.py` replays them through the page and compares each drawn position with what the report for that moment said.

## Metra feed health

Every Metra answer is sorted by what it contains: fresh positions, an empty answer (normal overnight, never a failure), positions over 3 minutes old, Metra's own error, or no usable answer at all. The first miss shows a small "Metra" mark by the status with the time it happened. After 90 seconds without a usable update (three regular polls) and at least two misses in a row, a banner says Metra updates have stopped and how long ago the last good one was; it clears itself on the next good answer. CTA's status is separate. The Worker doesn't say whether Metra's upstream feed is fresh, so freshness is judged from each position's own GPS time.

## Launch steps (each one approved separately)

Steps 1–3 are done (2026-10-25).

1. **Create the repo**: github.com/new, name `nitabot`, Public, nothing ticked.
2. **First push** of this folder to `main`. On that push GitHub runs the data Actions once: CTA stations, Metra track (+ OpenStreetMap check), Lake Michigan and towns for the whole Metra area, the airport train, and the page build. Each saves its own commit.
3. **Turn on GitHub Pages**: Settings, Pages, Deploy from a branch, `main`, `/ (root)`. The site is then at https://evan-dawkins.github.io/nitabot/. The shared Worker already accepts this address; nothing changes there.
4. **Launch**: link it, or share the URL.

## Dashboard mode (`?dashboard`)

Added 2026-10-31 for Desk Glance, Evan's desk display, which frames `index.html?dashboard` as one slide of a slideshow. With it:
- **Metra only:** the 'L' is held at its faded ghost, and the train of the moment only rides Metra trains.
- **No interface:** no controls, welcome guide, hints, sound or voice, and always dark.
- **Talks to the frame:** each `{type:"nitabot:ride"}` message from the frame starts a new ride from the whole map, never the train before, a little closer in than the site's own ride. Once a second the page sends the frame `{type:"nitabot:state"}`: how many Metra trains can be ridden, when Metra last answered, and the ridden train's line, number, destination, next stop, minutes away and delay. Desk Glance draws its own card from that and skips the slide when nothing can be ridden.

Since 2026-12-24 this lives only in `classic.html`, the page frozen as it was that day (`src/classic/page.html`): `index.html?dashboard` forwards there, so Desk Glance needs no change. Tests: `python3 tests/test_dashboard.py`.

## Request budget

One NITABot tab, visible all day: about 6,500 requests a day to the shared Worker (CTA positions and Metra every 30 s, CTA alerts every 2 minutes), plus open station sheets. A hidden tab asks nothing. The Worker's free plan allows 100,000 a day across MetraBot, CTABot and NITABot together. A Desk Glance dashboard left on all day is one more always-visible NITABot tab (about 6,500 more).

## Buses

`src/layers/buses.js` shows every CTA and Pace bus on the new map. The simple map and Desk Glance have none.

`src/layers/people.js` draws the riders. They're made up, and only appear while a 3D train or bus stands at a stop: a train by its own plan (`stopLeft`), a bus by `busLegs`, which shares out the spare time between two reports among the stops on the way and still arrives when it would have.

The voice names the neighborhood or town Explore is flying to (`placeAt` and `flyLines` in `src/core/checkins.js`), worded by how far and which way it is: "Right next door, in Bartlett", "Heading way up north to Wilmette". Each line is one whole recording in `voice/fly/`, never spliced. The outlines are `places.json`, built by `tools/build_places.py` from the City of Chicago's neighborhoods and the Census Bureau's town borders; the names are recorded by `tools/build_bus_voice.py`. Outside every town it says only what it's flying to.

`src/core/explore.js` is Explore: it picks the next train or bus (Metra, 'L', CTA bus and Pace bus get equal turns, shuffled) and flies the camera there; the ride itself is `src/core/chase.js`, where `placeRideCap` keeps the caption over the vehicle, off the way ahead. Buses have their own voice clips in `voice/bus` and `voice/pace`, recorded by `tools/build_bus_voice.py` from each agency's timetable. A CTA bus's next stop is named by its cross street, from `busstops.json`; a Pace bus gives only the minutes. Run it again when routes, end points or stops change; until then a place with no clip is left out of what the voice says.

- **Data.** Buses come from CTA's Bus Tracker API through their own Cloudflare Worker, `nitabot-bus`. Its code is `workers/nitabot-bus.js`, pasted into Cloudflare by hand. The API key is the Worker's secret `CTA_BUS_KEY` and is never in this repo or the page. The trains' Worker isn't involved.
- **Pace.** Pace's live feed is GTFS-realtime at `tmweb.pacebus.com`, with no key. It isn't documented by Pace, and Pace's site says live data isn't for download, so it could stop without notice. Pages can't read it directly, so the Worker does. Without a changing `?t=` its server hands out a copy from hours ago. `/all` answers for both agencies, and either can be null; `/next?trip=` gives a Pace bus's next stops, and `/next?pstop=` a stop's next buses (found by a fast search through the whole arrivals file, about 2 ms at four times a Sunday's size). The feed has only trip numbers and stop ids: `pace/<route>.json` (`tools/build_pace.py`, weekly) has the paths, stop names and end stops, and is downloaded when you look at one of that route's buses. A trip newer than those files shows its route number only. `pacestops.json` (about 210 KB compressed) is the stop list, in the same shape as `busstops.json` and downloaded with it.
- **Limits.** CTA allows 100,000 requests a day per key. One refresh of all routes is 13 requests (10 routes each), and the Worker shares each answer for 25 seconds in each Cloudflare city, so one city refreshing nonstop uses about 37,000 a day. A tab showing buses asks the Worker about 2,900 times a day, plus a little for routes and stop times. That counts toward the same 100,000 a day Cloudflare allows all of this account's Workers.
- **When it asks.** Only while buses show: with the button on, or during a ride. Never in a background tab.
- **Missing answers.** If CTA doesn't answer for some routes, the Worker names them in `missing`, and their buses stay where they last reported instead of disappearing. Buses go hollow after 2.5 minutes without a report and leave the map after 5.
- **Stops.** `src/systems/cta/busstops.js`. `busstops.json` (about 160 KB compressed) lists every stop with its direction and routes. `tools/build_busstops.py` makes it from CTA's timetable, weekly, with the stations. The page downloads it only when you search or pick a stop. An open stop asks for its next buses every 30 seconds, a saved stop on a visible board every 60 (5 saved stops on a board left open all day: about 7,200 requests to the bus Worker). Saved stops are kept under `nitabot.busstops`, apart from the stations, because Desk Glance rewrites the stations' list.
- **Drawing.** Three.js draws them all in a few calls, so 1,500 buses add about 2 ms of script a frame in the test browser. Close in, a bus follows its route's own path (`/pattern`), asked for once per route path.
- **Tests.** `python3 tests/test_buses.py` for the page and `node tests/test_bus_worker.mjs` for the Worker, both against a pretend CTA.

## Night mode

`src/core/night.js`. The night begins when fewer than half of the day's CTA routes have anything on the road and ends when half are back (`night.json`, built weekly by `tools/build_night.py` from CTA's timetable, 60 days ahead). A line fades only once it has had no train on the live map for three minutes while its agency's feed is answering, so a late last train keeps its line lit and a silent feed puts nothing to sleep.
