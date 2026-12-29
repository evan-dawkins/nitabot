"""The map, drawn by the graphics card under the stations, names and trains. Checks that it looks like the old one, that map, markers and tracks line up flat and in a tilted ride, that taps still land, and that the page keeps
working without a graphics card. Headless Chromium (software graphics) against the MOCK Worker; real speed isn't measured.

Run from the repo root:   python3 tests/test_newmap.py
"""
import io, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_page as T
from PIL import Image
from playwright.sync_api import sync_playwright

results = []
GPU = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]


def check(name, ok, detail=""):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""), flush=True)


def open_at(br, port, query="?xmas=0", setup=None, wait="window.__gl", streets=True, page="index.html", **ctx):
    c = br.new_context(**{"viewport": {"width": 1280, "height": 800}, "color_scheme": "dark", **ctx})
    c.add_init_script("try{localStorage.setItem('nitabot.hideIntro','1');localStorage.setItem('nitabot.sound','off')}catch(e){};Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8})")
    c.route("**/*workers.dev/**", T.mock)
    c.route("**/*nationalmap.gov/**", lambda r: r.fulfill(status=200, content_type="image/png", body=T.PNG1))
    c.route("**/tiles.openfreemap.org/**", T.streets if streets else lambda r: r.abort())
    c.route("**/fonts.g*.com/**", lambda r: r.fulfill(status=200, content_type="text/css", body=""))
    pg = c.new_page(); errs = []
    pg.on("pageerror", lambda e: (errs.append(str(e)), print("page error:", e, getattr(e, "stack", "")[:300], flush=True)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    if setup:
        setup(pg)
    pg.goto(f"http://127.0.0.1:{port}/{page}{query}")
    pg.wait_for_function(f"window.__cta&&__cta.trains.length>10&&({wait})", timeout=30000)
    pg.wait_for_timeout(1200)
    return pg, errs


# put a sure train of one line in the middle, w map units across
AT = """([key,w])=>{const t=__cta.trains.find(t=>t.L.key===key&&t.known&&!t.stale&&!t.held&&!t.hidden),v=__cta.vb;if(!t)return false;v.w=w;v.h=w*innerHeight/innerWidth;v.x=t.shown[0]-v.w/2;v.y=t.shown[1]-v.h/2;return true}"""


# the furthest any on-screen station is from where MapLibre itself puts it
DRIFT = """()=>{let worst=0,n=0;for(const r of __cta.STATIONS){const a=__gl.scr(r.xy);if(a[0]<0||a[1]<0||a[0]>innerWidth||a[1]>innerHeight)continue;
  const[la,lo]=__gl.ungeo(...r.xy),b=__gl.map.project([lo,la]);n++;worst=Math.max(worst,Math.hypot(a[0]-b.x,a[1]-b.y))}return[worst,n]}"""
# points along stretches with one line only: is that line's colour there? Read straight off the canvas, so a moving camera can't get between
TRACK = """()=>{const g=__gl.map.getCanvas().getContext('webgl2'),k=__gl.map.getPixelRatio(),px=new Uint8Array(36);let n=0,hit=0;__gl.map.redraw();
  for(const key of['red','y','org','blue'])for(const r of __cta.LINES[key].routes)for(let i=4;i<r.anc.length-4;i+=2){if(r.slot[i]||r.slot[i-1])continue;
    const q=__gl.scr([(r.off[i][0]+r.off[i+1][0])/2,(r.off[i][1]+r.off[i+1][1])/2]);if(q[0]<9||q[0]>innerWidth-9||q[1]<9||q[1]>innerHeight-9)continue;
    g.readPixels(Math.round(q[0]*k)-1,Math.round((innerHeight-q[1])*k)-1,3,3,g.RGBA,g.UNSIGNED_BYTE,px);n++;
    const c=[1,3,5].map(j=>parseInt(__cta.LINES[key].color.slice(j,j+2),16));let ok=false;for(let j=0;j<36;j+=4)ok=ok||Math.abs(px[j]-c[0])+Math.abs(px[j+1]-c[1])+Math.abs(px[j+2]-c[2])<60;hit+=ok}
  return[hit/Math.max(1,n),n]}"""


def main():
    srv = T.serve(); port = srv.server_address[1]
    with sync_playwright() as p:
        br = p.chromium.launch(args=GPU)

        pg, errs = open_at(br, port, wait="true", page="classic.html")
        old = Image.open(io.BytesIO(pg.screenshot())).convert("RGB"); pg.context.close()

        pg, errs = open_at(br, port, streets=False)
        new = Image.open(io.BytesIO(pg.screenshot())).convert("RGB")
        spots = [(60, 700), (1150, 300), (600, 480), (300, 150)]
        pg.context.close(); check("the plain stand-in keeps the old map's colours", all(sum(abs(a - b) for a, b in zip(old.getpixel(s), new.getpixel(s))) < 24 for s in spots), str([(old.getpixel(s), new.getpixel(s)) for s in spots]))
        pg, errs = open_at(br, port); E = pg.evaluate
        d, n = E(DRIFT); check("flat: stations sit exactly on the map", d < .5 and n > 60, f"{d:.2f} px off at most, {n} stations")
        s, n = E(TRACK); check("flat: tracks are drawn where the trains run", s > .8 and n > 15, f"{s:.0%} of {n} points")
        E("()=>{const v=__cta.vb,p=__cta.STN.get('40380').xy;v.w=160;v.h=100;v.x=p[0]-80;v.y=p[1]-50}"); pg.wait_for_timeout(900)
        d, n = E(DRIFT); check("zoomed in: stations sit exactly on the map", d < .5 and n > 10, f"{d:.2f} px, {n} stations")
        r = E("(()=>{const b=__cta.STN.get('40380').g.getBoundingClientRect();return[b.x+b.width/2,b.y+b.height/2]})()")
        pg.mouse.click(*r); pg.wait_for_timeout(300)
        check("tapping a station opens its times", E("__cta.spopRec&&__cta.spopRec.id") == "40380")
        E("__cta.closeStationPop()")

        # focus: the other lines fade
        E("__cta.setFocus('red')")
        try: pg.wait_for_function("__gl.tracks.every(t=>(t.key==='red')===(t.k>.5))", timeout=8000); ok = True
        except Exception: ok = False
        check("picking a line fades the others", ok)
        E("__cta.setFocus(null)"); pg.wait_for_timeout(1200)

        # the new trains: a sign with a tail from far away, a 3D train close in, and only for trains the feed is sure of
        check("every train has its line's sign", E("__cta.trains.every(t=>t.badge.querySelector('.code').textContent.length>0)&&document.body.classList.contains('signs')"))
        check("from far away there are no 3D trains", E("__cta.trains.every(t=>!t.in3d)"))
        for key in ("red", "bnsf"):
            E(AT, [key, 14]); pg.wait_for_timeout(700)
            check(f"close in: a 3D {key} train", E("k=>__cta.trains.some(t=>t.L.key===k&&t.in3d&&__gl.models.get(t).visible)", key))
        w = E("""()=>{let worst=0;for(const[t,m]of __gl.models)if(m.visible)m.children.forEach(c=>{if(!c.visible)return;const o=t.L.routes[t.ri].off;let b=1e9;for(let i=1;i<o.length;i++){
          const[a,d]=[o[i-1],o[i]],P=__gl.centre(c),x=d[0]-a[0],y=d[1]-a[1],k=Math.max(0,Math.min(1,((P[0]-a[0])*x+(P[1]-a[1])*y)/(x*x+y*y||1)));b=Math.min(b,Math.hypot(a[0]+k*x-P[0],a[1]+k*y-P[1]))}
          worst=Math.max(worst,b*innerWidth/__cta.vb.w)});return worst}""")
        check("its cars sit on their own side of their line", 1 < w < 10, f"{w:.1f} px off at most")
        # two trains meeting, then one right behind the other: neither may run through the other
        PAIR = """([way,apart])=>new Promise(ok=>{const[a,b]=__cta.trains.filter(t=>t.L.key==='red'&&t.known),keep=[b.ri,b.segFrom,b.segTo,b.dirSign,b.stale,b.held];
          const s=a.segTo;a.segFrom=s;a.ahead=b.ahead=null;b.ri=a.ri;b.segFrom=b.segTo=s-a.dirSign*apart;b.dirSign=a.dirSign*way;
          setTimeout(()=>{const x=a.cars.find(Boolean),y=b.cars.find(Boolean),r={both:!!(a.in3d&&b.in3d),touch:__gl.touch(a,b),size:+a.fit.toFixed(2),px:Math.hypot(x.x-y.x,x.y-y.y)*innerWidth/__cta.vb.w};
            [b.ri,b.segFrom,b.segTo,b.dirSign,b.stale,b.held]=keep;ok(r)},2500)})"""
        E(AT, ["red", 15]); pg.wait_for_timeout(700)
        m = E(PAIR, [-1, .03]); check("trains going opposite ways pass side by side", m["both"] and not m["touch"] and m["size"] > .95, str(m))
        m = E(PAIR, [1, .045]); check("a train close behind another doesn't run into it", m["both"] and not m["touch"] and m["size"] < .95, str(m))
        r = E("""()=>new Promise(ok=>{const t=__cta.trains.find(t=>t.L.key==='red'&&t.in3d),keep=[t.segFrom,t.segTo],i=10,rec=__cta.STATIONS.find(r=>r.inst.some(q=>q.r===t.L.routes[t.ri])&&r.id===t.L.routes[t.ri].ids[i]),v=__cta.vb;
          v.x=rec.xy[0]-v.w/2;v.y=rec.xy[1]-v.h/2;const see=()=>+getComputedStyle(rec.shape).opacity;t.ahead=null;t.segFrom=t.segTo=i+t.dirSign*.02;
          setTimeout(()=>{const on=see();t.segFrom=t.segTo=i-t.dirSign*.4;setTimeout(()=>{const off=see();[t.segFrom,t.segTo]=keep;ok({on,off,stop:rec.label})},1200)},1200)})""")
        check("a station's marker steps aside under a 3D train and comes back", r["on"] < .1 and r["off"] > .9, str(r)); E(AT, ["red", 15]); pg.wait_for_timeout(700)
        E("""()=>{const t=__cta.trains.find(t=>t.in3d);window.__t=t;window.__d=t.dirSign}""")
        check("close in, the 3D train's sign is gone but can still be tapped", E("+getComputedStyle(__t.badge).opacity===0&&getComputedStyle(__t.badge.querySelector('.hit')).pointerEvents!=='none'"), E("getComputedStyle(__t.badge).opacity"))
        E("__t.dirSign=0"); pg.wait_for_timeout(400)
        check("a train whose position isn't sure keeps its sign", E("getComputedStyle(__t.badge).opacity==='1'"))
        check("a train whose position isn't sure gets no 3D cars", E("!__t.in3d&&!__gl.models.get(__t).visible")); E("__t.dirSign=__d")
        pg.keyboard.press("c"); pg.wait_for_timeout(500)
        check("C goes back to arrows, and it's remembered", E("!document.body.classList.contains('signs')&&__cta.trains.every(t=>!t.in3d)&&localStorage.getItem('nitabot.arrows')==='1'"))
        pg.keyboard.press("c"); pg.wait_for_timeout(300)

        # two maps
        VIS = "l=>__gl.map.getLayer(l)?__gl.map.getLayoutProperty(l,'visibility')!=='none':null"
        check("it opens on the street map, credited, over none of the drawn land", E(VIS, "st-water") and not E(VIS, "city") and "OpenStreetMap" in E("document.getElementById('satcred').innerText") and E("document.getElementById('satcred').checkVisibility()"))
        check("street map: no 3D buildings, no town names, street names upright", E(VIS, "st-building-3d") is None and E(VIS, "st-city") is None and E("__gl.map.getLayoutProperty('st-highway-name-major','text-pitch-alignment')") == "viewport")
        # the map's credit never lies over a card, wherever the train or station is
        OVER = """id=>{const a=document.getElementById(id).getBoundingClientRect(),c=document.getElementById('satcred').getBoundingClientRect();return a.height>50&&c.height>5&&a.bottom>c.top}"""
        E("()=>{const v=__cta.vb,t=__cta.trains.find(t=>t.L.key==='red'&&!t.hidden);__cta.selectTrain(t);v.y=t.shown[1]-v.h*.9}"); pg.wait_for_timeout(600); a = E(OVER, "card"); E("__cta.closeCard()")
        E("()=>{const v=__cta.vb,r=__cta.STN.get('40380');v.y=r.xy[1]-v.h*.9;__cta.openStationPop(r)}"); pg.wait_for_timeout(600); b = E(OVER, "spop"); E("__cta.closeStationPop()")
        check("cards stop above the map's credit", not a and not b, f"train {a}, station {b}")
        photos = []; pg.on("request", lambda r: photos.append(r.url) if "nationalmap" in r.url else None)
        pg.keyboard.press("s"); pg.wait_for_timeout(800)
        check("satellite asks for the photos in view, each once", 0 < len(photos) < 150 and len(set(photos)) == len(photos), f"{len(photos)} photos")
        check("S: satellite", E(VIS, "sat") and not E(VIS, "st-water") and E("document.body.classList.contains('satmode')"))
        pg.keyboard.press("s"); pg.wait_for_timeout(300)
        check("S again: back to streets, never the drawn land", E(VIS, "st-water") and not E(VIS, "sat") and not E(VIS, "city"))

        # a ride: turned and tilted for real
        E("()=>{Object.assign(__cta.vb,__cta.fitAll());const r=Math.random;Math.random=()=>0;__cta.startRide();Math.random=r}"); pg.wait_for_function("__cta.chase&&__cta.chase.phase==='ride'", timeout=15000); pg.wait_for_timeout(1500)
        pitch = E("__gl.map.getPitch()"); check("a ride tilts the map itself", 55 < pitch < 62, f"{pitch:.0f} degrees")
        side, down = E("(()=>{const c=__cta.chase,d=c.a*180/Math.PI+90+c.t.rot;return[((d%360)+540)%360-180,__gl.scr(c.t.shown)[1]/innerHeight]})()")
        check("a ride looks from behind and to one side, the train just below the middle", 10 < side < 65 and .5 < down < .62, f"{side:.0f} degrees to the side, {down:.0%} down")
        fast = E("""()=>new Promise(ok=>{const b=()=>__gl.map.getBearing();let l=performance.now(),p=b(),m=0;const end=l+3000;(function f(){requestAnimationFrame(now=>{const q=b(),t=performance.now(),d=Math.abs(((q-p)%360+540)%360-180);
          m=Math.max(m,d/Math.max(.016,(t-l)/1000));l=t;p=q;t<end?f():ok(m)})})()})""")
        check("a ride never swings round fast", fast < 40, f"{fast:.0f} degrees a second at most")
        d, n = E(DRIFT); check("in a ride: stations sit exactly on the map", d < 1 and n > 1, f"{d:.2f} px, {n} stations")
        s, n = E(TRACK); check("the ride is on an 'L' train, where stations are close", E("__cta.chase.t.L.sys") == "cta", E("__cta.chase.t.L.key")); check("in a ride: tracks are drawn where the trains run", s > .8 or n < 4, f"{s:.0%} of {n} points")
        n = E("(()=>{const m=Map.prototype,o=m.set;let n=0;m.set=function(k,v){n++;return o.call(this,k,v)};try{__cta.layoutLabels()}finally{m.set=o}return n})()")
        check("in a ride: placing the names only looks at the screen", n < 1500, f"{n} squares")     # track behind the tilted camera once made it tens of thousands, a stutter every 0.4 s
        off = E("(()=>{const t=__cta.chase.t,b=t.dot.parentNode.querySelector('.hit').getBoundingClientRect(),q=__gl.scr(t.shown);return Math.hypot(b.x+b.width/2-q[0],b.y+b.height/2-q[1])})()")
        check("in a ride: the train's tap area is on the train", off < 2, f"{off:.1f} px")
        E("document.querySelector('.rc-x').click()"); pg.wait_for_function("__cta.chase.phase==='rest'", timeout=15000); pg.wait_for_timeout(400)
        check("closing it goes back to the flat map", E("__gl.map.getPitch()===0&&!__cta.STATIONS.some(r=>r.g.hasAttribute('transform')||r.g.style.display==='none')"), str(E("[__gl.map.getPitch(),__cta.chase&&__cta.chase.phase,__cta.STATIONS.filter(r=>r.g.hasAttribute('transform')||r.g.style.display==='none').length]")))
        pg.keyboard.press("t"); pg.wait_for_timeout(900)
        check("light mode recolours the map", E("(()=>{const s=getComputedStyle(document.documentElement);return __gl.map.getPaintProperty('lake','fill-color')===s.getPropertyValue('--lake').trim()&&document.documentElement.dataset.theme==='light'})()"))
        check("no page errors", not errs, "; ".join(errs[:3]))

        # reduced motion: Follow keeps the train centred on a flat, unturned map. A phone rides like a computer
        RIDE = "(q)=>{const t=__cta.trains.find(t=>t.known&&!t.stale&&!t.held&&!t.hidden&&t.rot!=null);if(q)__cta.selectTrain(t);else __cta.startRide()}"
        pg2, e2 = open_at(br, port, reduced_motion="reduce"); pg2.evaluate(RIDE, True); pg2.wait_for_timeout(400); pg2.evaluate("document.querySelector('#card .fl').click()"); pg2.wait_for_timeout(1500)
        check("reduced motion: Follow stays flat and still", pg2.evaluate("__gl.map.getPitch()===0&&__gl.map.getBearing()===0&&!__cta.chase") and not e2, "; ".join(e2[:2])); pg2.context.close()
        pg2, e2 = open_at(br, port, viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True); pg2.evaluate(RIDE, False); pg2.wait_for_function("__cta.chase.phase==='ride'", timeout=15000); pg2.wait_for_timeout(8000)   # it eases closer for 9 s
        check("phone: a ride tilts and shows the 3D train, as on a computer", pg2.evaluate("__gl.map.getPitch()>55&&__cta.chase.t.in3d") and not e2, "; ".join(e2[:2])); pg2.context.close()
        # phone, upright and on its side: Follow leaves a slim strip; tapped, it opens to the stops and the train moves clear of it
        ON = "(()=>{const c=document.getElementById('card'),r=c.getBoundingClientRect(),q=__gl.scr(__cta.chase.t.shown);return{h:r.height,slim:c.classList.contains('slim'),clear:q[1]>90&&(q[1]<r.top-20||q[0]>r.right+20||q[0]<r.left-20),on:q[0]>0&&q[0]<innerWidth&&q[1]<innerHeight,riding:__cta.chase.phase}})()"
        for name, w, h in (("phone", 390, 844), ("phone on its side", 844, 390)):
            pg2, e2 = open_at(br, port, viewport={"width": w, "height": h}, has_touch=True, is_mobile=True); pg2.evaluate(RIDE, True); pg2.wait_for_timeout(900)
            big = pg2.evaluate("document.getElementById('card').offsetHeight"); pg2.evaluate("document.querySelector('#card .fl').click()"); pg2.wait_for_function("__cta.chase.phase==='ride'", timeout=15000); pg2.wait_for_timeout(800)
            a = pg2.evaluate(ON); pg2.evaluate("document.querySelector('#card .sl').click()"); pg2.wait_for_timeout(2500); b = pg2.evaluate(ON); pg2.evaluate("document.querySelector('#card .mn').click()"); pg2.wait_for_timeout(300); c = pg2.evaluate(ON)
            check(f"{name}: following shows a slim strip", a["slim"] and a["h"] < 70 < big and a["on"] and c["slim"], f"{big} -> {a}, folded again {c}")
            check(f"{name}: tapping the strip opens the stops, the train clear of them, still riding", not b["slim"] and b["h"] > 120 and b["clear"] and b["on"] and b["riding"] == "ride", str(b))
            pg2.evaluate("document.querySelector('#card .x').click()"); pg2.wait_for_function("!__cta.chase", timeout=15000)
            check(f"{name}: its x stops following, back to the flat map", pg2.evaluate("__gl.map.getPitch()===0&&!document.getElementById('card').classList.contains('on')") and not e2, "; ".join(e2[:2])); pg2.context.close()

        # O'Hare's airport train (simulated): Follow rides along with it too, and it always says it's simulated
        for name, kw in (("computer", {}), ("phone", dict(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True))):
            pg2, e2 = open_at(br, port, **kw); E2 = pg2.evaluate
            E2("()=>{Object.assign(__cta.vb,__ats.atsView())}"); pg2.wait_for_timeout(700); E2("()=>{window.__t=__ats.TR.find(t=>t.pose.at<0)||__ats.TR[0];__cta.openStationPop(__t.rec)}"); pg2.wait_for_timeout(500)
            E2("document.querySelector('#spop .fl').click()"); pg2.wait_for_function("__cta.chase&&__cta.chase.phase==='ride'", timeout=15000); pg2.wait_for_timeout(3000)
            r = E2("(()=>{const q=__gl.scr(__t.shown),c=document.getElementById('spop');return{pitch:__gl.map.getPitch(),whole:__t.in3d&&__t.cars.every(Boolean),on:q[0]>0&&q[0]<innerWidth&&q[1]>0&&q[1]<innerHeight,says:/simulated/i.test(c.innerText),slim:c.classList.contains('slim'),counted:__cta.trains.includes(__t)}})()")
            check(f"airport train, {name}: Follow rides along in 3D, still marked simulated and not counted", r["pitch"] > 55 and r["whole"] and r["on"] and r["says"] and r["slim"] == (name == "phone") and not r["counted"], str(r))
            if name == "phone":
                pg2.tap("#spop .sl"); pg2.wait_for_timeout(400); check("airport train, phone: a finger on the strip opens its stops, still riding", E2("!!__cta.chase&&__cta.chase.phase==='ride'&&!document.getElementById('spop').classList.contains('slim')"))
            E2("document.querySelector('#spop .x').click()"); pg2.wait_for_function("!__cta.chase", timeout=15000)
            check(f"airport train, {name}: closing it goes back to the airport, flat", E2("__gl.map.getPitch()===0&&!__cta.spopRec&&__ats.alpha>.5") and not e2, "; ".join(e2[:2])); pg2.context.close()

        # Christmas: one upright hat on top of each sign, or on the arrow
        pg2, e2 = open_at(br, port, "?xmas=1"); pg2.wait_for_timeout(500)
        HATS = """()=>{const T=__cta.trains.filter(t=>t.known&&!t.stale&&!t.held&&!t.hidden),shown=h=>h.getBoundingClientRect().width>0;
          return T.length>10&&T.every(t=>{const n=[...t.g.querySelectorAll('.xhat')].filter(shown);if(n.length!==1)return false;if(!document.body.classList.contains('signs'))return true;
            const a=n[0].getBoundingClientRect(),b=t.badge.querySelector('.body:not(.nose)').getBoundingClientRect();return a.bottom<b.top+b.height/2&&a.top<b.top&&a.left<b.right&&a.right>b.left})}"""
        check("Christmas: a hat on top of every sign", pg2.evaluate(HATS))
        pg2.keyboard.press("c"); pg2.wait_for_timeout(400)
        check("Christmas: the arrows keep theirs", pg2.evaluate(HATS) and not e2, "; ".join(e2[:2])); pg2.context.close()

        # Christmas on a ride: the snow has depth (near flakes many times the size of far ones), and goes flat again after
        pg2, e2 = open_at(br, port, "?xmas=1"); pg2.wait_for_timeout(500)
        SIZES = """()=>new Promise(ok=>{const P=Path2D.prototype,o=P.arc,r=[];P.arc=function(x,y,q,...a){r.push(q);return o.call(this,x,y,q,...a)};setTimeout(()=>{P.arc=o;r.sort((a,b)=>a-b);ok(r.length?r[Math.floor(r.length*.98)]/r[Math.floor(r.length*.1)]:0)},1500)})"""
        flat = pg2.evaluate(SIZES); pg2.evaluate("__cta.startRide()"); pg2.wait_for_function("__cta.chase&&__cta.chase.phase==='ride'", timeout=15000); pg2.wait_for_timeout(1500); ride = pg2.evaluate(SIZES)
        pg2.evaluate("document.querySelector('.rc-x').click()"); pg2.wait_for_function("__cta.chase.phase==='rest'", timeout=15000); after = 9
        for _ in range(8):                      # it fades over in 1.6 s, longer on a slow machine
            after = pg2.evaluate(SIZES)
            if 1 < after < 2:
                break
        check("Christmas: the snow is 3D on a ride and flat before and after", 1 < flat < 2 and ride > 3 and 1 < after < 2 and not e2, f"near flakes {ride:.1f} times far ones, {flat:.1f} before, {after:.1f} after {e2[:2]}"); pg2.context.close()

        # the street map's server doesn't answer
        pg2, _ = open_at(br, port, setup=lambda pg: pg.add_init_script("localStorage.setItem('nitabot.map','drawn')"), streets=False); pg2.wait_for_timeout(500)
        check("street map not answering (and drawn saved from before): says so, on plain land", "isn't answering" in pg2.evaluate("document.getElementById('satcred').innerText") and pg2.evaluate(VIS, "city"))
        pg2.context.unroute("**/tiles.openfreemap.org/**"); pg2.context.route("**/tiles.openfreemap.org/**", T.streets)
        try: pg2.wait_for_function("__gl.map.getLayer('st-water')", timeout=35000); pg2.wait_for_timeout(300); ok = pg2.evaluate(VIS, "st-water") and not pg2.evaluate(VIS, "city")
        except Exception: ok = False
        check("and the streets come once it answers again", ok); pg2.context.close()

        # who gets what: no WebGL 2 and Desk Glance's ?dashboard get the frozen page, a saved Cute trains choice becomes the new trains
        NOGL = "const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k){return/webgl/.test(k)?null:g.apply(this,arguments)}"
        for name, q, js in (("no WebGL", "?xmas=0", NOGL), ("?dashboard", "?dashboard&xmas=1", "")):
            pg2, e2 = open_at(br, port, q, setup=lambda pg: pg.add_init_script(js), wait="true")
            check(f"{name}: goes to classic.html, address options kept", pg2.url.endswith("/classic.html" + q) and not pg2.evaluate("!!document.querySelector('.badge,.xhat')") and not e2, pg2.url + "; ".join(e2[:2])); pg2.context.close()
        pg2, e2 = open_at(br, port, setup=lambda pg: pg.add_init_script("localStorage.setItem('nitabot.cuteTrains','1');localStorage.setItem('nitabot.satellite','1')"))
        check("a saved Cute trains choice becomes the new trains, saved satellite stays", pg2.evaluate("document.body.classList.contains('signs')&&document.body.classList.contains('satmode')&&__gl.map.getLayoutProperty('sat','visibility')==='visible'")); pg2.context.close()

        # the graphics card gives up, or never was there: the old map carries on
        # a graphics card that can't keep up gets fewer pixels: everything still lines up
        pg2, e2 = open_at(br, port, device_scale_factor=2); pg2.evaluate("__gl.map.setPixelRatio(1)"); pg2.wait_for_timeout(600); q, n = pg2.evaluate(TRACK)
        check("fewer pixels: tracks still drawn where the trains run", q > .8 and n > 15 and not e2, f"{q:.0%} of {n} points"); pg2.context.close()
        E("()=>{const v=__cta.vb,c=[v.x+v.w/2,v.y+v.h/2];v.w/=6;v.h/=6;v.x=c[0]-v.w/2;v.y=c[1]-v.h/2}"); pg.wait_for_timeout(500)
        E("__gl.map.getCanvas().getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()"); pg.wait_for_timeout(700)
        check("graphics lost: the simple map's tracks catch up with the zoom", E("Object.values(__cta.LINES).every(L=>L.routes.every(r=>r.el.getAttribute('d').startsWith('M'+r.off[0].map(v=>v.toFixed(2)).join())))"))
        check("graphics lost: the old map takes over", E("!document.body.classList.contains('gl')&&getComputedStyle(document.querySelector('.track')).display!=='none'"))
        pg.context.close()
        pg, errs = open_at(br, port, setup=lambda pg: pg.context.route("**/vendor/**", lambda r: r.abort()), wait="true")
        check("map library missing: the old map stays", pg.evaluate("!document.body.classList.contains('gl')&&__cta.trains.length>10") and not errs, "; ".join(errs[:2]))
        pg.keyboard.press("s"); check("and S goes straight to satellite, there are no streets on it", pg.evaluate("document.body.classList.contains('satmode')"))
        br.close()
    failed = [n for n, ok in results if not ok]
    print(f"\n{len(results) - len(failed)} of {len(results)} new-map checks passed (mock Worker, software graphics; real speed not measured)")
    return bool(failed)


if __name__ == "__main__":
    raise SystemExit(main())
