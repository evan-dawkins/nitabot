"""Record the live train feeds, for tools/score_positions.py to replay. Asks the Worker for both feeds every 5 seconds
(24 requests a minute) and saves each answer with the moment it arrived. Nothing on the page uses this.

    python3 tools/record_positions.py out.jsonl.gz 30        (minutes)
"""
import concurrent.futures, gzip, json, sys, time, urllib.request

WORKER = "https://transit-aquarium.edawk10.workers.dev"
FEEDS = {"cta": "/cta/positions", "metra": "/?trips=1"}
EVERY = 5


def ask(feed):
    try:
        rq = urllib.request.Request(WORKER + FEEDS[feed], headers={"User-Agent": "Mozilla/5.0", "Cache-Control": "no-store"})
        with urllib.request.urlopen(rq, timeout=15) as r:
            body = json.load(r)
        return {"t": int(time.time() * 1000), "feed": feed, "body": body}
    except Exception as e:
        return {"t": int(time.time() * 1000), "feed": feed, "error": str(e)[:200]}


def main(path, minutes):
    end, n, bad = time.time() + minutes * 60, 0, 0
    with gzip.open(path, "at") as f, concurrent.futures.ThreadPoolExecutor(2) as pool:
        while time.time() < end:
            t0 = time.time()
            for rec in pool.map(ask, FEEDS):
                f.write(json.dumps(rec, separators=(",", ":")) + "\n"); n += 1; bad += "error" in rec
            f.flush()
            time.sleep(max(0, EVERY - (time.time() - t0)))
    print(f"{n} answers saved to {path}, {bad} failed")


if __name__ == "__main__":
    main(sys.argv[1], float(sys.argv[2]))
