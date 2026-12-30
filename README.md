# NITABot

Every CTA 'L' and Metra train in Chicagoland, live, on one map.

### [Open the live map](https://evan-dawkins.github.io/nitabot/)

Free, on a phone or a computer. Nothing to install, no account.

![Riding along with a Red Line train over satellite photos](docs/2026-12-24-ride.jpg)

I built it to leave running on a second screen, like a fish tank, and to be handy when you actually need to catch a train. Trains move smoothly, about where they should be right now, based on their latest reports. If a train's data stops making sense, NITABot holds it in place instead of guessing where it went.

## What you can do

- **Find your train.** Tap one to see where it's headed and its next stops.
- **Ride along.** Hit **Follow** on a train, or leave the map alone for a couple of minutes and it picks one for you. A voice checks in now and then.
- **Explore.** Press the compass button (or `E`) and the camera flies around the whole area: 30 seconds with a train or bus, picked at random, then on to the next. A voice tells you which neighborhood or town it's flying to and how far off it is, which one it is, where it's headed and its next stop. **Exit** or `Esc` stops it.
- **Add the buses.** The bus button shows every CTA bus, and Pace's suburban buses in blue: dots from far out, route numbers closer in, 3D buses up close. Tap one for its next stops and its route, or follow it. Buses always show while you ride along.
- **Find what's near you.** Open search and tap **Stations near me** for the closest stations and bus stops, with how far each one is in a straight line. Your browser asks first, and your location stays on your device.
- **Find a bus stop.** CTA's or Pace's. Search its two streets, like "Damen Addison", or tap one of a bus's next stops. See its next buses, and save up to 5 stops next to your stations.
- **Watch the night.** When most routes have stopped, by CTA's own timetable, the map goes dark: the lines still running glow, the rest fade, and the buses that are out show up. `N` turns it on or off whenever you like.
- **Check a station.** Tap it for its next trains. Metra's downtown terminals show a full departure board, and ☆ saves up to 5 stations. On a phone, your saved stations sit along the bottom with their next trains each way.
- **See what's wrong.** CTA and Metra alerts are sorted into delays, disruptions, elevators and planned work.
- **Focus on one line** with the bar at the bottom.
- **Plan a transfer.** White markers show where you can change trains. Dotted paths are short walks between stations.

<p>
  <img src="docs/2026-12-24-home.jpg" alt="The street map: L and Metra trains around Chicago, each with its line's sign" width="73%">
  <img src="docs/2026-12-24-phone.jpg" alt="NITABot on a phone" width="21%">
</p>

## Make it yours

The View button at the top changes how it looks and sounds:

| Setting | Choices | Key |
| --- | --- | --- |
| Map | Streets or satellite photos | `S` |
| Trains | Line signs that turn into 3D trains up close, or plain arrows | `C` |
| Buses | On or off | `B` |
| Theme | Light or dark | `T` |
| Sound | Brown noise, water, sonar or off | `M` mutes |

The `?` button opens the guide, with the map key and the rest of the shortcuts.

![The street map around the Loop, with 3D trains on the tracks](docs/2026-12-24-street.jpg)

## Good to know

- CTA and Metra send positions about every 30 seconds, and each one is already a little old when it arrives. NITABot works out where the train should be by now and drives it there, speeding up and braking like a real one. That makes its spot a good estimate, not an exact one.
- An 'L' train goes no farther than its next station until a new report comes in. A Metra train follows Metra's own predicted stop times, pauses at its stops, and skips the ones an express skips.
- Buses glide between real reports and never run ahead of them.
- A small amber dot on a train means CTA or Metra says it's running late. Tap the train to see more.
- A grey train or bus hasn't reported in a few minutes. It waits where it is until it does.
- If Metra's data stops, a banner says so. The 'L' keeps working on its own.
- 3D trains all have the same number of cars. That's for looks: the feeds don't say how long a train is.
- The little people getting on and off, and the doors that open for them, are for looks too: the feeds don't count riders. Buses pause at the stops they pass when there's time between two reports, but the feed doesn't say which stops they really made.
- The O'Hare airport train is simulated, because it has no live data, and it's labelled that way. You can follow one too.
- Check [CTA](https://www.transitchicago.com/) and [Metra](https://metra.com/) before you travel.

## How it started

NITABot was two projects: MetraBot, a live Metra map, and CTABot, a live map of the 'L'. Putting both on one real map shows how they fit together. Start downtown, then zoom out and watch Metra stretch from Kenosha to University Park while the 'L' fades into the background.

## The fine print

NITABot is an unofficial personal project made for fun and is not affiliated with NITA. It isn't affiliated with the CTA, Metra, Pace or the RTA either. Train positions and times come from CTA's public Train Tracker data and Metra's public data feeds, and buses from CTA's public Bus Tracker data and Pace's public data, provided as-is.

Map data: Chicago Transit Authority; Metra; US Census Bureau; City of Chicago (neighborhoods); OpenStreetMap contributors, via OpenMapTiles and OpenFreeMap (street map); USDA and USGS (satellite imagery). How the site handles your data, and the terms for using it: [privacy and terms](privacy.html). The screenshots show the real page with sample trains.

Made by Evan Dawkins. The [technical notes](docs/2026-10-25-technical-notes.md) explain how it works.
