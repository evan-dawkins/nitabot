"""NITABot "Stations near me": asks only when tapped, lists the closest stations and stops with how far they are, marks you
on the map, and says something useful when it can't. Headless Chromium against the MOCK Worker (tests/test_page.py).

Run from the repo root:   python3 tests/test_nearme.py
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_page as T
from playwright.sync_api import sync_playwright

results = []
ROWS = "[...document.querySelectorAll('#sres [role=option]')].map(e=>e.innerText.replace(/\\n+/g,' | '))"


def check(name, ok, detail=""):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))


def main():
    srv = T.serve(); port = srv.server_address[1]
    with sync_playwright() as p:
        br = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for name, phone in (("desktop", False), ("phone", True)):
            pg, errs = T.open_page(br, port, phone=phone); E = pg.evaluate; urls = []
            pg.on("request", lambda r: urls.append(r.url + (r.post_data or "")))
            pg.wait_for_function("__cta.trains.length > 10", timeout=20000)
            E("()=>{const g=navigator.geolocation,f=g.getCurrentPosition.bind(g);window.__asks=0;g.getCurrentPosition=(...a)=>{__asks++;return window.__geo?__geo(...a):f(...a)}}")
            tap = lambda: (pg.tap if phone else pg.click)("#sres .nearrow")
            msg = lambda: pg.inner_text("#nearmsg")
            pg.click("#searchBtn"); pg.wait_for_timeout(400)
            check(f"{name}: the search panel offers it first, and hasn't asked for your location", E(ROWS)[0].startswith("Stations near me") and E("__asks") == 0, str(E(ROWS)))
            tap(); pg.wait_for_function("nearmsg.textContent.includes('isn’t sharing')", timeout=8000)
            check(f"{name}: refused, it says how to allow it, and shows no dot", "Allow it" in msg() and E("document.getElementById('me').hidden") and E("__cta.me") is None, msg())
            pg.context.grant_permissions(["geolocation"]); pg.context.set_geolocation({"latitude": 41.9296, "longitude": -87.7078, "accuracy": 20})
            tap(); pg.wait_for_function("sres.innerText.includes('away')", timeout=8000); pg.wait_for_timeout(1500); r = E(ROWS)
            check(f"{name}: the closest station comes first, with how far it is", r[0].startswith("Logan Square") and "ft away" in r[0] and sum(" away" in x for x in r) == len(r) >= 5, str(r))
            order = E("""()=>{const d=s=>Math.hypot(s.xy[0]-__cta.me.xy[0],s.xy[1]-__cta.me.xy[1]);return[...__cta.STN.values()].sort((a,b)=>d(a)-d(b)).slice(0,5).map(s=>s.full)}""")
            check(f"{name}: those really are the five closest, 'L' and Metra", [x.split(" | ")[0] for x in r[:5]] == order, str(order))
            check(f"{name}: nothing is saved, and your spot is in no request", not E("Object.values(localStorage).some(v=>/41\\.92|87\\.70/.test(v))") and not any("41.929" in u or "87.707" in u for u in urls))
            pg.screenshot(path=os.path.join(T.OUT, f"near-{name}-list.png"))
            pg.tap("#sr0") if phone else pg.keyboard.press("Enter"); pg.wait_for_function("!!__cta.spopRec", timeout=6000); pg.wait_for_timeout(1500)
            r = E("()=>{const m=document.getElementById('me').getBoundingClientRect(),q=__cta.scr(__cta.me.xy),s=stage.getBoundingClientRect();return[__cta.spopRec&&__cta.spopRec.full,Math.hypot(m.x+m.width/2-s.x-q[0],m.y+m.height/2-s.y-q[1]),document.getElementById('me').hidden]}")
            check(f"{name}: picking one opens its card, with a dot where you are", r[0] and r[0].startswith("Logan Square") and r[1] < 1 and not r[2], str(r))
            pg.screenshot(path=os.path.join(T.OUT, f"near-{name}-map.png"))
            E("document.querySelector('#spop .x').click()"); pg.wait_for_timeout(300)
            pg.click("#searchBtn"); pg.wait_for_timeout(300); tap(); pg.wait_for_function("sres.innerText.includes('away')", timeout=8000)
            pg.fill("#sq", "Howard"); pg.wait_for_timeout(300); r = E(ROWS)
            check(f"{name}: typing goes back to an ordinary search", r[0].startswith("Howard") and "away" not in " ".join(r), str(r[:2]))
            pg.fill("#sq", ""); pg.wait_for_timeout(300)
            E("()=>{window.__geo=ok=>ok({coords:{latitude:40.7128,longitude:-74.006,accuracy:20}})}")
            tap(); pg.wait_for_timeout(300)
            check(f"{name}: far away, it says so instead of listing", "miles from you" in msg() and "Chicago" in msg() and E(ROWS)[0].startswith("Stations near me") and E("document.getElementById('me').hidden"), msg())
            E("()=>{window.__geo=ok=>ok({coords:{latitude:41.88,longitude:-87.63,accuracy:3000}})}"); tap(); pg.wait_for_timeout(300)
            check(f"{name}: a rough fix is owned up to", "only knows where you are to about 1.9 mi" in msg(), msg())
            pg.click("#searchBtn"); pg.click("#searchBtn"); E("()=>{window.__geo=ok=>{window.__late=c=>ok(c)}}"); tap(); pg.fill("#sq", "Belmont"); E("()=>__late({coords:{latitude:41.88,longitude:-87.63,accuracy:9}})"); pg.wait_for_timeout(200); r = E(ROWS)
            check(f"{name}: an answer that comes after you typed doesn't take over", r[0].startswith("Belmont") and pg.input_value("#sq") == "Belmont" and not msg(), str(r[:1]))
            check(f"{name}: no page errors", not errs, "; ".join(errs[:3]))
            pg.context.close()
        br.close()
    srv.shutdown()
    ok = sum(r[1] for r in results)
    print(f"{ok} of {len(results)} near-me checks passed (mock Worker; real phones and a real location not tested)")
    sys.exit(ok != len(results))


if __name__ == "__main__":
    main()
