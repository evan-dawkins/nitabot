"""The new map (?preview): drawn by the graphics card under the same stations, names and trains. Checks that the default page
never loads it, that map, markers and tracks line up flat and in a tilted ride, that taps still land, and that the page keeps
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


def open_at(br, port, query="?preview&xmas=0", setup=None, wait="window.__gl", **ctx):
    c = br.new_context(**{"viewport": {"width": 1280, "height": 800}, "color_scheme": "dark", **ctx})
    c.add_init_script("try{localStorage.setItem('nitabot.hideIntro','1');localStorage.setItem('nitabot.sound','off')}catch(e){};Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8})")
    c.route("**/*workers.dev/**", T.mock)
    c.route("**/*nationalmap.gov/**", lambda r: r.fulfill(status=200, content_type="image/png", body=T.PNG1))
    c.route("**/fonts.g*.com/**", lambda r: r.fulfill(status=200, content_type="text/css", body=""))
    pg = c.new_page(); errs = []
    pg.on("pageerror", lambda e: (errs.append(str(e)), print("page error:", e, getattr(e, "stack", "")[:300], flush=True)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" and "Failed to load resource" not in m.text else None)
    if setup:
        setup(pg)
    pg.goto(f"http://127.0.0.1:{port}/index.html{query}")
    pg.wait_for_function(f"window.__cta&&__cta.trains.length>10&&({wait})", timeout=30000)
    pg.wait_for_timeout(1200)
    return pg, errs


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

        asked = []
        pg, errs = open_at(br, port, "?xmas=0", lambda pg: pg.on("request", lambda r: asked.append(r.url)), "true")
        check("the default page doesn't load the new map", not any("/vendor/" in u for u in asked) and not pg.evaluate("!!window.__gl"))
        old = Image.open(io.BytesIO(pg.screenshot())).convert("RGB"); pg.context.close()

        pg, errs = open_at(br, port); E = pg.evaluate
        new = Image.open(io.BytesIO(pg.screenshot())).convert("RGB")
        spots = [(60, 700), (1150, 300), (600, 480), (300, 150)]
        check("the drawn map keeps its colours", all(sum(abs(a - b) for a, b in zip(old.getpixel(s), new.getpixel(s))) < 24 for s in spots), str([(old.getpixel(s), new.getpixel(s)) for s in spots]))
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

        # a ride: turned and tilted for real
        E("()=>{Object.assign(__cta.vb,__cta.fitAll());__cta.startRide()}"); pg.wait_for_function("__cta.chase&&__cta.chase.phase==='ride'", timeout=15000); pg.wait_for_timeout(1500)
        pitch = E("__gl.map.getPitch()"); check("a ride tilts the map itself", pitch > 20, f"{pitch:.0f} degrees")
        d, n = E(DRIFT); check("in a ride: stations sit exactly on the map", d < 1 and n > 5, f"{d:.2f} px, {n} stations")
        s, n = E(TRACK); check("in a ride: tracks are drawn where the trains run", s > .8 or n < 4, f"{s:.0%} of {n} points")
        off = E("(()=>{const t=__cta.chase.t,b=t.dot.parentNode.querySelector('.hit').getBoundingClientRect(),q=__gl.scr(t.shown);return Math.hypot(b.x+b.width/2-q[0],b.y+b.height/2-q[1])})()")
        check("in a ride: the train's tap area is on the train", off < 2, f"{off:.1f} px")
        E("document.querySelector('.rc-x').click()"); pg.wait_for_function("__cta.chase.phase==='rest'", timeout=15000); pg.wait_for_timeout(400)
        check("closing it goes back to the flat map", E("__gl.map.getPitch()===0&&!__cta.STATIONS.some(r=>r.g.hasAttribute('transform')||r.g.style.display==='none')"))
        pg.keyboard.press("t"); pg.wait_for_timeout(900)
        check("light mode recolours the map", E("(()=>{const s=getComputedStyle(document.documentElement);return __gl.map.getPaintProperty('lake','fill-color')===s.getPropertyValue('--lake').trim()&&document.documentElement.dataset.theme==='light'})()"))
        check("no page errors", not errs, "; ".join(errs[:3]))

        # the graphics card gives up, or never was there: the old map carries on
        E("__gl.map.getCanvas().getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()"); pg.wait_for_timeout(700)
        check("graphics lost: the old map takes over", E("!document.body.classList.contains('gl')&&getComputedStyle(document.querySelector('.track')).display!=='none'"))
        pg.context.close()
        pg, errs = open_at(br, port, setup=lambda pg: pg.context.route("**/vendor/**", lambda r: r.abort()), wait="true")
        check("map library missing: the old map stays", pg.evaluate("!document.body.classList.contains('gl')&&__cta.trains.length>10") and not errs, "; ".join(errs[:2]))
        br.close()
    failed = [n for n, ok in results if not ok]
    print(f"\n{len(results) - len(failed)} of {len(results)} new-map checks passed (mock Worker, software graphics; real speed not measured)")
    return bool(failed)


if __name__ == "__main__":
    raise SystemExit(main())
