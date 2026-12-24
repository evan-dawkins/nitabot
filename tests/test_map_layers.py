"""NITABot map layers: the lake's glints cost almost nothing, and satellite photos on the simple map stay sharp in a ride and aren't
downloaded again when you zoom back. Headless Chromium against the MOCK Worker and stand-in photos (tests/test_page.py).

Run from the repo root:   python3 tests/test_map_layers.py
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_page as T
from playwright.sync_api import sync_playwright

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))


INK = """()=>{const c=document.getElementById('water'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0,h=0;
  for(let i=3;i<d.length;i+=4)if(d[i]){n++;h=(h*31+i+d[i])|0}return[n,h]}"""
# the photos on show: how many, and how big the sharpest ones are drawn, in screen pixels (each is 256 px)
TILES = """()=>{const on=[...document.querySelectorAll('.sat image')].filter(i=>i.style.display!=='none');
  return[on.length,Math.min(...on.map(i=>i.getAttribute('width')*innerWidth/__cta.vb.w))]}"""
ZOOM = "k=>{const v=__cta.vb;v.x+=v.w*(1-k)/2;v.y+=v.h*(1-k)/2;v.w*=k;v.h*=k}"


def main():
    srv = T.serve(); port = srv.server_address[1]
    with sync_playwright() as p:
        br = p.chromium.launch()
        pg, errs = T.open_page(br, port, gl=False); E = pg.evaluate
        pg.wait_for_function("__cta.trains.length > 0", timeout=20000); pg.wait_for_timeout(2000)
        a = E(INK); pg.wait_for_timeout(1500); b = E(INK)
        check("the lake's glints are drawn, and drift", a[0] > 100 and a[1] != b[1], f"{a[0]} pixels")
        n = E("document.getAnimations().filter(a=>a.playState==='running'&&a.animationName!=='xglow'&&a.effect.getTiming().iterations===Infinity).length")
        # (xglow: the header lights, December 24 and 25 only)
        check("no endless CSS animations on the resting map", n == 0, str(n))

        pg.emulate_media(reduced_motion="reduce"); pg.wait_for_timeout(500)
        a = E(INK); pg.wait_for_timeout(1200); b = E(INK)
        check("reduced motion: the glints are there but still", a[0] > 100 and a == b)
        pg.emulate_media(reduced_motion="no-preference")

        photos = []
        pg.on("request", lambda r: photos.append(r.url) if "nationalmap" in r.url else None)
        pg.keyboard.press("s"); pg.wait_for_timeout(2000)
        check("satellite photos load", len(photos) > 10, str(len(photos)))
        E(ZOOM, 1 / 8); pg.wait_for_timeout(2000)
        n = len(photos); E(ZOOM, 8); pg.wait_for_timeout(2000)
        check("zooming back out asks for no photo twice", len(photos) == n and len(set(photos)) == n, f"{n} then {len(photos)}")
        E("__cta.startRide()"); pg.wait_for_timeout(6500)
        n, px = E(TILES)
        check("in a ride, photos are close to their real size on screen", E("__cta.chase.phase") == "ride" and px * E("document.querySelector('#stage.tilt')?1.55:1") < 380, f"{px:.0f} px before the tilt")
        check("and there aren't too many", 0 < n <= 240, str(n))
        check("no page errors", not errs, "; ".join(errs[:3]))
        br.close()
    failed = [n for n, ok in results if not ok]
    print(f"\n{len(results) - len(failed)} of {len(results)} map-layer checks passed (mock Worker and photos)")
    return bool(failed)


if __name__ == "__main__":
    raise SystemExit(main())
