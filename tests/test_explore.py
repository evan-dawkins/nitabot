"""Explore: flies from train to bus and on, until Exit or Esc. Headless Chromium against the MOCK Worker (tests/test_page.py);
the live feeds, real phones and how the voice sounds are not tested here.

Run from the repo root:   python3 tests/test_explore.py
"""
import glob, json, math, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_page as T
import test_newmap as N
import test_buses as B
from playwright.sync_api import sync_playwright

check, results = N.check, N.results
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
# the camera every frame: time, the ground in the middle of the screen, how wide the view is, its turn, phase, flying, who
LOG = """()=>{window.__log=[];const f=now=>{const c=__cta.cam,x=__cta.chase,h=c.w*innerHeight/innerWidth,dx=c.x+c.w/2-c.cx,dy=c.y+h/2-c.cy,C=Math.cos(c.a),S=Math.sin(c.a);
  __log.push([now,c.cx+dx*C+dy*S,c.cy-dx*S+dy*C,c.w,c.a,x?x.phase:'',!!(x&&x.fly),x&&x.t?x.t.id:'']);requestAnimationFrame(f)};requestAnimationFrame(f)}"""
SKIP = "ms=>{__cta.chase.t0-=ms}"
KIND = "(t=>t.bus?t.pace?'pace':'bus':t.L.sys)"


def pace(i, lat, lon, trip):
    return {"id": f"p{i}", "rt": "270", "lat": lat, "lon": lon, "hdg": 0, "trip": trip, "stop": "", "age": 5000}


def recorded():
    """every sentence a bus can be given has its recording"""
    for sys_ in ("bus", "pace"):
        d = os.path.join(ROOT, "voice", sys_)
        if not os.path.isdir(d):
            continue
        m = json.load(open(os.path.join(d, "manifest.json")))
        core = {"op_0", "op_1", "s_dly", "ns", "t_now", *(f"t_{n}" for n in range(1, 31))}
        check(f"voice/{sys_}: the shared lines, and a file for every route", core <= set(m["core"]) and all(("rt" in v or k.startswith("st_")) and os.path.getsize(os.path.join(d, k + ".mp3")) > 3000 for k, v in m["lines"].items()), f"{len(m['lines'])} routes")
    slug = lambda s: re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")
    d = os.path.join(ROOT, "voice", "fly"); m = json.load(open(os.path.join(d, "manifest.json")))
    miss = [n for n, _ in json.load(open(os.path.join(ROOT, "places.json"))) if not {"first", "same", "next_0", "next_1", "next_2", "near_0", "near_1"} <= set(m["lines"].get(slug(n), {})) or os.path.getsize(os.path.join(d, slug(n) + ".mp3")) < 3000]
    kinds = ("bus", "metra", *T.NET["lines"], *(["pace"] if os.path.isdir(os.path.join(ROOT, "voice", "pace")) else []))
    check("voice/fly: every neighborhood and town has its take-off lines", {f"{w}_{k}_{v}" for w in ("see", "fly") for k in kinds for v in (0, 1)} <= set(m["core"]) and not miss, str(miss[:4]))
    m = json.load(open(os.path.join(ROOT, "voice", "bus", "manifest.json")))["lines"]
    cross = {slug(re.sub(r"\s*\([^)]*\)?", "", s[1].split(" & ")[-1])) for s in json.load(open(os.path.join(ROOT, "busstops.json")))}
    miss = [c for c in cross if c not in m.get("st_" + c[:2], {})]; check("every CTA bus stop's cross street has a recording", not miss, f"{len(cross)} streets, missing {miss[:4]}")
    if os.path.isdir(os.path.join(ROOT, "voice", "pace")):
        m = json.load(open(os.path.join(ROOT, "voice", "pace", "manifest.json")))["lines"]
        miss = [(r, p["to"]) for f in glob.glob(os.path.join(ROOT, "pace", "*.json")) for r in [os.path.basename(f)[:-5]] for p in json.load(open(f))["paths"] if "to_" + slug(p["to"]) not in m.get(r, {})]
        check("every place a Pace route ends has a recording", not miss, str(miss[:4]))


def main():
    recorded()
    srv = T.serve(); port = srv.server_address[1]
    has_pace = os.path.isdir(os.path.join(ROOT, "pace"))
    T.BUS.update(list=[B.bus(1), dict(B.bus(2, 41.95, -87.65, "151", late=True), to="Devon/Clark"), B.bus(3, 41.85, -87.70, "8A"), *(B.bus(100 + i, 41.75 + i * .004, -87.62, "9") for i in range(60))])
    if has_pace:
        T.BUS.update(pace=[pace(1, 42.0, -87.78, "x1"), pace(2, 42.02, -87.80, "x2")])
    with sync_playwright() as p:
        br = p.chromium.launch(args=N.GPU + ["--autoplay-policy=no-user-gesture-required"])
        pg, errs = N.open_at(br, port); E = pg.evaluate
        check("off at first, and no bus voice is downloaded", E("!__cta.tour&&document.getElementById('xpBtn').getAttribute('aria-pressed')==='false'"))
        E(LOG); pg.click("#xpBtn"); pg.wait_for_function("__cta.chase&&__cta.chase.fly", timeout=3000)
        CARD = "ridecap.classList.contains('on')"
        check("the button starts a flight: no card yet, just Exit", not E(CARD) and pg.is_visible("#xpExit"))
        check("only the map, the card and the top bar stay", E("['.console','.zoom','#board'].every(s=>getComputedStyle(document.querySelector(s)).visibility==='hidden')") and E("document.getElementById('xpBtn').getAttribute('aria-pressed')") == "true")
        pg.wait_for_function("__cta.buses.length>0", timeout=5000); check("buses are there to visit without pressing Buses", E("!localStorage.getItem('nitabot.buses')"))
        pg.wait_for_function("__cta.chase.phase==='ride'", timeout=20000); pg.wait_for_timeout(1200)
        POINT = """()=>{const c=__cta.chase.t.cars[0],q=__cta.scr([c.x,c.y]),r=ridecap.getBoundingClientRect(),s=stage.getBoundingClientRect(),x=r.left+parseFloat(ridecap.style.getPropertyValue('--px'));
          return{dx:Math.abs(x-s.left-q[0]),up:q[1]+s.top-r.bottom,on:r.left>=0&&r.right<=innerWidth&&r.top>document.querySelector('.top').getBoundingClientRect().bottom,clear:(a=>(a[0]-q[0])*(r.left+r.width/2-x)<=0||Math.abs(a[0]-q[0])<.35*Math.hypot(a[0]-q[0],a[1]-q[1]))(__cta.scr([c.x+c.ux*c.l,c.y+c.uy*c.l]))}}"""
        pg.wait_for_timeout(600); r = E(POINT); check("the card pops up on landing, over the train, and points at it", r["dx"] < 4 and 10 < r["up"] < 90 and r["on"] and r["clear"], str(r))
        check("it lands behind a train and rides along, tilted", E("__gl.map.getPitch()") > 55 and E(CARD))
        check("the mouse and a click on empty map don't end it", [pg.mouse.move(300, 300), pg.mouse.move(500, 200), pg.wait_for_timeout(300), E("!!__cta.tour&&__cta.chase.phase==='ride'")][-1])
        was = E("__cta.chase.t.id"); E("()=>{__cta.chase.t0=performance.now()-26000}"); pg.wait_for_timeout(1500); check("still riding at 28 seconds", E("__cta.chase.t.id") == was and E("__cta.chase.phase") == "ride")
        pg.wait_for_function("w=>__cta.chase.fly&&__cta.chase.t.id!==w", arg=was, timeout=9000); check("after 30 it flies on to another one", True)
        pg.wait_for_function("__cta.chase.phase==='ride'", timeout=20000); pg.wait_for_timeout(500)
        L = E("__log"); k = E("__cta.GP.k"); step = turn = 0; back = []
        for a, b in zip(L, L[1:]):
            dt = max(.016, (b[0] - a[0]) / 1000); step = max(step, math.hypot(a[1] - b[1], a[2] - b[2]) / b[3] / max(dt, .1)); turn = max(turn, abs(b[4] - a[4]) / max(dt, .1))
        hop = [r for r in L if r[7] != L[0][7]]; second = [r for r in L if r[6]][-1][7]; flight = [r for r in L if r[6] and r[7] == second]
        check("no cuts or jerks anywhere: the map never jumps, and turns gently", step < 1.6 and math.degrees(turn) < 95, f"fastest {step:.2f} screens and {math.degrees(turn):.0f} degrees a second")
        far = max(r[3] for r in flight) / k; check("it never pulls back to the whole map between two", far < 27, f"{far:.1f} km across at most, whole map {E('__cta.FIT_W') / k:.0f}")
        secs = (flight[-1][0] - flight[0][0]) / 1000; check("a flight takes 9 to 15 seconds", 8.5 < secs < 16, f"{secs:.1f} s")

        # who it picks: 400 picks from what's on the map now
        r = E("""()=>{const n={},seq=[];let same=0;for(let i=0;i<400;i++){const l=__cta.tour.last,t=__cta.tourPick();if(t===l)same++;__cta.tour.last=t;const k=%s(t);n[k]=(n[k]||0)+1;seq.push(k)}
          const at=['cta','metra','bus','pace'].map(k=>new Set(seq.map((x,i)=>x===k?i%%4:-1)).size);return{n,same,at,first:seq.slice(0,12)}}""" % KIND)
        want = 4 if has_pace else 3
        check("Metra, the L, CTA buses and Pace get even turns, however many buses there are", len(r["n"]) == want and max(r["n"].values()) - min(r["n"].values()) <= 2, str(r["n"]))
        check("in no fixed order, and never the same one twice running", r["same"] == 0 and (min(r["at"]) == 5 or want == 3), " ".join(r["first"]))
        r = E("""async()=>{await __cta.loadPlaces();const at=(la,lo)=>__cta.placeAt(__cta.geo(la,lo)),KM=__cta.GP.k,f=(to,from,x,y,M)=>[...new Set(Array.from({length:60},()=>__cta.flyLines('blue','Blue Line train',to,from,x===null?null:[x*KM,y*KM],M).slice(0,-1).map(l=>l.tx).join(' ')))].sort();
          return{at:[at(41.9296,-87.7078),at(41.7730,-88.1500),at(41.8800,-87.6290),at(42.0451,-87.6877),at(41.8576,-87.6614),at(41.9,-87.4)],first:f('Pilsen','',null),same:f('Pilsen','Pilsen',1,0),next:f('Bartlett','Elgin',8,3),near:f('Pilsen','Lincoln Park',1,7),
            mid:f('Pilsen','Uptown',2,-12),far:f('Wilmette','Fuller Park',-4,-29),out:f('Naperville','Rogers Park',-46,30),slant:f('Naperville','Rogers Park',-30,20),gap:f('Wilmette','Fuller Park',-4,-29,{core:{},lines:{wilmette:{}}}),
            see:[...new Set(Array.from({length:40},()=>__cta.flyLines('blue','Blue Line train','Pilsen','',null).pop().tx))].sort(),none:__cta.flyLines('blue','x','','',null).length}}""")
        check("it knows the neighborhood or town at a point, and that the lake is neither", r["at"] == ["Logan Square", "Naperville", "the Loop", "Evanston", "Pilsen", ""], str(r["at"]))
        check("taking off, it says where to, by how far and which way it is", r["first"] == ["Let's start in Pilsen."] and r["same"] == ["Sticking around Pilsen."] and r["next"] == ["Just around the corner, in Bartlett.", "Next one over, Bartlett.", "Right next door, in Bartlett."] and r["near"] == ["Just a short hop over to Pilsen.", "Popping over to Pilsen."]
              and r["mid"] == ["Heading north, up to Pilsen."] and r["far"] == ["All the way up north to Wilmette.", "Heading way up north to Wilmette."] and r["slant"] == ["A proper trek out west to Naperville.", "Going all the way out west to Naperville."]
              and r["out"] == [f"{a} {b} out west to Naperville." for a in ("This is a long one.", "This one's a bit of a trip.") for b in ("A proper trek", "Going all the way")], str(r))
        check("then what it's off to see; with no place, or no recording, only that", r["see"] == ["Let's catch a Blue Line train.", "We'll hop on a Blue Line train."] and r["none"] == 1 and r["gap"] == [""], str(r))
        said = E("""()=>{const o={};for(const b of [__cta.buses.find(b=>b.id==='2'),__cta.buses.find(b=>b.pace)])if(b)for(const k of['start','mid','fly'])o[(b.pace?'pace ':'cta ')+k]=__cta.busLines(k,b).map(l=>l.tx).join(' ');return o}""")
        check("what it says on a bus: its route, where to, and if it's late", "151" in said["cta start"] and "It's headed to Devon/Clark." in said["cta start"] and "running late" in said["cta start"] and said["cta fly"].endswith((" Lakeview. Let's catch a CTA bus.", " Lakeview. We'll hop on a CTA bus.")), str(said))

        check("a place with no recording is left out, not guessed", "Berwyn" not in E("__cta.busLines('start',Object.assign({},__cta.buses.find(b=>b.id==='2'),{dest:'Berwyn'})).map(l=>l.tx).join()"))
        E("()=>{__cta.tour.bag=['bus'];__cta.chase.phase='ride';__cta.chase.fly=null;__cta.chase.t0-=40000}"); pg.wait_for_function("__cta.chase.fly&&__cta.chase.t.bus", timeout=5000); check("the card goes away as it flies on", not E(CARD))
        pg.wait_for_function("__cta.chase.phase==='ride'", timeout=20000); pg.wait_for_timeout(2500); w = E("__cta.vb.w/__cta.GP.k"); px = []
        for _ in range(8): px.append(E("__cta.chase.t.px")); pg.wait_for_timeout(200)
        r = E(POINT); check("the card lists the next two stops", E("document.querySelectorAll('#ridecap .rc-s').length") == 2, pg.inner_text("#ridecap").replace("\n", " | ")); check("the card points at a bus too", r["dx"] < 4 and 10 < r["up"] < 90 and r["on"] and r["clear"], str(r))
        check("a bus gets a closer ride than a train, drawn big, and holds its size", w < .8 and min(px) > 30 and max(px) - min(px) < .5, f"{w:.2f} km across, {2 * min(px):.0f} px long")
        # riders, at a bus stop and at a station: the plan is set by hand so the stop comes at once
        T.BUS["quiet"] = "CTA"                                                # no news of it meanwhile
        r = E("""async()=>{const b=__cta.buses.find(b=>b.id==='1'),m=__cta.GP.k/1000,w=ms=>new Promise(ok=>setTimeout(ok,ms));for(let i=0;i<60&&!b.L.routes[0];i++)await w(200);
          const r=b.L.routes[0];__cta.chase.t=b;__cta.chase.dir=undefined;__cta.chase.t0=performance.now();const at=r.ac[r.stops[9].i];await w(600);
          Object.assign(b,{hold:0,d0:at-60*m,d1:at+60*m,dur:22000,t0:performance.now()});const o={seen:0,back:0,stood:0,last:0,off:0},T=performance.now();let was=b.d0,at0=T;
          while(performance.now()-T<19000){await w(100);const n0=performance.now(),gap=n0-at0;at0=n0;if(b.t0<T-50)return{poll:1};const d=b.pose.d;if(d<was-1e-6)o.back++;was=d;const n=__gl.busGL.drawn.people;
            if(b.stand>0){if(b.stand>900&&b.stand<5000)o.doors=Math.max(o.doors||0,__gl.busGL.drawn.doors);if(b.stand<60)o.shut=__gl.busGL.drawn.doors;o.stood+=gap;o.off=Math.abs(d-at)/m;o.seen=Math.max(o.seen,n);o.last=n;}}
          o.end=(was-at+60*m)/(120*m);
          Object.assign(b,{d0:was,d1:was+100*m,dur:30000,hold:3000,t0:performance.now()});await w(1500);o.held=b.stand>0&&b.pose.d===was;await w(2500);o.went=b.pose.d>was;return o}""")
        check("a bus with time to spare stops at its stop, never backs up, and is nearly there on time", r["stood"] > 4500 and r["off"] < 1 and r["back"] == 0 and .65 < r["end"] < .9, str(r)); T.BUS["quiet"] = ""
        check("news while people are boarding: they finish, then it goes", r["held"] and r["went"])
        check("a bus opens both its doors, and shuts them before it leaves", r["doors"] == 2 and not r.get("shut"), str(r))
        check("people get on and off, and all are aboard before it leaves", r["seen"] >= 1 and r["last"] == 0)
        r = E("""async()=>{const w=ms=>new Promise(ok=>setTimeout(ok,ms)),t=__cta.trains.find(t=>t.ahead&&t.known&&!t.stale&&!t.held&&t.L.sys==='cta'),a=t.ahead,p=a.stops[Math.floor(a.stops.length/2)];
          a.t0=performance.now();a.at=a.at.map((_,i)=>i<20?p:p+(i-19)*.05);__cta.chase.t=t;__cta.chase.dir=undefined;__cta.chase.t0=performance.now();const o={left:__cta.stopLeft(t,performance.now()),seen:0};
          for(let i=0;i<80;i++){await w(100);o.seen=Math.max(o.seen,__gl.people);o.doors=Math.max(o.doors||0,__gl.doors)}await w(2400);o.moving=__cta.stopLeft(t,performance.now());o.after=__gl.people+__gl.doors;return o}""")
        r2 = E("""()=>{const bad=[];for(const ms of[5200,5500,8000,14000,60000])for(const sys of['cta','metra','bus'])for(let i=0;i<40;i++)for(const p of __cta.paxCast(sys,ms))if(p.t0<__cta.PAX.DOOR||p.t0+__cta.PAX.WALK>ms-__cta.PAX.DOOR-200)bad.push([sys,ms,Math.round(p.t0)]);return bad}""")
        check("nobody walks through a door before it's open, or once it starts to shut", not r2, str(r2[:3]))
        check("the same at a station, and nobody's left once the train is off", 9000 < r["left"] <= 10000 and r["seen"] >= 3 and r["doors"] >= 8 and r["moving"] == 0 and r["after"] == 0, str(r))
        # after many flights the turns have added up: going home takes the short way round
        r = E("""async()=>{const f=()=>new Promise(requestAnimationFrame),s=()=>Math.sin(__cta.ROT.a);__cta.chase.a+=6*Math.PI;await f();await f();const before=__cta.ROT.a,look=s();document.getElementById('xpExit').click();
          await f();let was=__cta.ROT.a,sum=0;const jump=Math.abs(s()-look);for(const T=performance.now();__cta.chase&&performance.now()-T<9000;){await f();sum+=Math.abs(__cta.ROT.a-was);was=__cta.ROT.a}return{before,sum,jump}}""")
        check("Exit after many rides: at most half a turn on the way out, with no jump", r["before"] > 9 and r["sum"] <= 3.3 and r["jump"] < .1, str(r))
        E("__cta.startTour()"); pg.wait_for_function("__cta.chase&&__cta.chase.fly", timeout=3000)
        pg.keyboard.press("Escape"); pg.wait_for_function("!__cta.tour", timeout=1000); check("Esc works mid-flight too, with no card up", True); pg.wait_for_function("!__cta.chase", timeout=6000)
        check("Esc ends it, back to the whole flat map", E("Math.abs(__cta.vb.w-__cta.fitAll().w)<1&&__cta.ROT.a===0&&__gl.map.getPitch()<1") and not E("document.body.classList.contains('touring')"))
        pg.keyboard.press("e"); pg.wait_for_timeout(2500); check("E starts it again", E("!!__cta.tour&&!!__cta.chase.fly"))
        pg.click("#xpExit"); pg.wait_for_function("!__cta.chase", timeout=6000); check("Exit works mid-flight", E("!__cta.tour&&Math.abs(__cta.vb.w-__cta.fitAll().w)<1&&__cta.ROT.a===0"))
        E("__cta.startRide()"); pg.wait_for_function("__cta.chaseCap", timeout=9000)
        check("Train of the moment is as it was, trains only", "Train of the moment" in pg.inner_text("#ridecap") and "Details" in pg.inner_text("#ridecap") and E("!__cta.chase.t.bus&&!__cta.tour"))
        pg.click("#xpBtn"); pg.wait_for_timeout(1000); check("and Explore can take off from it", E("!!__cta.tour&&!!__cta.chase.fly"))
        E("()=>{const t=__cta.chase.t;t.held=true;window.__was=t.id}"); pg.wait_for_timeout(400); check("if the one it's flying to drops out, it picks another", E("!!__cta.tour&&__cta.chase.t.id!==__was"))
        check("no page errors", not errs, "; ".join(errs[:2])); pg.context.close()

        # the voice: a bus ride speaks from its own recordings, and trains keep theirs
        pg, errs = N.open_at(br, port); E = pg.evaluate; got = []; pg.on("request", lambda r: got.append(r.url) if "/voice/" in r.url else None)
        pg.click("#xpBtn"); pg.wait_for_function("__cta.buses.length>0", timeout=6000)
        E("()=>{__cta.setCheckins(true);window.__n=[];const g=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(...a){if(this.buffer&&this.buffer.numberOfChannels===1&&a.length===3)__n.push(a[2]);return g.apply(this,a)}}")
        E("()=>{const b=__cta.buses.find(b=>b.id==='1');b.dest='Berwyn';__cta.ciSay('start',b)}"); pg.wait_for_timeout(4000)
        check("the voice speaks on a bus, from that route's own file", E("__n.length") >= 2 and any(u.endswith("/voice/bus/49.mp3") for u in got) and E("__cta.actx.state") == "running", f"{E('__n.length')} pieces")
        r = E("""async()=>{const b=__cta.buses.find(b=>b.id==='1'),w=ms=>new Promise(ok=>setTimeout(ok,ms)),n=[__n.length];__cta.chase.fly=null;__cta.chase.phase='ride';__cta.chase.t0=performance.now();__cta.chase.ciMid=true;
          await __cta.ciSay('start',b);await w(300);n.push(__n.length,__cta.chase.said);await __cta.ciSay('mid',b);await w(300);n.push(__n.length);__cta.chase.said='Next stop, Elsewhere';await __cta.ciSay('mid',b);await w(300);n.push(__n.length);return n}""")
        check("the voice names a next stop once a ride, and again only when it's a new one", r[1] > r[0] and r[2] and r[3] == r[1] and r[4] > r[3], str(r))
        r = E("""async()=>{const b=__cta.buses.find(b=>b.id==='1'),n=__n.length;await __cta.ciSay('fly',b);await new Promise(r=>setTimeout(r,300));return __n.length-n}""")
        check("the take-off is spoken in whole sentences, from the place's own recording", r in (2, 3) and any("/voice/fly/" in u and "core" not in u for u in got), str(r))
        check("voice: no page errors", not errs, "; ".join(errs[:2])); pg.context.close()

        pg, errs = N.open_at(br, port, reduced_motion="reduce"); E = pg.evaluate
        pg.click("#xpBtn"); pg.wait_for_function("__cta.chase&&__cta.chase.phase==='ride'", timeout=2000)
        check("reduced motion: it cuts there, flat, with no flying", E("__gl.map.getPitch()") < 1 and E("__cta.ROT.a") == 0); was = E("__cta.chase.t.id")
        E(SKIP, 31000); pg.wait_for_timeout(500); check("and cuts on to the next", E("__cta.chase.t.id") != was and E("__cta.chase.phase") == "ride" and E("__gl.people+__gl.busGL.drawn.people+__gl.doors") == 0 and not errs); pg.context.close()

        pg, errs = N.open_at(br, port, viewport={"width": 360, "height": 740}, is_mobile=True, has_touch=True); E = pg.evaluate
        r = E("[...document.querySelectorAll('.mark .tools .ibtn')].filter(b=>b.offsetWidth).map(b=>{const r=b.getBoundingClientRect();return[r.left,r.right]})")
        check("phone, 360 wide: every top button fits", all(a >= 0 and b <= 360 for a, b in r) and all(x[1] <= y[0] for x, y in zip(r, r[1:])) and E("document.documentElement.scrollWidth<=360"), f"{len(r)} buttons, last ends at {r[-1][1]:.0f}")
        pg.tap("#xpBtn"); pg.wait_for_function("__cta.chase&&__cta.chase.fly", timeout=3000); pg.wait_for_timeout(600)
        b = pg.locator("#xpExit").bounding_box(); check("phone: Exit is easy to hit, and works", b["height"] >= 36 and b["x"] + b["width"] < 360)
        E("()=>{__cta.chase.t0-=40000}"); pg.wait_for_function("__cta.chase.phase==='ride'", timeout=5000); pg.wait_for_timeout(2500)   # the flight ends at once
        r = E(POINT); check("phone: the card is all on screen, pointing at the train or bus", r["clear"] and r["dx"] < 4 and r["on"], str(r))
        pg.tap("#xpExit"); pg.wait_for_function("!__cta.chase", timeout=6000); check("phone: no page errors", not errs, "; ".join(errs[:2])); pg.context.close(); br.close()
    ok = sum(r[1] for r in results); print(f"\n{ok} of {len(results)} Explore checks passed (mock Worker, software graphics; live feeds, real phones and the sound itself not tested)")
    sys.exit(ok != len(results))


if __name__ == "__main__":
    main()
