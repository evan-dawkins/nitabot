"""Builds places.json: the outlines of Chicago's neighborhoods and the towns around it, so Explore's voice can say where it's
flying ("Let's fly over to Logan Square,"). Only places with a stop, a station or a track in them are kept.

  neighborhoods  City of Chicago, "Boundaries - Neighborhoods" (data.cityofchicago.org)
  towns          US Census Bureau, cartographic boundary files, places: cities, towns and villages in Illinois and Wisconsin

Each row is [name, [ring, ...]]: a ring is flat, whole ten-thousandths of a degree, [lon, lat] first and then steps from
point to point. Neighborhoods come first: a point is in the first place that holds it.

Run:  pip install shapely pyshp;  python3 tools/build_places.py      then tools/build_bus_voice.py for the names (only=core,pl_)
"""
import io, json, os, sys, urllib.request, zipfile
import shapefile
from shapely import STRtree
from shapely.geometry import LineString, Point, shape
from shapely.ops import unary_union

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CITY = "https://data.cityofchicago.org/resource/y6yq-dbs2.geojson?$limit=500"
CENSUS = "https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_%s_place_500k.zip"
TOWN = {"25", "43", "47"}                      # the Census Bureau's codes for city, town and village
SAY = {"Loop": "the Loop", "Gold Coast": "the Gold Coast", "West Loop": "the West Loop", "United Center": "the United Center", "East Side": "the East Side",
       "Museum Campus": "the Museum Campus", "Magnificent Mile": "the Magnificent Mile", "Near South Side": "the Near South Side",
       "Lower West Side": "Pilsen", "New City": "Back of the Yards", "Douglas": "Bronzeville", "Grand Boulevard": "Bronzeville",      # what people call them
       "Little Italy, UIC": "Little Italy", "Sauganash,Forest Glen": "Sauganash", "Mckinley Park": "McKinley Park", "Millenium Park": "Millennium Park",
       "Lake View": "Lakeview", "Rush & Division": "Rush and Division", "Sheffield & DePaul": "Sheffield and DePaul"}
FINE = .0006                                   # degrees, about 60 m: finer than anyone can tell from a flight


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=120).read()


def reached():
    """Every stop, station and stretch of track, as [lon, lat] shapes."""
    net, out = json.load(open(os.path.join(ROOT, "data", "network.json"))), []
    for f in ("busstops.json", "pacestops.json"):
        if os.path.exists(os.path.join(ROOT, f)):
            out += [Point(s[4], s[3]) for s in json.load(open(os.path.join(ROOT, f)))]
    return out + [Point(s["lon"], s["lat"]) for s in net["stations"].values() if s.get("lon")]


def rings(g):
    out = []
    for poly in getattr(g, "geoms", [g]):
        for r in (poly.exterior, *poly.interiors):
            p = [(round(x * 1e4), round(y * 1e4)) for x, y in r.coords[:-1]]
            flat = [*p[0]] + [v for a, b in zip(p, p[1:]) if a != b for v in (b[0] - a[0], b[1] - a[1])]
            if len(flat) >= 6:
                out.append(flat)
    return out


def main():
    hoods = {}
    for f in json.loads(get(CITY))["features"]:
        n = f["properties"]["pri_neigh"]; hoods.setdefault(SAY.get(n, n), []).append(shape(f["geometry"]).buffer(0))
    towns = {}
    for state in ("17", "55"):
        z = zipfile.ZipFile(io.BytesIO(get(CENSUS % state))); n = next(x for x in z.namelist() if x.endswith(".shp"))[:-4]
        for r in shapefile.Reader(shp=io.BytesIO(z.read(n + ".shp")), dbf=io.BytesIO(z.read(n + ".dbf")), shx=io.BytesIO(z.read(n + ".shx"))).iterShapeRecords():
            if r.record["LSAD"] in TOWN and r.record["NAME"] != "Chicago":
                towns.setdefault(r.record["NAME"], []).append(shape(r.shape.__geo_interface__).buffer(0))
    tree, out = STRtree(reached()), []
    for group in (hoods, towns):
        for name, parts in sorted(group.items()):
            parts = [p for p in parts if len(tree.query(p, predicate="contains"))]          # two towns can share a name
            if parts:
                out.append([name, rings(unary_union(parts).simplify(FINE))])
    json.dump(out, open(os.path.join(ROOT, "places.json"), "w"), separators=(",", ":"), ensure_ascii=False)
    print(len(out), "places,", os.path.getsize(os.path.join(ROOT, "places.json")) // 1024, "KB")


if __name__ == "__main__":
    main()
