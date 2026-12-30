# NITABot source

`index.html` at the top of the repo is **generated**. Don't edit it by hand: the next build overwrites it. Edit the files here instead.

`classic.html` is generated too: it is `classic/page.html`, the whole page as it was on December 24, 2026 (flat SVG map and arrows), with fresh map data. Desk Glance shows it (`index.html?dashboard` goes there), and so does any browser without WebGL 2. It is frozen on purpose, so changes to the main page can't reach Desk Glance; don't change it unless Desk Glance needs it.

## Build

From the repo root:

```
python3 tools/build.py && python3 tools/build_layout.py
```

`tools/build.py` joins the files listed in `PARTS`, in that order, into `index.html` with an empty map, and copies `classic/page.html` to `classic.html`. `tools/build_layout.py` then bakes the map into both (`data/network.json`, between `/*NET:BEGIN*/` and `/*NET:END*/`).

## Where this came from

Phase A split CTABot's published page into these files without changing a byte: before the NITABot renaming, the build reproduced CTABot's `index.html` exactly (CTABot commit `73ce1fb`). NITABot no longer patches MetraBot's or CTABot's pages; changes are made here.

## The files (in page order)

| File | What it holds today |
| --- | --- |
| `shell/head.html` | Page head: title, meta tags, icons, fonts; sends `?dashboard` and browsers without WebGL 2 to `classic.html` |
| `shell/styles.css` | All styles (still inside the page's `<style>` tag) |
| `holiday/christmas.css` | Christmas theme styles |
| `shell/body.html` | Page markup: header, panels, welcome guide, cards |
| `core/prologue.js` | Opens the main script: helpers, Worker address |
| `systems/cta/network.js` | CTA network data and line list |
| `core/geometry.js` | Map projection and track maths |
| `layers/basemap.js` | Lake Michigan, towns, street grid, track drawing |
| `core/camera.js` | Pan and zoom, sound, themes, welcome guide |
| `core/labels.js` | Station label placement |
| `core/linefocus.js` | The line bar and line solo |
| `systems/cta/trains.js` | Train markers, CTA feed, GPS matching, polling |
| `systems/cta/alerts.js` | Service alerts, simulated mode, header status, tooltips, train card |
| `systems/cta/times.js` | CTA arrival times |
| `systems/metra/feed.js` | Metra's feed: GPS positions, trip predictions, alerts; turns Metra trains into the shared train shape |
| `systems/metra/board.js` | Departure boards for Ogilvie, Union Station, LaSalle St and Millennium (from `schedule.json`) |
| `core/favorites.js` | Favorite stations, station sheet, mood ticker |
| `core/nearme.js` | "Stations near me" in the search panel, and the dot where you are |
| `core/chase.js` | Train of the moment |
| `core/checkins.js` | Voice check-ins and the L's sentences (clips in `voice/cta/`) |
| `systems/metra/checkins.js` | Metra's check-in sentences (clips in `voice/metra/`, from MetraBot) |
| `layers/ats.js` | O'Hare airport train (simulated, labelled) |
| `layers/satellite.js` | The three backgrounds (drawn, streets, satellite), and USGS photos for the simple map |
| `layers/glmap.js` | The map itself: MapLibre and three.js, from `vendor/`, under the stations and trains |
| `layers/trains3d.js` | The new trains' 3D cars, built from boxes: an 'L' train and a Metra train |
| `holiday/christmas.js` | Christmas theme, December 24 and 25 in Chicago: snow, lights, hats (`?xmas=1` / `?xmas=0` to preview) |
| `core/night.js` | Night mode: when it's night (`night.json`), and which lines are asleep |
| `core/main.js` | Main loop and start-up |
| `shell/end.html` | Closes the page |

The folder names say where each part is headed: `core/` for what both systems share, `systems/` for one system's feed and wording. Some `core/` files still hold CTA wording, and some `systems/cta/` files still hold shared train code; Phase C separates them as Metra is added.

Saved settings use `nitabot.*` keys in browser storage, so they never collide with MetraBot's (`metrabot.*`) or CTABot's (`ctabot.*`), which share the same site address.
