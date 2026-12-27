"""The phone's opening screen: your stations along the bottom, one big button when there are none, fewer names, the line
buttons tucked away. Headless Chromium against the MOCK Worker (tests/test_page.py); real phones are not tested here.

Run from the repo root:   python3 tests/test_phone.py
"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_page as T
import test_newmap as N
from playwright.sync_api import sync_playwright

check, results = N.check, N.results
IDS = ["41220", "40530", "40900", "41320", "40380"]                              # Fullerton, Diversey, Howard, Belmont, Clark/Lake
# do two things on screen overlap?
HIT = "([a,b])=>{const r=s=>document.querySelector(s).getBoundingClientRect(),p=r(a),q=r(b);return p.width>0&&q.width>0&&p.left<q.right-1&&p.right>q.left+1&&p.top<q.bottom-1&&p.bottom>q.top+1}"
IN = "s=>{const r=document.querySelector(s).getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight}"
NAMES = "()=>{const seen=[...document.querySelectorAll('#labels text')].filter(t=>getComputedStyle(t).visibility!=='hidden'&&+getComputedStyle(t).opacity>0&&t.getBoundingClientRect().width).map(t=>t.textContent.replace(/●/g,''));return{n:seen.length,small:seen.filter(x=>{const r=[...__cta.STN.values()].filter(r=>r.label===x);return r.length&&r.every(r=>r.tier>1)})}}"


def arrivals(route):
    """Fullerton has five line-and-direction pairs, Diversey two; Howard also lists a train ending its run there."""
    now = int(time.time() * 1000)
    eta = lambda line, dest, way, m, **k: {"line": line, "dest": dest, "platform": way, "arrives_at": now + m * 60000 + 5000, "run": "801", **k}
    red = [eta("Red", "Howard", "Service toward Howard", 4), eta("Red", "Howard", "Service toward Howard", 11), eta("Red", "95th/Dan Ryan", "Service toward 95th/Dan Ryan", 2)]
    brown = [eta("Brown", "Kimball", "Service toward Kimball", 6), eta("Brown", "Loop", "Service toward Loop", 9)]
    more = {"41220": red + brown + [eta("Purple", "Linden", "Service toward Linden", 14, scheduled=True)], "40530": brown, "40900": [red[2], eta("Red", "Howard", "Howard (Arrival)", 1)]}
    ids = route.request.url.split("mapid=", 1)[1].split("&")[0].split(",")
    route.fulfill(content_type="application/json", headers={"access-control-allow-origin": "*"}, body=json.dumps({"stations": {i: {"etas": sorted(more.get(i, red), key=lambda e: e["arrives_at"])} for i in ids}, "fetched_at": now}))


def phone(br, port, ids=(), w=390, h=844, extra="", **kw):
    fav = json.dumps(json.dumps({"ids": list(ids), "min": False}))
    return N.open_at(br, port, viewport={"width": w, "height": h}, is_mobile=True, has_touch=True, setup=lambda pg: (pg.route("**/cta/arrivals*", arrivals), pg.add_init_script("if(!sessionStorage.x){sessionStorage.x=1;localStorage.setItem('nitabot.favorites',%s);%s}" % (fav, extra))), **kw)


def main():
    srv = T.serve(); port = srv.server_address[1]
    with sync_playwright() as p:
        br = p.chromium.launch(args=N.GPU)

        pg, errs = phone(br, port); E = pg.evaluate; pg.wait_for_timeout(600)
        check("nothing saved: one big Find my station button", pg.inner_text("#fstrip").strip() == "Find my station" and E(IN, "#fstrip") and E("document.getElementById('fstrip').offsetHeight>=48&&document.getElementById('fstrip').offsetWidth>300"))
        n = E(NAMES); check("zoomed out: only line ends and interchanges are named", 4 <= n["n"] <= 30 and not n["small"], str(n))
        pg.tap("#fstrip"); pg.wait_for_timeout(300); check("it opens the search, ready to type", E("document.getElementById('search').classList.contains('on')&&document.activeElement.id==='sq'"))
        pg.fill("#sq", "diversey"); pg.keyboard.press("Enter"); pg.wait_for_selector("#spop .star"); pg.wait_for_timeout(900)
        check("a station's card: the stations step aside, nothing overlaps it", E("!document.getElementById('fstrip').offsetHeight") and not E(HIT, ["#spop", "#console"]))
        pg.tap("#spop .star"); pg.tap("#spop .x"); pg.wait_for_function("/Diversey/.test(document.getElementById('fstrip').innerText)", timeout=5000); check("saved, it takes the button's place", "Find" not in pg.inner_text("#fstrip"))
        E("()=>{const v=__cta.vb,s=__cta.STN.get('40530').xy;v.w=60;v.h=60*innerHeight/innerWidth;v.x=s[0]-30;v.y=s[1]-v.h/2}"); pg.wait_for_timeout(900); n = E(NAMES); check("zoomed in: every station is named again", len(n["small"]) >= 2, str(n))
        check("no page errors", not errs, "; ".join(errs[:2])); pg.context.close()

        pg, errs = phone(br, port, IDS[:2]); E = pg.evaluate; pg.wait_for_selector("#fstrip .arr"); pg.wait_for_timeout(1200)
        t = pg.locator("#fstrip .fs").all_inner_texts(); check("saved stations show their next trains with no taps", len(t) == 2 and "Fullerton" in t[0] and "Diversey" in t[1] and all(q in t[0] for q in ("95th/Dan Ryan\n2 min", "Howard\n4 min", "Kimball\n6 min", "Loop\n9 min", "+1 more")) and "Linden" not in t[0] and "Kimball" in t[1] and "Loop" in t[1], str(t))
        check("on screen, clear of the line and zoom buttons", E(IN, "#fstrip") and E(IN, "#console") and E(IN, ".zoom") and not any(E(HIT, q) for q in (["#fstrip", "#console"], ["#fstrip", ".zoom"], ["#console", ".zoom"])))
        check("the whole 'L' fits above them", E("()=>{const y=Math.max(...[...__cta.STN.values()].filter(r=>r.sys!=='metra').map(r=>__gl.scr(r.xy)[1]));return y<document.getElementById('fstrip').getBoundingClientRect().top}"))
        check("the line buttons start tucked away", E("document.getElementById('console').classList.contains('min')&&!document.querySelector('.chip.all').offsetWidth"))
        pg.tap(".ctog"); pg.wait_for_timeout(800); check("one tap brings them out, still clear of the stations", E("document.querySelector('.chip.all').offsetWidth>0") and E(IN, "#fstrip") and not E(HIT, ["#fstrip", "#console"]) and not E(HIT, ["#fstrip", ".zoom"]))
        pg.locator(".chip:visible").nth(1).tap(); pg.wait_for_timeout(900); check("a line picked: its small stations are named", E("!!__cta.focusKey") and len(E(NAMES)["small"]) >= 1, str(E(NAMES)))
        pg.reload(); pg.wait_for_function("window.__gl&&__cta.trains.length>0", timeout=20000); check("next visit they are tucked away again", E("document.getElementById('console').classList.contains('min')"))
        pg.wait_for_selector("#fstrip .arr"); pg.tap("#fstrip"); pg.wait_for_timeout(500); check("a tap on the stations opens the full board", E("document.body.classList.contains('boardsheet')") and pg.locator("#board .fav").count() == 2 and E("!document.getElementById('fstrip').offsetHeight"))
        pg.tap("#board .col"); pg.wait_for_timeout(400); v = E("()=>{__cta.vb.x+=20;return __cta.vb.x}"); E("()=>{__cta.FAV.ids.pop();__cta.renderBoard()}"); pg.wait_for_timeout(1500)
        check("a map you've moved stays put when the stations change", E("__cta.vb.x") == v and pg.locator("#fstrip .fs").count() == 1 and not errs, "; ".join(errs[:2])); pg.context.close()

        pg, errs = phone(br, port, IDS); E = pg.evaluate; pg.wait_for_selector("#fstrip .arr"); a = pg.inner_text("#fstrip")
        pg.wait_for_function("/2\\/2/.test(document.getElementById('fstrip').innerText)", timeout=14000); b = pg.inner_text("#fstrip")
        check("five saved: three at a time, taking turns", "1/2" in a and "Fullerton" in a and "Belmont" not in a and "Belmont" in b and not errs, str([a, b])[:200])
        check("a train ending its run at a station isn't offered there", "2 min" in a.split("★ Howard")[1] and "1 min" not in a.split("★ Howard")[1] and "Due" not in a.split("★ Howard")[1], a.split("★ Howard")[1])
        check("they never take over the screen", E("document.getElementById('fstrip').offsetHeight/innerHeight") < .33, str(E("document.getElementById('fstrip').offsetHeight"))); pg.context.close()

        pg, errs = phone(br, port, ["OTC"]); E = pg.evaluate; pg.wait_for_function("!/Getting/.test(document.getElementById('fstrip').innerText)", timeout=8000)
        E("()=>{__cta.openStationPop(__cta.STN.get('OTC'))}"); pg.wait_for_timeout(500); board = pg.locator("#spop .arr").count(); E("document.querySelector('#spop .x').click()"); pg.wait_for_timeout(300); t = pg.inner_text("#fstrip")
        check("a downtown Metra terminal shows its departures, as its board does", (pg.locator("#fstrip .arr").count() >= 1 if board else "No Metra departures" in t) and not errs, t.replace("\n", " ")); pg.context.close()

        for name, w, h in (("small phone", 320, 568), ("phone on its side", 844, 390)):
            pg, errs = phone(br, port, IDS[:3], w, h); E = pg.evaluate; pg.wait_for_selector("#fstrip .arr"); pg.wait_for_timeout(900)
            check(f"{name}: stations, line and zoom buttons all fit without touching", all(E(IN, q) for q in ("#fstrip", "#console", ".zoom")) and not any(E(HIT, q) for q in (["#fstrip", "#console"], ["#fstrip", ".zoom"], ["#console", ".zoom"])) and E("document.getElementById('fstrip').offsetHeight/innerHeight") < .4 and not errs, str(E("document.getElementById('fstrip').offsetHeight"))); pg.context.close()

        pg, errs = N.open_at(br, port); E = pg.evaluate; pg.wait_for_timeout(500); n = E(NAMES)
        check("a computer is as it was: line buttons out, small stations named, no strip", E("!document.getElementById('console').classList.contains('min')&&!document.getElementById('fstrip').offsetHeight") and len(n["small"]) > 5 and not errs, str(n["n"])); pg.context.close(); br.close()
    ok = sum(1 for _, o in results if o)
    print(f"{ok} of {len(results)} phone checks passed (mock Worker, software graphics; real phones not tested)")
    return 0 if ok == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
