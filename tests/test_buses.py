"""CTA buses: off until asked for, on during rides, drawn from real reports only. Headless Chromium against the MOCK
Worker (tests/test_page.py); the live feed and real phones are not tested here.

Run from the repo root:   python3 tests/test_buses.py
"""
import os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_page as T
import test_newmap as N
from playwright.sync_api import sync_playwright

check, results = N.check, N.results


def bus(i, lat=41.90, lon=-87.6845, rt="49", age=10000, pid=1, at=36480, hdg=0, late=False):
    return {"id": str(i), "rt": rt, "to": "Berwyn", "lat": lat, "lon": lon, "hdg": hdg, "pid": pid, "at": at, "late": late, "age": age}


# put a spot in the middle, w map units across; ask for buses again right away (the page asks every 30 s)
LOOK = "([la,lo,w])=>{const v=__cta.vb,p=__ats&&__cta.llAt&&__gl.map,b=__cta.buses.find(b=>b.id==='1');v.w=w;v.h=w*innerHeight/innerWidth;v.x=b.shown[0]-v.w/2;v.y=b.shown[1]-v.h/2}"
DRAWN = "JSON.parse(JSON.stringify(__gl.busGL.drawn))"
SPOT = "()=>{const b=__cta.buses.find(b=>b.id==='1'),s=__gl.scr(b.in3d&&b.cars?[b.cars[0].x,b.cars[0].y]:b.shown),r=document.getElementById('stage').getBoundingClientRect();return[s[0]+r.left,s[1]+r.top]}"


def asks():
    return T.hits.get("/buses", 0)


SAVED = "JSON.parse(localStorage.getItem('nitabot.busstops')||'[]').map(s=>s[0]).join()"


def stops(br, port):
    """Bus stops: find, open, save, pick from a bus. Damen & Addison northbound is stop 8946 in busstops.json."""
    T.BUS.update(list=[bus(1)], missing=[], down=False)
    asked = lambda k: sum(v for u, v in T.hits.items() if u == k)
    pg, errs = N.open_at(br, port); E = pg.evaluate; got = []; pg.on("request", lambda r: got.append(r.url))
    n = asked("/next"); pg.wait_for_timeout(500); check("stops: nothing downloaded until you search", not any("busstops" in u for u in got) and n == asked("/next"))
    pg.keyboard.press("/"); pg.fill("#sq", "addison and DAMEN"); pg.wait_for_selector("#sres [role=option]")
    t = pg.locator("#sres [role=option]").all_inner_texts(); check("a stop is found by its streets in any order, each side of the street apart", len(t) == 4 and all("Damen" in x and "Addison" in x for x in t) and sum("Northbound" in x and "50" in x for x in t) == 1, str(t))
    pg.fill("#sq", "belmont"); t = pg.locator("#sres [role=option]").all_inner_texts(); check("stations come first, then stops, and it says when there are more", "&" not in t[0] and "&" in t[-1] and "more bus stops match" in pg.inner_text("#search"), str(t[:2] + t[-1:]))
    pg.fill("#sq", "zzqq"); check("no match says so", "No station or bus stop matches" in pg.inner_text("#search"))
    pg.fill("#sq", "damen & addison"); pg.locator("#sres [role=option]", has_text="Northbound").click(); pg.wait_for_selector("#spop .arr"); pg.wait_for_timeout(900)
    r = pg.locator("#spop .arr").all_inner_texts(); check("its card: next buses, soonest first, late ones marked", len(r) == 3 and "Foster" in r[0] and "3 min" in r[0] and "Delayed" in r[1] and "Northbound bus stop" in pg.inner_text("#spop"), str(r))
    check("the stop is marked on the map with the buses still off", E(DRAWN)["pick"] and E("__cta.busAlpha===0") and asks_none(got))
    pg.click("#spop .star"); pg.wait_for_timeout(200)
    check("saved in a list of its own, on the board", E(SAVED) == "8946" and "★ Saved" in pg.inner_text("#spop") and "Damen & Addison" in pg.inner_text("#board"))
    pg.click("#spop .x"); pg.wait_for_timeout(300); check("closing the card takes the mark off the map", not E(DRAWN)["pick"])
    T.BUS["down"] = True; E("Date.now=(o=>()=>o()+61000)(Date.now)"); pg.wait_for_function("/paused/.test(document.getElementById('board').innerText)", timeout=8000)
    check("the feed stops: the last times stay, marked as paused", "Live times paused" in pg.inner_text("#board") and pg.locator("#board .arr").count() >= 1); T.BUS["down"] = False
    check("stops: no page errors", not errs, "; ".join(errs[:2])); pg.context.close()

    keep = lambda v: lambda pg: pg.add_init_script("if(!sessionStorage.x){sessionStorage.x=1;localStorage.setItem('nitabot.busstops',%r)}" % v)
    row = lambda i: '["%d","Stop %d","N",41.9,-87.68,"50"]' % (i, i)
    pg, errs = N.open_at(br, port, setup=keep("[" + row(8946) + ',5,["x"],null]')); pg.wait_for_selector("#board .arr"); check("saved stops come back, damaged ones are dropped", pg.locator("#board .fav").count() == 1 and "Stop 8946" in pg.inner_text("#board") and not errs, "; ".join(errs[:2]))
    n = asked("/next"); pg.click("#board .col"); pg.wait_for_timeout(700); pg.evaluate("Date.now=(o=>()=>o()+61000)(Date.now)"); pg.wait_for_timeout(2500); check("a tucked-away board doesn't ask for bus times", asked("/next") == n)
    was = pg.evaluate("localStorage.getItem('nitabot.busstops')"); pg.goto(pg.url.split("index.html")[0] + "classic.html"); pg.wait_for_timeout(1500); check("Desk Glance's page leaves saved stops alone", was and pg.evaluate("localStorage.getItem('nitabot.busstops')") == was); pg.context.close()
    pg, errs = N.open_at(br, port, setup=keep("[" + ",".join(row(i) for i in range(1, 6)) + "]")); pg.keyboard.press("/"); pg.fill("#sq", "damen addison"); pg.wait_for_selector("#sres [role=option]"); pg.keyboard.press("Enter"); pg.wait_for_selector("#spop .star")
    check("five stops is the limit, and it says so", pg.locator("#spop .star").is_disabled() and "up to 5 bus stops" in pg.inner_text("#spop")); pg.context.close()

    pg, errs = N.open_at(br, port, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, setup=keep("[" + row(8946) + "]")); E = pg.evaluate
    pg.wait_for_function("/50Foster3 min/.test(document.getElementById('fstrip').textContent)", timeout=8000); check("phone: the strip shows a saved stop's next bus", "3 min" in pg.text_content("#fstrip"))
    pg.tap("#busBtn"); pg.wait_for_function("__cta.buses.length===1&&__cta.busAlpha===1"); E("__cta.openStationPop(__cta.buses[0].rec)"); pg.wait_for_selector("#spop button.arr"); check("phone: next stops are big enough for a finger", E("document.querySelector('#spop button.arr').offsetHeight>=36"))
    pg.tap("#spop .fl"); pg.wait_for_function("__cta.chase&&__cta.chase.phase==='ride'", timeout=15000); pg.tap("#spop .sl"); pg.wait_for_timeout(300); pg.locator("#spop button.arr").first.tap(); pg.wait_for_function("!__cta.chase", timeout=15000); pg.wait_for_timeout(300)
    s = E("()=>({nm:document.getElementById('spopName').textContent,flat:__gl.map.getPitch()===0,w:__cta.vb.w,dx:Math.abs(__cta.vb.x+__cta.vb.w/2-__cta.spopRec.xy[0])})"); check("a next stop tapped mid-ride: the ride ends, flat, at that stop", s["nm"] == "Damen & Addison" and s["flat"] and 15 < s["w"] < 40 and s["dx"] < 2, str(s))
    pg.tap("#spop .x"); E("__cta.openStationPop(__cta.buses[0].rec)"); pg.wait_for_function("__cta.busPaths.get(1)&&__cta.busPaths.get(1).stops"); pg.locator("#spop button.arr").nth(2).tap(); pg.wait_for_function("document.getElementById('spopName').textContent==='Western & Stop 3'", timeout=8000)
    check("a stop too new for the list still opens, where its route says it is", E("__cta.spopRec.row[3]>41.8") and not errs, "; ".join(errs[:2])); pg.context.close()

    pg, errs = N.open_at(br, port, setup=lambda pg: pg.route("**/busstops.json", lambda r: r.fulfill(status=500, body="no"))); pg.keyboard.press("/"); pg.fill("#sq", "belmont"); pg.wait_for_function("/didn.t load/.test(document.getElementById('shint').innerText)", timeout=8000)
    check("the stop list won't load: it says so, and stations still work", pg.locator("#sres [role=option]").count() >= 3 and not errs, "; ".join(errs[:2])); pg.context.close()


def asks_none(got):
    return not any(u.endswith("/buses") for u in got)


def main():
    srv = T.serve(); port = srv.server_address[1]
    with sync_playwright() as p:
        br = p.chromium.launch(args=N.GPU)
        T.BUS["list"] = [bus(1), bus(2, 41.95, -87.65, "151", late=True), bus(3, 41.85, -87.70, "8A", age=200000), bus(4, 41.80, -87.60, "X9", age=400000)]

        pg, errs = N.open_at(br, port); E = pg.evaluate
        check("off at first: nothing asked for, nothing drawn", asks() == 0 and E("__cta.buses.length===0&&document.getElementById('busBtn').getAttribute('aria-pressed')==='false'"))
        pg.keyboard.press("b"); pg.wait_for_function("__cta.buses.length>0&&__cta.busAlpha===1"); pg.wait_for_timeout(200)
        d = E(DRAWN); check("B shows them: dots from far out", d["dots"] and not d["signs"] and d["cars"] == 0, str(d))
        check("a bus last heard from over 5 minutes ago isn't on the map", E("!__cta.buses.some(b=>b.id==='4')"))
        check("one out of date is marked, not hidden", E("__cta.buses.find(b=>b.id==='3').stale&&!__cta.buses.find(b=>b.id==='1').stale"))
        check("buses never count as trains, and stay out of the ticker", E("!__cta.trains.some(t=>t.bus)&&!__cta.tickerItems().some(x=>/bus\\b/i.test(x))"))
        n = asks(); pg.wait_for_timeout(1500); check("asked for once, not every frame", asks() == n == 1, str(n))

        E(LOOK, [0, 0, 150]); pg.wait_for_timeout(500); d = E(DRAWN); check("closer in: signs with the route number", d["signs"] and not d["dots"], str(d))
        pg.mouse.move(*E(SPOT)); pg.wait_for_timeout(150); check("the mouse over one says what it is", "49" in pg.inner_text("#tip") and "Berwyn" in pg.inner_text("#tip"))
        pg.mouse.click(*E(SPOT)); pg.wait_for_function("/Western & Stop 1/.test(document.getElementById('spop').innerText)"); pg.wait_for_function("__gl.busGL.drawn.line")
        txt = pg.inner_text("#spop"); check("a click opens its card, with its next stops and its route on the map", "to Berwyn" in txt and "Due" not in txt.split("Stop 2")[1][:12] and "Follow" in txt, txt.replace("\n", " ")[:90])
        E("()=>{const b=__cta.buses.find(b=>b.id==='1');window.__from=b.pose.d}"); T.BUS["list"][0] = bus(1, 41.905, at=38304, age=1000)
        E("Date.now=(o=>()=>o()+31000)(Date.now)"); pg.wait_for_function("__cta.buses.find(b=>b.id==='1').d1>__from+1", timeout=8000); pg.wait_for_timeout(600)
        m = E("()=>{const b=__cta.buses.find(b=>b.id==='1');return[__from,b.pose.d,b.d1,b.dur]}"); check("a new report: it glides there along its street, never past it", m[0] < m[1] < m[2] and 5000 <= m[3] <= 75000, str(m))
        E("Date.now=(o=>()=>o()-31000)(Date.now)")

        pg.click("#spop .fl"); pg.wait_for_function("__cta.chase&&__cta.chase.phase==='ride'", timeout=15000); pg.wait_for_timeout(6500)
        r = E("()=>{const b=__cta.buses.find(b=>b.id==='1'),q=__gl.scr(b.shown);return{pitch:Math.round(__gl.map.getPitch()),b:!!b.in3d,x:q[0]/innerWidth,y:q[1]/innerHeight,on:document.querySelector('#spop .fl').textContent}}"); d = E(DRAWN)
        check("Follow rides along in 3D, with the bus in the middle", r["pitch"] > 55 and r["b"] and .3 < r["x"] < .7 and .3 < r["y"] < .75 and r["on"] == "Following", str(r))
        check("bus stops show on the ride", d["stops"] == 16 and d["cars"] >= 1, str(d))
        pg.click("#busBtn"); pg.wait_for_timeout(700); check("the button off mid-ride: they stay until the ride ends", E("__cta.busAlpha===1&&!!__cta.chase"))
        pg.click("#spop .x"); pg.wait_for_function("!__cta.chase", timeout=8000); pg.wait_for_timeout(700)
        d = E(DRAWN); check("closing it: flat, whole map, buses and stops gone", E("__gl.map.getPitch()===0&&__cta.busAlpha===0&&!__cta.spopRec") and not d["stops"] and not d["line"] and not d["dots"], str(d))
        E("()=>{const t=__cta.trains.find(t=>t.L.key==='red'&&t.known&&!t.stale&&!t.held);__cta.selectTrain(t);document.querySelector('#card .fl').click()}"); pg.wait_for_function("__cta.chase.phase==='ride'", timeout=15000)
        check("buses show on a train's ride with the button off", E("__cta.busAlpha===1&&document.getElementById('busBtn').getAttribute('aria-pressed')==='false'"))
        check("no page errors", not errs, "; ".join(errs[:2])); pg.context.close()

        # reports that go missing
        T.BUS["list"] = [bus(1), bus(2, 41.95, -87.65, "151")]
        pg, errs = N.open_at(br, port); E = pg.evaluate; pg.click("#busBtn"); pg.wait_for_function("__cta.buses.length===2")
        T.BUS["list"] = []; T.BUS["missing"] = ["151"]; E("Date.now=(o=>()=>o()+50000)(Date.now)"); pg.wait_for_function("__cta.buses.length===1", timeout=8000)
        check("a bus gone from the feed goes; one on a route that didn't answer stays", E("__cta.buses[0].id==='2'"))
        E("Date.now=(o=>()=>o()+45000)(Date.now)"); pg.wait_for_function("document.body.classList.contains('ambient')", timeout=8000); pg.wait_for_timeout(500)   # the quiet screen first, then the feed stops
        T.BUS["missing"] = []; T.BUS["down"] = True; E("Date.now=(o=>()=>o()+31000)(Date.now)"); pg.wait_for_timeout(1500); E("Date.now=(o=>()=>o()+11000)(Date.now)"); pg.wait_for_timeout(1500)
        check("nobody there: no message on the quiet screen", E("document.body.classList.contains('ambient')&&!document.getElementById('hint').classList.contains('on')"))
        pg.mouse.move(600, 400); pg.wait_for_function("!document.body.classList.contains('chasing')||(__cta.chase&&__cta.chase.cap)", timeout=15000); pg.keyboard.press("Escape"); pg.wait_for_function("!document.body.classList.contains('chasing')", timeout=8000); pg.mouse.move(605, 400); E("Date.now=(o=>()=>o()+31000)(Date.now)"); pg.mouse.move(610, 400);   # any ride that began by itself ends first
        pg.wait_for_function("document.getElementById('hint').classList.contains('on')", timeout=8000)
        check("the feed stops: it says so, and the bus stays where it last reported", "bus feed" in pg.inner_text("#hint") and E("__cta.buses.length===1") and not errs, "; ".join(errs[:2])); T.BUS["down"] = False
        pg.context.close()

        # rush hour: 1,500 buses, on a computer and with a phone's card
        random.seed(4); T.BUS["list"] = [bus(1)] + [bus(i, random.uniform(41.7, 42.05), random.uniform(-87.8, -87.6), str(random.randint(1, 206)), pid=random.randint(2, 300), hdg=random.randint(0, 359)) for i in range(2, 1501)]
        pg, errs = N.open_at(br, port); E = pg.evaluate; cdp = pg.context.new_cdp_session(pg); cdp.send("Performance.enable", {"timeDomain": "threadTicks"})

        def script_ms():                                                       # the page's own processor time a frame, over 3 s: other tests running alongside don't count
            v = lambda: {m["name"]: m["value"] for m in cdp.send("Performance.getMetrics")["metrics"]}
            a = v(); f = E("new Promise(ok=>{let n=0,t=performance.now();const q=()=>{n++;performance.now()-t<3000?requestAnimationFrame(q):ok(n)};q()})"); b = v()
            return (b["ScriptDuration"] - a["ScriptDuration"]) * 1000 / f
        before = script_ms(); pg.click("#busBtn"); pg.wait_for_function("__cta.buses.length===1500&&__cta.busAlpha===1"); far = script_ms(); shot = pg.screenshot(path=os.path.join(T.ROOT, "tests", "out", "buses.png"))
        E(LOOK, [0, 0, 60]); pg.wait_for_timeout(800); near = script_ms(); d = E(DRAWN)
        check("1,500 buses add little work to each frame", far - before < 4 and near - before < 6 and d["n"] == 1500 and not errs, f"{before:.1f} ms a frame without, {far:.1f} zoomed out, {near:.1f} close in; {'; '.join(errs[:2])}")
        check("a jog out to the curb in the route path doesn't swing the bus round", E("""()=>{const{GP,cum,busAng}=__cta,k=GP.k/1000,anc=[[0,0],[200,0],[200,9],[201,0],[400,0]].map(([x,y])=>[x*k,y*k]),r={anc,off:anc,ac:cum(anc)};
            const a=[];for(let d=100;d<330;d+=2)a.push(Math.abs(busAng(r,d*k)));return Math.max(...a)}""") < 15); pg.context.close()

        T.BUS["list"] = [bus(1)]
        pg, errs = N.open_at(br, port, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); E = pg.evaluate; pg.tap("#busBtn"); pg.wait_for_function("__cta.buses.length===1&&__cta.busAlpha===1")
        E(LOOK, [0, 0, 40]); pg.wait_for_timeout(600); pg.touchscreen.tap(*E(SPOT)); pg.wait_for_selector("#spop.on .fl"); pg.tap("#spop .fl"); pg.wait_for_function("__cta.chase&&__cta.chase.phase==='ride'", timeout=15000); pg.wait_for_timeout(4000)
        r = E("()=>({slim:document.getElementById('spop').classList.contains('slim'),h:document.getElementById('spop').offsetHeight,pitch:Math.round(__gl.map.getPitch()),t:document.getElementById('spop').innerText.replace(/\\n/g,' ')})")
        check("phone: Follow shows the slim strip and the 3D ride", r["slim"] and r["h"] < 80 and r["pitch"] > 55 and "49" in r["t"] and "Next: Western" in r["t"], str(r))
        pg.tap("#spop .sl"); pg.wait_for_timeout(300); check("phone: the strip opens to every stop left", pg.locator("#spop .arr").count() == 8 and not errs, "; ".join(errs[:2])); pg.context.close()
        for w in (320, 390):
            pg, errs = N.open_at(br, port, viewport={"width": w, "height": 700}, is_mobile=True, has_touch=True)
            q = pg.evaluate("[...document.querySelectorAll('.tools button')].filter(b=>b.offsetWidth).map(b=>b.getBoundingClientRect().right)"); check(f"the title bar still fits at {w} px", len(q) == 6 and max(q) <= w and pg.evaluate("document.documentElement.scrollWidth<=innerWidth"), str(q)); pg.context.close()

        # the choice is kept; the simple map and Desk Glance have no buses
        pg, errs = N.open_at(br, port, setup=lambda pg: pg.add_init_script("localStorage.setItem('nitabot.buses','1')")); pg.wait_for_function("__cta.buses.length===1"); check("the choice is remembered", pg.get_attribute("#busBtn", "aria-pressed") == "true"); pg.context.close()
        n = asks(); pg, errs = N.open_at(br, port, wait="true", page="classic.html", setup=lambda pg: pg.add_init_script("localStorage.setItem('nitabot.buses','1')")); pg.wait_for_timeout(1500)
        check("Desk Glance's page never asks for buses", asks() == n and pg.locator("#busBtn").count() == 0); pg.context.close()
        stops(br, port); br.close()
    ok = sum(1 for _, o in results if o)
    print(f"{ok} of {len(results)} bus checks passed (mock Worker, software graphics; live feed and real phones not tested)")
    return 0 if ok == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
