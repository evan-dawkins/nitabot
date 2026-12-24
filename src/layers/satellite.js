})()}
/* =====================================================================
   SATELLITE MAP (optional, button by the title, S)
   Aerial photos from the USGS National Map (USDA NAIP orthoimagery, public domain), loaded straight from
   USGS as the map's background. Each 256 px Web Mercator tile is placed by its own latitude/longitude, so it
   lines up with the real track; only tiles for what's on screen load, at a detail level matched to the zoom (and to the ride's tilt).
   The drawn city and street grid step aside while it's on; Lake Michigan stays drawn (USGS has no photos far
   out on the lake). Remembered in this browser.
   ===================================================================== */
const SAT_URL=(z,x,y)=>`https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/${z}/${y}/${x}`;
const SAT_KEY="nitabot.satellite",SAT_ZMAX=16,SAT_ZMIN=9,SAT_MAXTILES=240,SAT_KEEP=400;   // USGS has no photos past zoom 16 (checked Dec 2026)
let satOn=(()=>{try{return localStorage.getItem(SAT_KEY)==="1"}catch(_){return false}})();
const satG=el("g",{class:"sat","aria-hidden":"true"});world.insertBefore(satG,world.firstChild);   // under everything: the drawn lake, the sonar and the lines all sit on top
const satLayers=new Map(),satTiles=new Map();let satKey="",satT=0,satZ=0,satW=0,satLoad=0;
const tileLon=(x,z)=>x/2**z*360-180,tileLat=(y,z)=>Math.atan(Math.sinh(Math.PI*(1-2*y/2**z)))*180/Math.PI;
const lonTile=(lon,z)=>Math.floor((lon+180)/360*2**z),latTile=(lat,z)=>{const r=lat*Math.PI/180;return Math.floor((1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*2**z)};
function satLayer(z){let g=satLayers.get(z);if(!g){g=el("g",{});satLayers.set(z,g);
    const after=[...satLayers.keys()].filter(k=>k>z).sort((a,b)=>a-b)[0];satG.insertBefore(g,after!=null?satLayers.get(after):null)}return g}
// where the photos are needed: what's on screen, or, while a ride swings in or pulls back, where it's headed
// (so it loads those once, not every level on the way)
function satView(){const c=chase&&chase.phase;
  if(c==="out"||c==="exit")return{v:chase.home,a:0,mag:1,moving:true};
  const mag=(c==="in"||c==="ride")&&chase.goTilt?1.55:1;                     // the tilt enlarges the map this much (setTilt)
  return c==="in"?{v:rideVB(chase.t),a:chase.a,mag,moving:true}:{v:vb,a:ROT.a,mag,moving:!!camAnim}}
// the tiles at zoom z that touch the view, with a little to spare; the view is turned during a ride, so each is checked against the turned view
function satPick(z,v,a){
  const c=Math.cos(a),s=Math.sin(a),px=ROT.cx,py=ROT.cy,m=.1,X0=v.x-v.w*m,X1=v.x+v.w*(1+m),Y0=v.y-v.h*m,Y1=v.y+v.h*(1+m),
    back=(x,y)=>[px+(x-px)*c+(y-py)*s,py-(x-px)*s+(y-py)*c],q=[back(X0,Y0),back(X1,Y0),back(X0,Y1),back(X1,Y1)],
    xs=q.map(p=>p[0]),ys=q.map(p=>p[1]),[la1,lo0]=ungeo(Math.min(...xs),Math.min(...ys)),[la0,lo1]=ungeo(Math.max(...xs),Math.max(...ys)),out=[];
  for(let tx=lonTile(lo0,z);tx<=lonTile(lo1,z);tx++)for(let ty=latTile(la1,z);ty<=latTile(la0,z);ty++){
    const[ax,ay]=geo(tileLat(ty,z),tileLon(tx,z)),[bx,by]=geo(tileLat(ty+1,z),tileLon(tx+1,z)),w=bx-ax,h=by-ay,dx=(ax+bx)/2-px,dy=(ay+by)/2-py,
      cx=px+dx*c-dy*s,cy=py+dx*s+dy*c,rx=(w*Math.abs(c)+h*Math.abs(s))/2,ry=(w*Math.abs(s)+h*Math.abs(c))/2;
    if(cx+rx>X0&&cx-rx<X1&&cy+ry>Y0&&cy-ry<Y1)out.push({k:z+"/"+tx+"/"+ty,tx,ty,ax,ay,w,h})}
  return out}
function satUpdate(){
  const{v,a,mag}=satView(),pxPerKm=cw()/v.w*GP.k*mag*Math.min(2,window.devicePixelRatio||1);
  let z=Math.round(Math.log2(40075*Math.cos(41.88*Math.PI/180)*pxPerKm/256));z=Math.max(SAT_ZMIN,Math.min(SAT_ZMAX,z));   // the level whose 256 px tiles come closest to real size
  let pick;while((pick=satPick(z,v,a)).length>SAT_MAXTILES&&z>SAT_ZMIN)z--;
  satZ=z;satWant=new Set();const g=satLayer(z);
  for(const{k,tx,ty,ax,ay,w,h}of pick){satWant.add(k);let t=satTiles.get(k);
    if(t){satTiles.delete(k);satTiles.set(k,t);if(t.off){t.off=false;t.im.style.display=""}continue}   // most recently used goes last
    const im=el("image",{x:ax.toFixed(3),y:ay.toFixed(3),width:w.toFixed(3),height:h.toFixed(3),preserveAspectRatio:"none"},g);
    t={im,z,ok:false};satTiles.set(k,t);
    im.addEventListener("load",()=>{t.ok=true;satSettle()});
    im.addEventListener("error",()=>{t.ok=true;satSettle();setTimeout(()=>{if(satTiles.get(k)===t){im.remove();satTiles.delete(k);satKey=""}},15000)});   // a failed photo is asked for again
    im.setAttribute("href",SAT_URL(z,tx,ty))}
  satSettle()}
let satWant=new Set();
// once every tile in view has loaded, the other zooms (the backdrop until then) are hidden. They're kept, not thrown
// away, so going back to them is instant; past SAT_KEEP the ones unused longest go
function satSettle(){
  if(satView().moving)return;for(const k of satWant){const t=satTiles.get(k);if(t&&!t.ok)return}
  for(const[k,t]of satTiles){
    if(!satWant.has(k)&&satTiles.size>SAT_KEEP){t.im.remove();satTiles.delete(k)}
    else if(t.z!==satZ&&!t.off){t.off=true;t.im.style.display="none"}}}
function satFrame(){if(!satOn||glOn)return;const k=vb.x.toFixed(1)+","+vb.y.toFixed(1)+","+vb.w.toFixed(2)+","+ROT.a.toFixed(2)+(chase?chase.phase:"")+!!camAnim;
  if(k===satKey)return;const now=performance.now(),later=()=>{clearTimeout(satFrame.to);satFrame.to=setTimeout(()=>{satKey="";satFrame()},200)};
  satKey=k;if(now-satT<180){later();return}
  const zooming=Math.abs(vb.w/satW-1)>.03&&!(chase&&chase.phase!=="rest");satT=now;satW=vb.w;
  if(zooming&&now-satLoad<600){later();return}                               // mid-zoom: don't load every level on the way
  satLoad=now;satUpdate()}
const satBtn=$("satBtn"),satCred=$("satcred");
/* the new map has a third background, streets: S goes round drawn, streets, satellite (glmap.js draws them) */
const MAP_KEY="nitabot.map",MAPS=["drawn","street","satellite"],MAP_CRED={street:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>, <a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a>',satellite:satCred.innerHTML};
let mapBg=(()=>{let v=null;try{v=localStorage.getItem(MAP_KEY)}catch(_){}return MAPS.includes(v)?v:satOn?"satellite":"drawn"})();
let mapChanged=()=>{};
function setMap(b){mapBg=b;try{localStorage.setItem(MAP_KEY,b)}catch(_){}applySat()}
function applyMap(){satOn=mapBg==="satellite";document.body.classList.toggle("satmode",satOn);document.body.classList.toggle("streetmode",mapBg==="street");
  satBtn.setAttribute("aria-pressed",String(mapBg!=="drawn"));const next=MAPS[(MAPS.indexOf(mapBg)+1)%3];satBtn.title=`Switch to the ${next} map (S)`;satBtn.setAttribute("aria-label",satBtn.title);
  $("sndmenu").querySelector('[data-v="sat"] span+span').textContent="Map: "+mapBg;satCred.innerHTML=MAP_CRED[mapBg]||"";satCred.hidden=mapBg==="drawn";satKey="";if(satOn)satFrame();labelsDirty=true;mapChanged()}
function applySat(){if(GLMAP){applyMap();return}document.body.classList.toggle("satmode",satOn);satBtn.setAttribute("aria-pressed",String(satOn));
  satBtn.title=satOn?"Back to the drawn map (S)":"Satellite map (S)";satBtn.setAttribute("aria-label",satOn?"Switch to the drawn map":"Switch to the satellite map");
  satCred.hidden=!satOn;satKey="";if(satOn)satFrame();labelsDirty=true}
satBtn.addEventListener("click",()=>{if(GLMAP){setMap(MAPS[(MAPS.indexOf(mapBg)+1)%3]);return}satOn=!satOn;try{localStorage.setItem(SAT_KEY,satOn?"1":"0")}catch(_){}applySat()});
addEventListener("keydown",e=>{if(e.target.closest&&e.target.closest("input,textarea"))return;if((e.key==="s"||e.key==="S")&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!introOpen)satBtn.click()});
