
/* =====================================================================
   NETWORK DATA
   Written by tools/build_layout.py from CTA's own timetable data (GTFS: stations, stop patterns and the real
   track shapes) and the US Census map of Lake Michigan and the towns. True geography: 30 map units per km,
   nothing enlarged, so the Loop is its real size and you zoom in to read it.
   Each route runs from its outer terminal in toward the Loop (loop lines: and once around it).
     anc   the line's centre line, along real track
     ds    each stop's distance along anc
     slot  where the line sits in a shared-track bundle on each piece of anc (0 = centre, ±0.5, ±1, ...)
   ===================================================================== */
/*NET:BEGIN*/const NET=null;/*NET:END*/
/* The map's own projection. geo() was plain (evenly spaced latitudes); the new map's tiles are Web Mercator, so there the
   whole network is moved onto Web Mercator as it loads: same width, north-south stretched by under 1%. */
const PJ=NET.proj,MS=111.32*180/Math.PI*PJ.cos*PJ.k,mercLat=lat=>Math.asinh(Math.tan(lat*Math.PI/180));
const latY=lat=>GLMAP?MS*(mercLat(PJ.lat0)-mercLat(lat)):(PJ.lat0-lat)*110.54*PJ.k;
const yLat=y=>GLMAP?Math.atan(Math.sinh(mercLat(PJ.lat0)-y/MS))*180/Math.PI:PJ.lat0-y/(110.54*PJ.k);
const plainY=y=>latY(PJ.lat0-y/(110.54*PJ.k));                             // a y from network.json -> this page's y
if(GLMAP){
  const pts=a=>{for(const p of a)p[1]=plainY(p[1])},box=b=>{b.y0=plainY(b.y0);b.y1=plainY(b.y1)};
  const track=(p,ds)=>{const len=()=>{let c=0;return p.map((q,i)=>c+=i?Math.hypot(q[0]-p[i-1][0],q[1]-p[i-1][1]):0)},a=len();pts(p);const b=len();
    return ds.map(d=>{let i=1;while(i<a.length-1&&a[i]<d)i++;return b[i-1]+(b[i]-b[i-1])*(d-a[i-1])/((a[i]-a[i-1])||1)})};   // each stop keeps its spot on the track
  for(const k in NET.lines)for(const r of NET.lines[k].routes)r.ds=track(r.anc,r.ds);
  if(NET.ats){NET.ats.ds=NET.ats.tracks.map((p,i)=>track(p,NET.ats.ds[i]));pts(NET.ats.stations.map(s=>s.xy))}
  const B=NET.base;B.lake.forEach(pts);for(const t of B.towns){t.rings.forEach(pts);if(t.label)pts([t.label])}
  (B.states||[]).forEach(s=>pts(s.pts));pts((B.state_names||[]).map(s=>s.xy));
  box(NET.world);if(NET.home)box(NET.home);box(NET.box)}
const WORLD={x0:NET.world.x0,y0:NET.world.y0,x1:NET.world.x1,y1:NET.world.y1};            // how far the camera can go: every CTA and Metra station, plus a margin
const HOME=NET.home||WORLD;                                                // the view the map opens on: Chicago and the L
const BOX=NET.box;                                                         // what the base map (lake, towns) covers: wider, so its edges stay off-screen
const CTA_ORDER=["red","blue","brn","g","org","pink","p","y"];             // CTA's own order
const METRA_ORDER=NET.metra_order||[];                                      // MetraBot's order: UP-N, UP-NW, UP-W, MD-N, ...
const ORDER=[...CTA_ORDER,...METRA_ORDER];
const LINES={};for(const k of ORDER){const L=NET.lines[k];LINES[k]={key:k,code:L.code,name:L.name,color:L.color,api:L.api,sys:L.sys||"cta",routes:L.routes}}
const STOPS=NET.stations;                                                  // CTA station id -> {name, lat, lon, ada}
const API_KEY={};for(const k of CTA_ORDER)API_KEY[LINES[k].api]=k;       // "Red" -> "red"
const METRA_KEY={};for(const k of METRA_ORDER)METRA_KEY[LINES[k].api]=k;   // "UP-N" -> "upn"
const isMetra=k=>LINES[k]&&LINES[k].sys==="metra";
const XFER=new Map();for(const[m,c]of NET.transfers||[]){(XFER.get(m)||XFER.set(m,[]).get(m)).push(c);(XFER.get(c)||XFER.set(c,[]).get(c)).push(m)}   // station id -> the other system's stations (data/transfers.json: each one checked on CTA's station pages)
// CTA tells same-named stations apart with "(Red)", "(Brown/Purple)", ...; on the map the line colours do that
const shortName=n=>String(n||"").replace(/\s*\([^)]*\)\s*$/,"").replace("Harold Washington Library-State/Van Buren","Harold Washington Library");
