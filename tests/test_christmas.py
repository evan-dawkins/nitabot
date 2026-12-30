"""Christmas theme: on for December 24 and 25 in Chicago, every year, and never in ?dashboard.

The browser's clock is faked just before and after each edge, in 2026 and in 2031, with the visitor in another time zone.
Run from the repo root:   python3 tests/test_christmas.py
"""
import datetime, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from zoneinfo import ZoneInfo
from playwright.sync_api import sync_playwright
import test_page as T

results = []
PARTS = ["#xsnow", ".top .xlights", ".mark .xhat", ".xmerry"]
STATE = "ps=>ps.map(q=>!!document.querySelector(q))"


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail and not ok else ""))


def chicago(y, mo, d, h=0, mi=0, s=0):
    return datetime.datetime(y, mo, d, h, mi, s, tzinfo=ZoneInfo("America/Chicago"))


def open_at(br, port, query="", at=None, **ctx_args):
    ctx = br.new_context(**{"viewport": {"width": 1440, "height": 900}, "timezone_id": "Asia/Tokyo", **ctx_args})
    ctx.add_init_script("try{localStorage.setItem('nitabot.hideIntro','1')}catch(e){}")
    ctx.route("**/*workers.dev/**", T.mock)
    ctx.route("**/vendor/**", lambda r: r.abort())       # the simple map: a faked clock would have to paint every skipped minute (hats on the real one: test_newmap.py)
    ctx.route("**/*nationalmap.gov/**", lambda r: r.fulfill(status=200, content_type="image/png", body=T.PNG1))
    ctx.route("**/tiles.openfreemap.org/**", T.streets)
    ctx.route("**/fonts.googleapis.com/**", lambda r: r.fulfill(status=200, content_type="text/css", body=""))
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    if at:
        pg.clock.install(time=at)
    pg.goto(f"http://127.0.0.1:{port}/index.html{query}")
    pg.wait_for_function("window.__cta")
    return ctx, pg, errs


def main():
    srv = T.serve(); port = srv.server_address[1]
    with sync_playwright() as p:
        br = p.chromium.launch()
        on = lambda pg: pg.evaluate(STATE, PARTS)

        # a page left open across each edge switches by itself; nothing is reloaded
        for y in (2026, 2031):
            for name, at, before, after in (("start", chicago(y, 12, 23, 23, 59, 30), False, True),
                                            ("end", chicago(y, 12, 25, 23, 59, 30), True, False)):
                ctx, pg, errs = open_at(br, port, at=at)
                a = on(pg); pg.clock.fast_forward(20000); b = on(pg); pg.clock.fast_forward(12000); c = on(pg)
                check(f"{y} {name}: {'on' if before else 'off'} until midnight in Chicago", a == b == [before] * 4, f"{a} {b}")
                check(f"{y} {name}: {'on' if after else 'off'} just after, with no reload", c == [after] * 4, str(c))
                check(f"{y} {name}: no errors", not errs, "; ".join(errs[:3]))
                ctx.close()

        # forced on and off, and never on the dashboard
        july, xmas = chicago(2026, 7, 4, 12), chicago(2026, 12, 25, 12)
        for q, at, want in (("?xmas=1", july, True), ("?xmas=0", xmas, False), ("?dashboard", xmas, False), ("?dashboard&xmas=1", xmas, False)):
            ctx, pg, errs = open_at(br, port, q, at)
            pg.clock.fast_forward(61000)
            check(f"{q}: {'on' if want else 'off'}", on(pg) == [want] * 4 and pg.evaluate("document.querySelectorAll('.xhat').length>0") == want)
            ctx.close()

        # looks only: same layout, clicks go through, hats only on trains with a good report
        LAYOUT = "[...document.querySelectorAll('.top,.top button,.mark b,.state,.asof,.console,.zoom,.zoom button')].map(e=>{const r=e.getBoundingClientRect();return[r.x,r.y,r.width,r.height].map(Math.round).join()}).join('|')"
        for size in ({"width": 1440, "height": 900}, {"width": 390, "height": 844}):
            lay = []
            for q in ("?xmas=0", "?xmas=1"):
                ctx, pg, errs = open_at(br, port, q, viewport=size)
                pg.wait_for_function("__cta.trains.length>=%d" % T.N_TRAINS); pg.wait_for_timeout(2500)
                lay.append(pg.evaluate(LAYOUT))
                if q == "?xmas=0":
                    ctx.close()
            check(f"{size['width']} px: every control stays where it was", lay[0] == lay[1])
            check(f"{size['width']} px: no decoration takes a click", pg.evaluate("['#xsnow','.xlights','.mark .xhat'].every(q=>getComputedStyle(document.querySelector(q)).pointerEvents==='none')"))
            hats = pg.evaluate("""()=>{const t=__cta.trains.find(t=>t.known&&!t.stale&&!t.held),h=t.g.querySelector('.badge .xhat'),d=()=>getComputedStyle(h).display,o=[d()];
              t.g.classList.add('stale');o.push(d());t.g.classList.remove('stale');t.g.classList.add('held');o.push(d());t.g.classList.remove('held');return o}""")
            check(f"{size['width']} px: hats on good reports only", hats[0] != "none" and hats[1:] == ["none", "none"], str(hats))
            check(f"{size['width']} px: no errors", not errs, "; ".join(errs[:3]))
            if size["width"] == 1440:
                # hidden tab: the snow stops drawing; back again: it carries on
                pg.evaluate("""()=>{window.__n=0;const f=CanvasRenderingContext2D.prototype.clearRect;CanvasRenderingContext2D.prototype.clearRect=function(){if(this.canvas.id==='xsnow')__n++;return f.apply(this,arguments)};
                  window.__hide=v=>{Object.defineProperty(document,'hidden',{value:v,configurable:true});document.dispatchEvent(new Event('visibilitychange'))};__hide(true);__n=0}""")
                pg.wait_for_timeout(600); n0 = pg.evaluate("__n"); pg.evaluate("__hide(false)"); pg.wait_for_timeout(1000); n1 = pg.evaluate("__n")
                check("snow pauses in a hidden tab and resumes", n0 == 0 and n1 > 0, f"{n0} {n1}")
                check("snow draws at about 30 frames a second at most", n1 <= 36, str(n1))
            ctx.close()

        ctx, pg, errs = open_at(br, port, "?xmas=1", reduced_motion="reduce")
        check("reduced motion: decorations, no falling snow", on(pg) == [False, True, True, True])
        check("reduced motion: the lights don't blink", pg.evaluate("getComputedStyle(document.querySelector('.xlights'),'::before').animationName") == "none")
        ctx.close(); br.close()
    srv.shutdown()
    print(f"\n{sum(results)} of {len(results)} Christmas checks passed (mock Worker)")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
