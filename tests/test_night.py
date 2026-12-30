"""Night mode: it comes on and goes off by CTA's timetable (night.json), lines with no trains fade while the rest glow, a silent
feed puts nothing to sleep, and N or the View menu overrides it. Mock Worker, software graphics; a real night isn't tested.

Run from the repo root:   python3 tests/test_night.py
"""
import datetime, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_newmap as N
import test_page as T
from playwright.sync_api import sync_playwright
from zoneinfo import ZoneInfo

check, results = N.check, N.results
STATE = "()=>({on:__cta.nightOn,theme:document.documentElement.dataset.theme,late:document.documentElement.hasAttribute('data-night'),buses:busBtn.getAttribute('aria-pressed'),kept:localStorage.getItem('nitabot.night')})"
# only these lines still have trains, and the others last had one long ago
ONLY = """keep=>{for(let i=__cta.trains.length-1;i>=0;i--){const t=__cta.trains[i];if(!keep.includes(t.L.key)){t.g.remove();t.trail.g.remove();t.gone=true;__cta.trains.splice(i,1)}}
  for(const k in __cta.lineSeen)if(!keep.includes(k))__cta.lineSeen[k]=1;__cta.nightTick()}"""


def nights(*spans):
    """night.json with nights that begin and end so many minutes from now"""
    now = datetime.datetime.now(ZoneInfo("America/Chicago")); at = lambda m: (now + datetime.timedelta(minutes=m)).strftime("%Y%m%d%H%M")
    return lambda pg: pg.route("**/night.json*", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps([[at(a), at(b)] for a, b in spans])))


def main():
    n = json.load(open(os.path.join(T.ROOT, "night.json")))
    check("night.json: at least a week of nights in order, each starting late and ending by 9 AM", len(n) >= 7 and n == sorted(n) and all(a < b and (a[8:] > "2100" or a[8:] < "0300") and "0330" < b[8:] < "0900" for a, b in n), f"{len(n)} nights")
    srv = T.serve(); port = srv.server_address[1]
    with sync_playwright() as p:
        br = p.chromium.launch(args=N.GPU)
        pg, errs = N.open_at(br, port, color_scheme="light", setup=nights((-60, 120))); E = pg.evaluate
        pg.wait_for_function("__cta.nightOn", timeout=5000); r = E(STATE); check("at night it comes on by itself: dark, with the buses that are out", r["theme"] == "dark" and r["late"] and r["buses"] == "true", str(r))
        E(ONLY, ["red", "blue"]); pg.wait_for_function("__gl.tracks.every(t=>[0,1,.18].includes(t.k)&&[0,1].includes(t.g))", timeout=15000)
        r = E("({z:[...__cta.asleep],t:Object.fromEntries(__gl.tracks.map(t=>[t.key,[+t.k.toFixed(2),+t.g.toFixed(2)]])),stn:['40900','40460'].map(i=>__cta.STN.get(i)&&__cta.STN.get(i).g.classList.contains('asleep')),lbl:document.querySelectorAll('text.lbl.asleep').length})")
        check("lines with trains glow, the rest fade", r["t"]["red"][0] == 1 and r["t"]["red"][1] > .9 and r["t"]["brn"][0] < .25 and r["t"]["brn"][1] < .05 and not {"red", "blue"} & set(r["z"]) and len(r["z"]) == 17, str(r["t"]))
        check("so do the stations only they serve, and their names; Howard stays lit", r["stn"] == [False, True] and r["lbl"] > 5, str(r["stn"]) + str(r["lbl"]))
        pg.keyboard.press("n"); pg.wait_for_timeout(400); r = E(STATE); check("N turns it off: the light map is back, and so is your choice about buses", not r["on"] and r["theme"] == "light" and not r["late"] and r["buses"] == "false" and E("document.querySelectorAll('.asleep').length") == 0, str(r))
        pg.wait_for_timeout(2500); check("and it stays off for the rest of the night", not E("__cta.nightOn"))
        E("Date.now=(o=>()=>o()+130*60000)(Date.now)"); pg.wait_for_timeout(2300); E("Date.now=(o=>()=>o()-130*60000)(Date.now)"); pg.wait_for_function("__cta.nightOn", timeout=5000); check("the next night it comes on again", True)
        check("no page errors", not errs, "; ".join(errs[:2])); pg.context.close()

        pg, errs = N.open_at(br, port, color_scheme="light", setup=nights((300, 600))); E = pg.evaluate; pg.wait_for_timeout(1500); check("by day it's off", not E("__cta.nightOn"))
        pg.click("#snd"); pg.click("[data-v=night]"); pg.wait_for_timeout(700); r = E(STATE); check("the View menu turns it on at any hour", r["on"] and r["theme"] == "dark" and pg.get_attribute("[data-v=night]", "aria-checked") == "true", str(r)); pg.keyboard.press("Escape")
        pg.keyboard.press("t"); pg.wait_for_timeout(700); pg.keyboard.press("n"); pg.wait_for_timeout(300); check("a theme picked during the night is kept", E(STATE)["theme"] == "light")
        E("()=>{for(const t of __cta.trains)t.gone=true;for(const k in __cta.lineSeen)__cta.lineSeen[k]=1;Date.now=(o=>()=>o()+3600e3)(Date.now)}"); pg.keyboard.press("n"); pg.wait_for_timeout(300)
        check("a feed that has gone quiet puts no line to sleep", E("__cta.nightOn") and E("__cta.asleep.size") == 0, str(E("[...__cta.asleep]"))); check("by day: no page errors", not errs, "; ".join(errs[:2])); pg.context.close()

        pg, errs = N.open_at(br, port, setup=lambda pg: pg.route("**/night.json*", lambda r: r.fulfill(status=500, body="no"))); pg.keyboard.press("n"); pg.wait_for_timeout(300)
        check("if the list of nights won't load, N still works", pg.evaluate("__cta.nightOn") and not errs, "; ".join(errs[:2])); pg.context.close(); br.close()
    srv.shutdown(); bad = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(bad)} of {len(results)} night checks passed (mock Worker, software graphics; a real night not tested)"); sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
