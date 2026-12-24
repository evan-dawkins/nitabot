// Phase 1 test page: one simulated Brown Line train on three backgrounds. Nothing on the live site loads this.
import * as THREE from "three";
import {makeTrain,CAR} from "./train.js";
const $=id=>document.getElementById(id),light=matchMedia("(prefers-color-scheme: light)").matches,calm=matchMedia("(prefers-reduced-motion: reduce)");
const C=light?{bg:"#EEF2F5",city:"#F7F9FB",town:"#DCE3E9",edge:"#C3CED8",grid:"rgba(40,62,84,.07)",lake:"#BCDCF1",shore:"#6F96B3",ink:"#16222E",stn:"#FFFFFF"}
  :{bg:"#18262F",city:"#1E3242",town:"#162634",edge:"#2B4356",grid:"rgba(150,180,205,.07)",lake:"#0E2A43",shore:"#4B7896",ink:"#E6EDF3",stn:"#18262F"};
const getJSON=u=>fetch(u).then(r=>{if(!r.ok)throw new Error(r.status+" "+u);return r.json()});
const fail=e=>{$("stat").textContent="This test page couldn't start: "+(e&&e.message||e)};

const NET=await getJSON("../data/network.json").catch(e=>{fail(e);throw e}),P=NET.proj,line=NET.lines.brn,route=line.routes[0];
const ll=([x,y])=>[x/(111.32*P.cos*P.k)+P.lon0,P.lat0-y/(110.54*P.k)];               // map units -> lon, lat (exact inverse of geo())
const KM=P.k,M=1000/KM;                                                               // map units per km, metres per map unit

/* ---- the run: Kimball to the Loop, round it, and back. The route's own list ends where it leaves the Loop. */
const cum=p=>{const c=[0];for(let i=1;i<p.length;i++)c.push(c[i-1]+Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]));return c};
const ac0=cum(route.anc),last=route.st.length-1,leave=route.st.indexOf(route.st[last]),back=route.anc.filter((_,i)=>ac0[i]<route.ds[leave]).reverse();
const path=[...route.anc,...back],ac=cum(path),total=ac[ac.length-1];
const stops=[...route.ds,...route.ds.slice(0,leave).reverse().map(d=>ac0[ac0.length-1]+route.ds[leave]-d)];
function at(d){d=Math.max(0,Math.min(total,d));let a=0,b=ac.length-1;while(b-a>1){const m=a+b>>1;ac[m]<=d?a=m:b=m}
  const k=(d-ac[a])/(ac[b]-ac[a]||1);return[path[a][0]+(path[b][0]-path[a][0])*k,path[a][1]+(path[b][1]-path[a][1])*k]}
// simulated movement: about 11 m/s between stations, easing in and out, 8 seconds at each
const DWELL=8,legs=[];let cycle=0;
for(let i=1;i<stops.length;i++){const a=stops[i-1],b=stops[i];if(b-a<.01)continue;const dur=(b-a)*M/11+4;legs.push({a,b,t:cycle,dur});cycle+=dur+DWELL}
const T0=legs[leave-2].t;
function trainD(sec){const t=(sec+T0)%cycle,l=legs.findLast(q=>q.t<=t),k=Math.min(1,(t-l.t)/l.dur);return l.a+(l.b-l.a)*k*k*(3-2*k)}

/* ---- the map ---- */
const fc=f=>({type:"geojson",data:{type:"FeatureCollection",features:f}}),feat=(type,coordinates,properties={})=>({type:"Feature",properties,geometry:{type,coordinates}});
const ring=r=>{const q=r.map(ll);q.push(q[0]);return[q]},B=NET.box;
const edge=(v,e)=>Math.abs(v-e)<.06,lake=NET.base.lake.map(r=>r.map(([x,y])=>[edge(x,B.x1)?x+5000:x,edge(y,B.y0)?y-4000:edge(y,B.y1)?y+4000:y]));   // runs on past the data's edge, as on the site
const city=NET.base.towns.find(t=>t.name==="Chicago");
function gridLines(){const out=[],m=NET.base.grid.mile/2;                              // half-mile street grid, cut to the city's outline
  for(const ax of[0,1]){const o=NET.base.grid.origin[ax],lo=ax?B.y0:B.x0,hi=ax?B.y1:B.x1;
    for(let v=o-Math.floor((o-lo)/m)*m;v<=hi;v+=m){const cuts=[];
      for(const r of city.rings)r.forEach((p,i)=>{const q=r[(i+1)%r.length];if((p[ax]>v)!==(q[ax]>v))cuts.push(p[1-ax]+(q[1-ax]-p[1-ax])*(v-p[ax])/(q[ax]-p[ax]))});
      cuts.sort((a,b)=>a-b);for(let i=0;i+1<cuts.length;i+=2)out.push(feat("LineString",[cuts[i],cuts[i+1]].map(w=>ll(ax?[w,v]:[v,w]))))}}
  return out}
const USGS="https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}";
const seen=new Set(),stations=route.st.flatMap((id,i)=>{if(seen.has(id))return[];seen.add(id);return[feat("Point",ll(at(route.ds[i])),{name:NET.stations[id].name.replace(/ \(.*\)$/,"")})]});
const drawn=["towns","city","grid","lake","shore"],show={drawn,satellite:["sat","lake","shore"],street:[]};
const width=["interpolate",["linear"],["zoom"],9.5,2.6,13,6.5,17,9],wide=n=>["interpolate",["linear"],["zoom"],9.5,2.6+n,13,6.5+n,17,9+n];
const sources={
  towns:fc(NET.base.towns.filter(t=>t!==city).map(t=>feat("MultiPolygon",t.rings.map(ring)))),city:fc([feat("MultiPolygon",city.rings.map(ring))]),grid:fc(gridLines()),
  lake:fc([feat("MultiPolygon",lake.map(ring))]),track:{...fc([feat("LineString",route.anc.map(ll))]),tolerance:.1},stations:fc(stations),
  sat:{type:"raster",tiles:[USGS],tileSize:256,minzoom:8,maxzoom:16,attribution:"Imagery: USDA, USGS The National Map"}};
let layers=[{id:"bg",type:"background",paint:{"background-color":C.bg}},
  {id:"sat",type:"raster",source:"sat",paint:{"raster-brightness-max":light?.97:.75,"raster-saturation":-.12,"raster-fade-duration":150}},
  {id:"towns",type:"fill",source:"towns",paint:{"fill-color":C.town,"fill-outline-color":C.edge}},
  {id:"city",type:"fill",source:"city",paint:{"fill-color":C.city}},
  {id:"grid",type:"line",source:"grid",paint:{"line-color":C.grid,"line-width":1}},
  {id:"lake",type:"fill",source:"lake",paint:{"fill-color":C.lake}},
  {id:"shore",type:"line",source:"lake",paint:{"line-color":C.shore,"line-width":1.8}}];
const top=[{id:"case",type:"line",source:"track",layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":C.city,"line-width":wide(2)}},
  {id:"track",type:"line",source:"track",layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":line.color,"line-width":width}},
  {id:"stn",type:"circle",source:"stations",paint:{"circle-radius":["interpolate",["linear"],["zoom"],9.5,2,13,4.5],"circle-color":C.stn,"circle-stroke-color":line.color,"circle-stroke-width":2,"circle-pitch-alignment":"map"}},
  {id:"names",type:"symbol",source:"stations",minzoom:10.5,layout:{"text-field":["get","name"],"text-font":["Noto Sans Bold"],"text-size":13,"text-variable-anchor":["left","right"],"text-radial-offset":1},
    paint:{"text-color":C.ink,"text-halo-color":C.bg,"text-halo-width":2}}];
// the street map: OpenFreeMap's quiet style, without its 3D buildings. If it can't load, the other two still work
// (one style for both themes: in the dark it takes NITABot's own land, lake and ink colours; by day just the lake)
const DAY={water:C.lake,waterway:C.lake},NIGHT={background:C.bg,water:C.lake,waterway:C.lake,transportation:"#3A5062",building:"#223747",park:"#1D3A37",landcover:"#1B3336",landuse:"#1B2C38",boundary:"#4B6578",aeroway:"#2A4052"};
function recolor(l){const c=(light?DAY:NIGHT)[l.type==="background"?"background":l["source-layer"]],p={...l.paint};
  if(l.type==="symbol"){if(light||/shield/.test(l.id))return;p["text-color"]="#B9C6D2";p["text-halo-color"]=C.bg}
  else if(c)for(const k of["background-color","fill-color","fill-outline-color","line-color"])if(k in p||k===l.type+"-color")p[k]=/casing/.test(l.id)?C.bg:c;
  l.paint=p}
let streetErr="";const FREE="https://tiles.openfreemap.org/";
const st=await getJSON(FREE+"styles/positron").catch(e=>{streetErr=e.message;return null});
if(st){Object.assign(sources,st.sources);
  for(const l of st.layers){if(l.type==="fill-extrusion"||l.id==="highway-name-path")continue;l.id="st-"+l.id;
    recolor(l);show.street.push(l.id);
    if(/highway.name/.test(l.id)){l.paint={...l.paint,"text-color":light?"#4A5866":"#B9C6D2","text-halo-color":light?"#FFFFFF":C.bg,"text-halo-width":1.4};
      l.layout={...l.layout,"text-pitch-alignment":"viewport","text-size":["interpolate",["linear"],["zoom"],13,11.5,17,15]}}
    layers.push(l)}}
else document.querySelector('[data-bg="street"]').disabled=true;
const visible=(id,bg)=>show[bg].includes(id)?"visible":"none",bgIds=new Set(Object.values(show).flat());
for(const l of layers)if(bgIds.has(l.id))l.layout={...l.layout,visibility:visible(l.id,"drawn")};

const mid=ll([(NET.home.x0+NET.home.x1)/2,(NET.home.y0+NET.home.y1)/2]);
let map;
try{map=new maplibregl.Map({container:"map",style:{version:8,glyphs:FREE+"fonts/{fontstack}/{range}.pbf",...(st&&st.sprite?{sprite:st.sprite}:{}),sources,layers:[...layers,...top]},
  center:mid,zoom:10,maxPitch:70,maxZoom:18,attributionControl:{compact:false},canvasContextAttributes:{antialias:true}})}catch(e){fail(e);throw e}
const HOME={bounds:[ll([path.reduce((m,p)=>Math.min(m,p[0]),1e9),path.reduce((m,p)=>Math.max(m,p[1]),-1e9)]),ll([path.reduce((m,p)=>Math.max(m,p[0]),-1e9),path.reduce((m,p)=>Math.min(m,p[1]),1e9)])],opt:{padding:90,bearing:0,pitch:0}};
map.fitBounds(HOME.bounds,{...HOME.opt,duration:0});
let bg="drawn";
function setBg(b){bg=b;for(const id of bgIds)map.setLayoutProperty(id,"visibility",visible(id,b));
  for(const q of document.querySelectorAll("[data-bg]"))q.setAttribute("aria-pressed",String(q.dataset.bg===b))}

/* ---- the train: a 3D layer drawn by the map's own camera, so it can't slide off the track ---- */
const now0=performance.now(),train={d:trainD(0),xy:at(trainD(0)),hist:[[performance.now(),trainD(0)]]},CARPX=Math.min(54,innerWidth*.1);                     // each car is drawn about this long on screen, larger than life until you're very close
const mpp=()=>78271.517*Math.cos(map.getCenter().lat*Math.PI/180)/2**map.getZoom();
const smooth=(a,b,v)=>{const k=Math.max(0,Math.min(1,(v-a)/(b-a)));return k*k*(3-2*k)};
const near=()=>smooth(12.7,13.4,map.getZoom());                                         // 0: badge and tail, 1: 3D train
const scene=new THREE.Scene(),cam=new THREE.Camera(),cars=makeTrain(line.color);let renderer;
const sun=new THREE.DirectionalLight(0xffffff,2.2);sun.position.set(-.5,-.7,1);scene.add(cars,sun,new THREE.AmbientLight(0xffffff,1.5));
const TAILN=48,tailG=new THREE.BufferGeometry();tailG.setAttribute("position",new THREE.BufferAttribute(new Float32Array(TAILN*6),3));
{const c=new THREE.Color(line.color),a=new Float32Array(TAILN*8),ix=[];for(let i=0;i<TAILN;i++){for(const j of[0,1])a.set([c.r,c.g,c.b,.25+.75*i/(TAILN-1)],(i*2+j)*4);if(i)ix.push(i*2-2,i*2-1,i*2,i*2-1,i*2+1,i*2)}
 tailG.setAttribute("color",new THREE.BufferAttribute(a,4));tailG.setIndex(ix)}
const tail=new THREE.Mesh(tailG,new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,depthTest:false,depthWrite:false,side:THREE.DoubleSide}));tail.frustumCulled=false;scene.add(tail);
const off=(p,o)=>[(p[0]-o[0])*M,(o[1]-p[1])*M];                                          // map units -> metres east and north of the train
function placeTrain(){
  const o=train.xy,m=mpp(),n=near(),s=Math.max(1,CARPX*m/CAR.len);
  cars.visible=n>.01;
  if(cars.visible)cars.children.forEach((c,i)=>{const f=train.d-i*(CAR.len+CAR.gap)*s/M,r=f-CAR.len*s/M;   // both ends sit on the track, so the train bends round curves
    c.visible=r>=0;if(!c.visible)return;const a=off(at(f),o),b=off(at(r),o);
    c.position.set((a[0]+b[0])/2,(a[1]+b[1])/2,0);c.rotation.z=Math.atan2(a[1]-b[1],a[0]-b[0]);c.scale.setScalar(s*Math.max(.01,n))});
  // the tail covers only track the marker has already covered, never more than 90 px of it
  const d0=Math.max(train.hist[0][1],train.d-90*m/M),len=(train.d-d0)*M;tail.visible=n<.99&&len>3*m;
  if(tail.visible){const w=(5+n*2)*m*(1-n),pos=tailG.attributes.position;
    for(let i=0;i<TAILN;i++){const d=d0+(train.d-d0)*i/(TAILN-1),p=off(at(d),o),a=off(at(d-.15),o),b=off(at(d+.15),o),l=Math.hypot(b[0]-a[0],b[1]-a[1])||1,x=-(b[1]-a[1])/l*w,y=(b[0]-a[0])/l*w;
      pos.setXYZ(i*2,p[0]+x,p[1]+y,.2);pos.setXYZ(i*2+1,p[0]-x,p[1]-y,.2)}pos.needsUpdate=true}}
const badge=$("badge");let badgeTf="";
function placeBadge(){const p=map.project(ll(train.xy)),t=`translate(${p.x.toFixed(1)}px,${(p.y-near()*34).toFixed(1)}px)`;if(t!==badgeTf)badge.style.transform=badgeTf=t}
const layer3d={id:"train",type:"custom",renderingMode:"3d",
  onAdd(m,gl){renderer=new THREE.WebGLRenderer({canvas:m.getCanvas(),context:gl,antialias:true});renderer.autoClear=false},
  render(gl,args){placeTrain();const o=maplibregl.MercatorCoordinate.fromLngLat(ll(train.xy)),s=o.meterInMercatorCoordinateUnits();
    cam.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix).multiply(new THREE.Matrix4().makeTranslation(o.x,o.y,0).scale(new THREE.Vector3(s,-s,s)));
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();renderer.resetState();renderer.render(scene,cam);placeBadge()}};

/* ---- the ride: low, behind and to one side ---- */
const RIDE={SIDE:38,PITCH:60,IN:3500,EASE:9000,FAR:6000},ease=k=>k<.5?4*k*k*k:1-Math.pow(-2*k+2,3)/2,turn=(a,b)=>((b-a)%360+540)%360-180;
let ride=null;const nearM=()=>bg==="satellite"?2400:1500;                                // the free photos go soft any closer
const zoomFor=m=>Math.log2(78271.517*Math.cos(41.9*Math.PI/180)*Math.max(innerWidth,innerHeight)/m);
const heading=()=>{const L=mpp()*150/M,a=at(train.d-L*.5),b=at(train.d+L);return Math.atan2(b[0]-a[0],a[1]-b[1])*180/Math.PI};
const HANDLERS=["dragPan","dragRotate","scrollZoom","touchZoomRotate","doubleClickZoom","keyboard"];
function startRide(){if(ride)return;map.stop();const c=map.getCenter();ride={t0:performance.now(),from:{x:c.lng,y:c.lat,z:map.getZoom(),b:map.getBearing(),p:map.getPitch()},b:null,v:0,zf:1,near:nearM()};
  for(const h of HANDLERS)map[h].disable();$("ride").textContent="Stop"}
function stopRide(){if(!ride)return;ride=null;for(const h of HANDLERS)map[h].enable();$("ride").textContent="Ride";map.fitBounds(HOME.bounds,{...HOME.opt,duration:calm.matches?0:2500})}
function rideFrame(now,dt){
  const e=now-ride.t0,F=ride.from,flat=calm.matches,k=flat?1:ease(Math.min(1,e/RIDE.IN)),want=heading()-RIDE.SIDE;
  if(ride.b==null)ride.b=want;
  const w0=1.3;ride.v+=(w0*w0*turn(ride.b,want)-2*w0*ride.v)*dt;ride.v=Math.max(-25,Math.min(25,ride.v));ride.b+=ride.v*dt;   // the site's soft spring: at most 25 degrees a second
  ride.near+=(nearM()-ride.near)*(1-Math.exp(-dt));
  const g=ease(Math.max(0,Math.min(1,(e-RIDE.IN*.6)/RIDE.EASE))),m=Math.exp(Math.log(RIDE.FAR)+(Math.log(ride.near)-Math.log(RIDE.FAR))*(flat?1:g))*ride.zf;
  const b=flat?0:ride.b,z=F.z+(zoomFor(m)-F.z)*k,ah=flat?0:.05*m/M,r=b*Math.PI/180,c=ll([train.xy[0]+Math.sin(r)*ah,train.xy[1]-Math.cos(r)*ah]);
  map.jumpTo({center:[F.x+(c[0]-F.x)*k,F.y+(c[1]-F.y)*k],zoom:z,bearing:F.b+turn(F.b,b)*k,pitch:flat?0:F.p+(RIDE.PITCH-F.p)*k})}

let skip=0;                                                                             // seconds jumped ahead (check.py only)
let prev=now0,frames=0,statT=now0;
function frame(now){if(__p.hold){prev=now;requestAnimationFrame(frame);return}const dt=Math.min(.1,(now-prev)/1000);prev=now;
  const d=trainD((now-now0)/1000+skip);if(Math.abs(d-train.d)>5)train.hist=[];                          // back at Kimball (or jumped): a new trip, so a new tail
  train.d=d;train.xy=at(d);const h=train.hist;if(!h.length||now-h[h.length-1][0]>250)h.push([now,d]);while(h.length>1&&now-h[0][0]>90000)h.shift();
  if(ride)rideFrame(now,dt);map.triggerRepaint();
  frames++;if(now-statT>1000){$("stat").textContent=Math.round(frames*1000/(now-statT))+" frames a second"+(streetErr?". The street map couldn't load.":"");frames=0;statT=now}
  requestAnimationFrame(frame)}
map.once("load",()=>{map.addLayer(layer3d);requestAnimationFrame(frame)});
$("bar").addEventListener("click",e=>{const b=e.target.closest("[data-bg]");if(b)setBg(b.dataset.bg)});
$("ride").onclick=()=>ride?stopRide():startRide();badge.onclick=startRide;
map.getCanvas().addEventListener("wheel",e=>{if(ride){e.preventDefault();ride.zf=Math.max(.3,Math.min(3,ride.zf*Math.exp(Math.max(-60,Math.min(60,e.deltaY))*.0022)))}},{passive:false});
globalThis.__p={hold:false,map,train,setBg,startRide,stopRide,ll,at,route,cam,mpp,get ride(){return ride},toStop:name=>{const i=route.st.findIndex(id=>NET.stations[id].name.startsWith(name)),l=legs.find(q=>Math.abs(q.a-route.ds[i])<.01);skip=((l.t-T0)%cycle+cycle)%cycle-(performance.now()-now0)/1000}};
