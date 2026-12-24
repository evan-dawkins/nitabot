"""Checks the train test page: lined up on all three backgrounds, smooth round the Loop, and how hard it works the browser.

Run from the repo root:   python3 prototype/check.py     (needs the internet: real map tiles; uses your installed Chrome)
"""
import functools, http.server, io, math, os, threading
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
failed = []


def check(name, ok, detail):
    print(("PASS " if ok else "FAIL ") + f"{name}  ({detail})", flush=True)
    if not ok:
        failed.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


# where the 3D train's own camera puts its front, against where the map puts the same point
DRIFT = """()=>{const p=__p,e=p.cam.projectionMatrix.elements,W=innerWidth,H=innerHeight,q=p.map.project(p.ll(p.train.xy));
  return Math.hypot((e[12]/e[15]+1)/2*W-q.x,(1-e[13]/e[15])/2*H-q.y)}"""
# points along the track just ahead of the train, on screen, with the direction across the track
AHEAD = """()=>{const p=__p,out=[],px=p.mpp()*.03;for(let i=3;i<14;i++){const f=d=>p.map.project(p.ll(p.at(d))),d=p.train.d+i*20*px,a=f(d-px),b=f(d+px),c=f(d),l=Math.hypot(b.x-a.x,b.y-a.y);
  if(c.x>360&&c.x<innerWidth-20&&c.y>20&&c.y<innerHeight-110)out.push([c.x,c.y,-(b.y-a.y)/l,(b.x-a.x)/l])}return out}"""
CAMERA = """ms=>new Promise(r=>{const a=[],t0=performance.now();const f=n=>{a.push([n,__p.map.getBearing()]);n-t0<ms?requestAnimationFrame(f):r(a)};requestAnimationFrame(f)})"""


def track_error(pg):
    """Furthest the drawn track's middle sits from where the train will run, in pixels."""
    pg.evaluate("()=>{__p.map.setLayoutProperty('stn','visibility','none');__p.map.setLayoutProperty('names','visibility','none');return 0}")
    pg.wait_for_timeout(400)
    pg.evaluate("__p.hold=true")                                        # stand still, or the map slides on while the picture is taken
    pg.wait_for_timeout(300)
    pts, im = pg.evaluate(AHEAD), Image.open(io.BytesIO(pg.screenshot())).convert("RGB")
    pg.evaluate("()=>{__p.hold=false;for(const l of['stn','names'])__p.map.setLayoutProperty(l,'visibility','visible')}")
    worst, used = 0, 0
    for x, y, nx, ny in pts:
        on = [o / 2 for o in range(-24, 25) if sum(abs(a - b) for a, b in zip(im.getpixel((round(x + nx * o / 2), round(y + ny * o / 2))), (138, 90, 54))) < 40]
        if on:
            used += 1
            lo = hi = min(on, key=abs)                                  # only the unbroken band nearest the train's path
            while lo - .5 in on:
                lo -= .5
            while hi + .5 in on:
                hi += .5
            worst = max(worst, abs((lo + hi) / 2))
    return worst, used, len(pts)


def main():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        br = p.chromium.launch(channel="chrome", args=["--enable-gpu", "--use-angle=metal"])
        ctx = br.new_context(viewport={"width": 1920, "height": 1080}, color_scheme="dark")
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(f"http://127.0.0.1:{srv.server_address[1]}/prototype/")
        pg.wait_for_function("window.__p&&document.getElementById('stat').textContent.includes('frames')", timeout=40000)
        cdp = ctx.new_cdp_session(pg)
        cdp.send("Performance.enable")

        def busy(label, limit):
            m = lambda: {q["name"]: q["value"] for q in cdp.send("Performance.getMetrics")["metrics"]}
            a, t = m(), pg.evaluate("performance.now()")
            frames = len(pg.evaluate(CAMERA, 6000))
            b, dt = m(), (pg.evaluate("performance.now()") - t) / 1000
            pct, fps = (b["TaskDuration"] - a["TaskDuration"]) / dt * 100, frames / dt
            check(f"speed: {label}", fps > 55 and pct < limit, f"{fps:.0f} frames a second, {pct:.0f}% busy")

        busy("whole line", 50)
        pg.evaluate("__p.toStop('Chicago')")
        pg.click("#ride")
        pg.wait_for_timeout(15000)
        for bg in ("drawn", "street", "satellite"):
            pg.click(f"[data-bg={bg}]")
            pg.evaluate("__p.toStop('Chicago')")                        # the same clear stretch each time: further on, two Brown Line tracks merge and read as one wide one
            pg.wait_for_timeout(5000)
            if os.environ.get("SHOTS"):
                pg.screenshot(path=os.path.join(os.environ["SHOTS"], f"check-{bg}.png"))
            busy(f"ride, {bg}", 50)
            drift = pg.evaluate(DRIFT)
            worst, used, n = track_error(pg)
            check(f"lined up: {bg}", drift <= 2 and worst <= 2 and used >= 4, f"train {drift:.2f} px from its spot; track up to {worst:.1f} px off, {used} of {n} points seen")

        # round the Loop: the camera's turning never exceeds its limit and never jumps
        pg.click("[data-bg=drawn]")
        for stop in ("Quincy", "Harold Washington", "Washington/Wabash", "Clark/Lake"):
            pg.evaluate("s=>__p.toStop(s)", stop)
            pg.wait_for_timeout(6000)                                   # let the camera settle after the jump
            pg.evaluate("s=>__p.toStop(s)", stop)
            a = pg.evaluate(CAMERA, 45000)
            rate = [((b[1] - c[1] + 540) % 360 - 180) / max(1, b[0] - c[0]) * 1000 for c, b in zip(a, a[1:])]
            jump = max(abs(x - y) for x, y in zip(rate, rate[1:]))
            check(f"smooth after {stop}", sum(abs(r) for r in rate) / 60 > 45 and max(map(abs, rate)) < 27 and jump < 8, f"turned {sum(abs(r) for r in rate) / 60:.0f} degrees, fastest {max(map(abs, rate)):.1f} a second, biggest change between frames {jump:.1f}")
        check("no page errors", not errs, "; ".join(errs[:3]) or "none")
        br.close()
    print("\n" + ("All checks passed" if not failed else f"{len(failed)} failed") + " (simulated train; a real phone isn't covered)")
    return bool(failed)


if __name__ == "__main__":
    raise SystemExit(main())
