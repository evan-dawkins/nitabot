"""Runs every test suite, several at a time, and says what failed. Each gets this working tree as it was at the start.

Run from the repo root:   python3 tests/run_all.py [how many at once, 4 unless you say]
"""
import concurrent.futures, glob, os, shutil, subprocess, sys, tempfile, time

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SLOW = ["newmap", "hardening long_tab", "explore", "buses", "hardening the_rest", "ambient_access"]        # started first, so none is left running alone at the end


def run(suite, root):
    t = time.time(); name, *part = suite.split()
    try:
        r = subprocess.run([sys.executable, f"tests/test_{name}.py", *part], cwd=root, capture_output=True, text=True, timeout=900); code, out = r.returncode, r.stdout + r.stderr[-800:] * (r.returncode != 0)
    except subprocess.TimeoutExpired:
        code, out = 1, "took over 15 minutes"
    last = next((x for x in reversed(out.strip().splitlines()) if " of " in x), out.strip()[-300:])
    print(f"{'ok  ' if code == 0 else 'FAIL'} {suite} {time.time() - t:.0f}s: {last}", *[x for x in out.splitlines() if x.startswith("FAIL")], sep="\n     " if code else "", flush=True)
    return code == 0


def main():
    names = sorted(os.path.basename(f)[5:-3] for f in glob.glob(os.path.join(ROOT, "tests", "test_*.py")))
    suites = SLOW + [n for n in names if n not in {s.split()[0] for s in SLOW}]
    t = time.time()
    with tempfile.TemporaryDirectory() as tmp:
        copies = [os.path.join(tmp, x) for x in "ab"]                      # test_page rebuilds the page, so it gets a copy of its own
        for c in copies:
            shutil.copytree(ROOT, c, ignore=shutil.ignore_patterns(".git", "out", "__pycache__"))
        with concurrent.futures.ThreadPoolExecutor(int(sys.argv[1]) if len(sys.argv) > 1 else 4) as ex:
            ok = list(ex.map(lambda s: run(s, copies[s == "page"]), suites))
    print(f"\n{sum(ok)} of {len(ok)} runs passed in {time.time() - t:.0f}s"); sys.exit(not all(ok))


if __name__ == "__main__":
    main()
