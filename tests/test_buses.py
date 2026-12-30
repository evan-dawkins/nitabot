"""CTA and Pace buses: off until asked for, on during rides, drawn from real reports only. Headless Chromium against the MOCK
Worker (tests/test_page.py); the live feed and real phones are not tested here.

Run from the repo root:   python3 tests/test_buses.py
"""
import json, os, random, sys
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
    return T.hits.get("/all", 0)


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


def pace(br, port):
    """Pace's buses beside CTA's, on a real trip of its Halsted route (pace/352.json)."""
    f = json.load(open(os.path.join(T.ROOT, "pace", "352.json"))); p = f["paths"][0]; k = p["stops"][6]; ids = [f["stops"][i] for i in p["stops"]]
    on = lambda n, **o: {"id": "p1", "rt": "352", "trip": f["trips"][0].split()[0], "lat": ids[n][2], "lon": ids[n][3], "hdg": None, "stop": ids[n][4], "age": 10000, **o}
    T.BUS.update(list=[bus(1), bus(5, 41.70, -87.70, "352")], missing=[], down=False, quiet="", pace=[on(6), on(2, id="p5", rt="9999", trip="1")], trip=[ids[7][0], "nowhere", ids[8][0]])
    got = []; pg, errs = N.open_at(br, port); E = pg.evaluate; pg.on("request", lambda r: got.append(r.url)); pg.click("#busBtn"); pg.wait_for_function("__cta.buses.length===4&&__cta.busAlpha===1")
    check("Pace: its buses come in the same answer, and no route file is fetched from far out", E("__cta.buses.filter(b=>b.pace).length===2") and not any("/pace/" in u for u in got))
    E("__cta.openStationPop(__cta.buses.find(b=>b.id==='p1').rec)"); pg.wait_for_selector("#spop .arr"); pg.wait_for_function("__gl.busGL.drawn.line"); t = pg.inner_text("#spop")
    check("Pace: its card says Pace, where it's headed, its next stops by name, and that it's late", all(x in t for x in ("Pace bus", "to " + p["to"], ids[7][1], ids[8][1], "running late")) and "nowhere" not in t and "CTA" not in t and pg.locator("#spop .arr").count() == 2, t.replace("\n", " ")[:160])
    check("Pace: it follows its route's streets", E("()=>{const b=__cta.buses.find(b=>b.id==='p1');return b.d1!=null&&b.L.routes.length===1&&b.pid.startsWith('352/')}"))
    E("__cta.openStationPop(__cta.buses.find(b=>b.id==='p5').rec)"); pg.wait_for_function("/answering/.test(document.getElementById('spop').innerText)", timeout=8000); t = pg.inner_text("#spop"); check("Pace: a route we have no file for still shows its number", "Route 9999" in t and "to " not in t.split("Pace bus")[0], t.replace("\n", " ")[:90]); pg.click("#spop .x")
    T.BUS.update(quiet="Pace", list=[bus(1)])
    for _ in range(2): n = asks(); E("Date.now=(o=>()=>o()+31000)(Date.now)"); pg.wait_for_timeout(1200)
    pg.wait_for_function("document.getElementById('hint').classList.contains('on')", timeout=8000); t = pg.inner_text("#hint")
    check("Pace goes quiet: it says so, its buses stay, CTA's carry on", "Pace’s bus feed isn’t" in t and "CTA" not in t and E("__cta.buses.map(b=>b.id).sort().join()") == "1,p1,p5", t + E("__cta.buses.map(b=>b.id).join()"))
    T.BUS.update(quiet="CTA", list=[], pace=[on(7)]); E("Date.now=(o=>()=>o()+31000)(Date.now)"); pg.wait_for_function("__cta.buses.length===2", timeout=8000)
    check("CTA goes quiet: its buses stay, Pace's carry on", E("__cta.buses.map(b=>b.id).sort().join()") == "1,p1" and not errs, "; ".join(errs[:2])); pg.context.close(); T.BUS.update(quiet="", pace=[], trip=[])
    T.BUS.update(list=[], pace=[on(6)], trip=[ids[7][0]]); pg, errs = N.open_at(br, port, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); E = pg.evaluate; pg.tap("#busBtn"); pg.wait_for_function("__cta.buses.length===1&&__cta.busAlpha===1")
    E("__cta.openStationPop(__cta.buses[0].rec)"); pg.wait_for_selector("#spop .arr"); pg.tap("#spop .fl"); pg.wait_for_function("__cta.chase&&__cta.chase.phase==='ride'", timeout=15000); pg.wait_for_timeout(1500); d = E(DRAWN)
    check("phone: riding along with a Pace bus, its stops on the map", "352" in pg.inner_text("#spop") and d["cars"] == 1 and d["stops"] > 20 and E("__gl.map.getPitch()>55") and not errs, str(d) + "; ".join(errs[:2])); pg.context.close(); T.BUS.update(pace=[], trip=[])


def pace_stops(br, port):
    """Pace's stops: found, opened, saved and picked like CTA's. 352s0080 is Halsted / 103rd, southbound."""
    f = json.load(open(os.path.join(T.ROOT, "pace", "352.json"))); a, b = f["trips"][0].split()[:2]; to = f["paths"][0]["to"]; ids = [f["stops"][i] for i in f["paths"][0]["stops"]]
    T.BUS.update(list=[], missing=[], down=False, quiet="", ptrips=[a, b, "1"], trip=[ids[7][0]], pace=[{"id": "p1", "rt": "352", "trip": a, "lat": ids[6][2], "lon": ids[6][3], "hdg": None, "stop": ids[6][4], "age": 10000}])
    pg, errs = N.open_at(br, port); E = pg.evaluate; pg.keyboard.press("/"); pg.fill("#sq", "103rd halsted"); pg.wait_for_selector("#sres [role=option] .busb.pace"); t = pg.locator("#sres [role=option]", has=pg.locator(".busb.pace")).all_inner_texts()
    check("Pace stops: found by their streets, beside CTA's", any("Halsted / 103rd" in x and "Southbound" in x and "352" in x for x in t), str(t[:4]))
    pg.locator("#sres [role=option]", has=pg.locator(".busb.pace")).filter(has_text="Southbound").first.click(); pg.wait_for_selector("#spop .arr"); pg.wait_for_timeout(900); r = pg.locator("#spop .arr").all_inner_texts()
    check("Pace stops: its card has next buses and where they go; a trip we don't know shows its route only", len(r) == 3 and "to " + to in r[0] and "4 min" in r[0] and "Delayed" in r[1] and "to " not in r[2] and "Southbound Pace bus stop" in pg.inner_text("#spop") and "CTA" not in pg.text_content("#spop") and E(DRAWN)["pick"], str(r) + pg.inner_text("#spop")[:60])
    pg.click("#spop .star"); pg.wait_for_timeout(200); check("Pace stops: saved with the others", E(SAVED).startswith("352") and pg.locator("#board .busb.pace").count() >= 1, E(SAVED)); pg.click("#spop .x")
    T.BUS["quiet"] = "Pace"; E("Date.now=(o=>()=>o()+61000)(Date.now)"); pg.wait_for_function("/these are Pace.s times/.test(document.getElementById('board').innerText)", timeout=8000); T.BUS["quiet"] = ""; check("Pace stops: when Pace goes quiet the last times stay, marked as paused", True)
    pg.click("#busBtn"); pg.wait_for_function("__cta.buses.length===1"); E("__cta.openStationPop(__cta.buses[0].rec)"); pg.locator("#spop button.arr").first.click(); pg.wait_for_function("n=>document.getElementById('spopName').textContent===n", arg=ids[7][1], timeout=8000)
    check("Pace stops: a bus's next stop opens", E("__cta.spopRec.row[0]") == ids[7][0] and not errs, "; ".join(errs[:2])); pg.context.close()
    pg, errs = N.open_at(br, port, setup=lambda pg: pg.route("**/pacestops.json", lambda r: r.fulfill(status=500, body="no"))); pg.keyboard.press("/"); pg.fill("#sq", "damen addison"); pg.wait_for_function("/Some bus stops didn.t load/.test(document.getElementById('shint').innerText)", timeout=8000)
    check("Pace stops: if their list won't load, CTA's still show and it says so", pg.locator("#sres [role=option]").count() == 4 and not errs, "; ".join(errs[:2])); pg.context.close()
    row = '["352s0080","Halsted / 103rd","S",41.70658,-87.64296,"352"]'; pg, errs = N.open_at(br, port, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, setup=lambda pg: pg.add_init_script("localStorage.setItem('nitabot.busstops','[%s]')" % row.replace("'", "")))
    pg.wait_for_function("/4 min/.test(document.getElementById('fstrip').textContent)", timeout=8000); check("Pace stops: a saved one is on the phone's opening screen", pg.locator("#fstrip .busb.pace").count() == 2 and to in pg.inner_text("#fstrip") and not errs, pg.inner_text("#fstrip").replace("\n", " ")); pg.context.close(); T.BUS.update(pace=[], trip=[], ptrips=[])


def asks_none(got):
    return not any(u.endswith("/all") for u in got)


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
        stops(br, port); pace(br, port); pace_stops(br, port); br.close()
    ok = sum(1 for _, o in results if o)
    print(f"{ok} of {len(results)} bus checks passed (mock Worker, software graphics; live feed and real phones not tested)")
    return 0 if ok == len(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
