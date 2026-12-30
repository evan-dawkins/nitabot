/* =====================================================================
   THE MAP: MapLibre GL draws the land, water, streets and photos, and three.js the tracks, trails and 3D
   trains, both on the graphics card in one canvas under #map. Nothing here moves the camera or takes a tap: it follows vb, ROT and
   PITCH (core/camera.js, core/chase.js), and the stations, names and trains in #map sit on top as before.
   Colours come from styles.css. While it loads, or if the graphics card gives up or a library doesn't
   load, #map draws the lines and land itself. A browser with no WebGL 2 gets classic.html (see head.html).
   ===================================================================== */
let glFrame=()=>{};
const MU=1/(360*111.32*GP.cos*GP.k),mapZoom=()=>Math.log2(cw()/vb.w/(512*MU));   // a map unit in MapLibre's 0-1 world, and its zoom level
const near3d=()=>{const k=Math.max(0,Math.min(1,(mapZoom()-13.4)/.7));return k*k*(3-2*k)};   // 0: signs with a tail, 1: 3D trains
function oldMap(why){glOn=false;PITCH=0;document.body.classList.remove("gl");console.warn("The new map isn't running, so this is the simple one:",why);
  mapChanged=()=>{};if(MAPS[0]==="street")MAPS[0]="drawn";if(mapBg==="street")mapBg="drawn";applySat();updateMarkers();labelsDirty=true}   // it has no streets
(async()=>{
  const wait=(o,ev)=>new Promise((ok,no)=>{o[ev]=ok;o.onerror=()=>no(new Error("couldn't load "+o.src))});
  const lib=document.createElement("script");lib.src="vendor/maplibre-gl.js";document.head.append(lib);
  const[THREE]=await Promise.all([import("./vendor/three.module.min.js"),wait(lib,"onload")]);

  /* ---- the base map: the same shapes as layers/basemap.js ---- */
  const ll=([x,y])=>[GP.lon0+x/(111.32*GP.cos*GP.k),yLat(y)],css=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const ring=r=>{const q=r.map(ll);q.push(q[0]);return[q]},feat=(type,coordinates)=>({type:"Feature",properties:{},geometry:{type,coordinates}});
  const src=f=>({type:"geojson",maxzoom:15,data:{type:"FeatureCollection",features:f}});
  const B=NET.base,city=B.towns.find(t=>t.name==="Chicago");
  function gridLines(){const out=[],m=B.grid.mile/2;                          // Chicago's half-mile street grid, cut to the city's outline
    for(const ax of[0,1]){const o=B.grid.origin[ax],pos=i=>ax?plainY(o+i*m):o+i*m;
      for(let i=-200;i<200;i++){const v=pos(i),cuts=[];
        for(const r of city.rings)r.forEach((p,j)=>{const q=r[(j+1)%r.length];if((p[ax]>v)!==(q[ax]>v))cuts.push(p[1-ax]+(q[1-ax]-p[1-ax])*(v-p[ax])/(q[ax]-p[ax]))});
        cuts.sort((a,b)=>a-b);for(let j=0;j+1<cuts.length;j+=2)out.push(feat("LineString",[cuts[j],cuts[j+1]].map(w=>ll(ax?[w,v]:[v,w]))))}}
    return out}
  const shore=[];for(const r of B.lake){let run=null;                          // the shoreline only, not the map's own edges
    for(let i=0;i<=r.length;i++){const a=r[i%r.length],b=r[(i+1)%r.length];if(onEdge(a)&&onEdge(b)||i===r.length){run=null;continue}
      if(!run)shore.push(run=[ll(a)]);run.push(ll(b))}}
  const layer=(id,type,paint,source=id,show)=>({id,type,source,paint,...(show===false?{layout:{visibility:"none"}}:{})});
  const map=new maplibregl.Map({container:(()=>{const d=document.createElement("div");d.id="gl";svg.before(d);return d})(),
    interactive:false,attributionControl:false,fadeDuration:0,maxPitch:70,minZoom:3,maxZoom:22,renderWorldCopies:false,pixelRatio:Math.min(2,devicePixelRatio||1),canvasContextAttributes:{antialias:true},
    style:{version:8,glyphs:"https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",sources:{
        towns:src(B.towns.filter(t=>t!==city).map(t=>feat("MultiPolygon",t.rings.map(ring)))),city:src([feat("MultiPolygon",city.rings.map(ring))]),grid:src(gridLines()),
        states:src((B.states||[]).map(s=>feat("LineString",s.pts.map(ll)))),lake:src([feat("MultiPolygon",LAKE_RINGS.map(ring))]),shore:src([feat("MultiLineString",shore)]),
        sat:{type:"raster",tiles:[SAT_URL("{z}","{x}","{y}")],tileSize:256,minzoom:SAT_ZMIN-1,maxzoom:SAT_ZMAX}},
      layers:[{id:"bg",type:"background",paint:{}},layer("sat","raster",{"raster-saturation":-.12,"raster-fade-duration":150},"sat",false),
        layer("towns","fill",{}),layer("townedge","line",{"line-width":1},"towns"),layer("city","fill",{}),layer("grid","line",{"line-width":1}),
        layer("states","line",{"line-width":1.3,"line-opacity":.8,"line-dasharray":[7,3,1.5,3]}),layer("lake","fill",{}),layer("shore","line",{"line-width":1.8})]}});
  map.on("error",e=>console.debug("map:",e.error&&e.error.message));             // a tile that didn't load: MapLibre asks again by itself

  /* ---- tracks: one ribbon per line. Where lines share track, each corner carries how far to step aside per unit of
     spacing (offsetLine's rule), so fanning the stripes out as you zoom is one number per frame, not a redraw ---- */
  const U=MU,OX=(GP.lon0+180)/360,OY=(1-mercLat(GP.lat0)/Math.PI)/2;      // where the map units' own 0,0 is in that world
  const uM={value:new THREE.Matrix4},uGap={value:1},rgb=c=>new THREE.Color().setStyle(c,THREE.LinearSRGBColorSpace);   // raw screen colours
  const flat=(o)=>new THREE.ShaderMaterial({transparent:true,depthTest:false,depthWrite:false,side:THREE.DoubleSide,...o});
  const ribbon=pathsIn=>{const P=[],N=[],V=[],ix=[];
    for(const{pts,slot}of pathsIn){const n=pts.length,step=pts.map(()=>[0,0]);if(slot)offsetLine(pts,slot,1,step);
      const dir=i=>{const a=pts[i],b=pts[i+1],l=Math.hypot(b[0]-a[0],b[1]-a[1]);return l>1e-9?[-(b[1]-a[1])/l,(b[0]-a[0])/l]:null};
      let last=[0,1];for(let i=0;i<n;i++){let a=null,b=null;for(let j=i-1;j>=0&&!a;j--)a=dir(j);for(let j=i;j<n-1&&!b;j++)b=dir(j);a=a||b||last;b=b||a;last=b;
        let mx=a[0]+b[0],my=a[1]+b[1];const d=(mx*mx+my*my)/2,k=d>.7?1/d*1:0;     // the corner's own direction, a little longer so the band keeps its width
        [mx,my]=k?[mx*k,my*k]:b;const q=P.length/2;
        for(const s of[1,-1]){P.push(pts[i][0],pts[i][1]);N.push(mx*s,my*s);V.push(slot?step[i][0]-pts[i][0]:0,slot?step[i][1]-pts[i][1]:0)}
        if(i)ix.push(q-2,q-1,q,q-1,q+1,q)}}
    const g=new THREE.BufferGeometry;for(const[k,a]of[["position",P],["n",N],["v",V]])g.setAttribute(k,new THREE.Float32BufferAttribute(a,2));g.setIndex(ix);return g};
  const band=()=>flat({uniforms:{m:uM,gap:uGap,w:{value:0},c:{value:new THREE.Color},o:{value:1}},
    vertexShader:"attribute vec2 n,v;uniform mat4 m;uniform float gap,w;void main(){gl_Position=m*vec4(position.xy+v*gap+n*w,0.,1.);}",
    fragmentShader:"uniform vec3 c;uniform float o;void main(){gl_FragColor=vec4(c,o);}"});
  const halo=()=>{const m=band();m.vertexShader=m.vertexShader.replace("uniform","varying float e;uniform").replace("void main(){","void main(){e=float(1-2*(gl_VertexID&1));");   // night mode's glow: brightest along the line, gone at its edge. The brighter of the two wins, so it never doubles up where a curve folds it over itself
    m.fragmentShader="varying float e;uniform vec3 c;uniform float o;void main(){float f=1.-abs(e);gl_FragColor=vec4(c*o*f*f,1.);}";
    m.blending=THREE.CustomBlending;m.blendEquation=THREE.MaxEquation;m.blendSrc=m.blendDst=THREE.OneFactor;return m};
  const scene=new THREE.Scene(),add=(geo,mat,order,Kind=THREE.Mesh)=>{geo.boundingSphere=new THREE.Sphere;const m=new Kind(geo,mat);m.frustumCulled=false;m.renderOrder=order;scene.add(m);return m};
  const tracks=ORDER.map((key,i)=>{const L=LINES[key],g=ribbon(L.routes.map(r=>({pts:r.anc,slot:r.slot}))),metra=L.sys==="metra",at=metra?100+i:10+i;
    return{key,metra,at,k:1,g:0,glow:add(g,halo(),1),edge:add(g,band(),0),line:add(g,band(),at),stripe:metra?add(g,band(),at+.5):null}});
  const airport=ATS?["edge","line"].map((q,i)=>add(ribbon(ATS.tracks.map(pts=>({pts}))),band(),200+i)):[];

  /* ---- trails: where each marker has really been drawn, never ahead of it (drawTrail picks the stretch) ---- */
  const TMAX=12000,trailG=new THREE.BufferGeometry,tp=new Float32Array(TMAX*2),tc=new Float32Array(TMAX*4),ti=new Uint32Array(TMAX*3);
  trailG.setAttribute("position",new THREE.BufferAttribute(tp,2).setUsage(THREE.DynamicDrawUsage));trailG.setAttribute("c",new THREE.BufferAttribute(tc,4).setUsage(THREE.DynamicDrawUsage));trailG.setIndex(new THREE.BufferAttribute(ti,1).setUsage(THREE.DynamicDrawUsage));
  add(trailG,flat({uniforms:{m:uM},vertexShader:"attribute vec4 c;varying vec4 q;uniform mat4 m;void main(){q=c;gl_Position=m*vec4(position.xy,0.,1.);}",fragmentShader:"varying vec4 q;void main(){gl_FragColor=q;}"}),300);
  function drawTrails(upp,fade,near){let n=0,f=0;
    for(const t of trains){if(t.hidden||t.trail.key!=="gl"||t.trail.d0==null)continue;
      const r=t.L.routes[t.ri],d1=t.pose.d,d0=newTrains?d1+Math.sign(t.trail.d0-d1)*Math.min(Math.abs(t.trail.d0-d1),90*upp):t.trail.d0,a=(focusKey&&t.L.key!==focusKey?.1:1)*(t.L.sys==="metra"?1:fade);if(a<.01)continue;
      let pts=trackPath(r,d0,d1);if(d1<d0)pts.reverse();if((n+pts.length)*2>TMAX)break;
      const c=cum(pts),tot=c[c.length-1]||1,w=newTrains?(twPx()/2+2.2)*(1-near)*upp:.75*upp,[R,G,B]=newTrains?rgb(t.L.color):[1,1,1],top=(newTrains?.85:.95)*a;if(w<=0)continue;
      pts.forEach((p,i)=>{const q=pts[Math.min(pts.length-1,i+1)],o=pts[Math.max(0,i-1)],l=Math.hypot(q[0]-o[0],q[1]-o[1])||1,x=-(q[1]-o[1])/l*w,y=(q[0]-o[0])/l*w;
        tp.set([p[0]+x,p[1]+y,p[0]-x,p[1]-y],n*2);tc.set([R,G,B,top*c[i]/tot,R,G,B,top*c[i]/tot],n*4);
        if(i){ti.set([n-2,n-1,n,n-1,n+1,n],f);f+=6}n+=2})}
    for(const k of["position","c"])trailG.attributes[k].needsUpdate=true;trailG.index.needsUpdate=true;trailG.setDrawRange(0,f)}

  /* ---- 3D trains: only ones whose position and direction are sure. The sign alone marks the rest, in its grey or dashes ---- */
  const model=trainModels(THREE),models=new Map(),CARPX=Math.min(54,innerWidth*.1),MM=GP.k/1000;             // each car is up to about this long on screen (a bit less from further out, where the Loop is crowded), larger than life until you're very close
  const sun=new THREE.DirectionalLight(0xffffff,2.2);sun.position.set(-.5,-.7,1);scene.add(sun,new THREE.AmbientLight(0xffffff,1.5));
  const warm=ORDER.map(k=>LINES[k]);let warming=null;                              // each line's train is built and drawn once, too small to see, before anyone zooms in: doing it as they appear made the first ride stutter
  function warmNext(){if(warming)scene.remove(warming);warming=null;if(!warm.length||chase&&chase.phase!=="rest")return;scene.add(warming=model(warm.shift()));warming.scale.setScalar(1e-6)}
  /* two-way track is one line on the map, so each train keeps to its own side of it and trains pass side by side: to the right,
     as they really run, or to the left on the Union Pacific lines */
  function carsAt(t,s){const r=t.L.routes[t.ri],{len,gap,cars}=CAR3[t.L.sys],end=r.ac[r.ac.length-1],side=t.ats?0:2*s*(/^UP/.test(t.L.api)?-1:1),out=[];
    let front=t.pose.d,ox=0,oy=0;
    if(t.ats){const half=(cars*(len+gap)-gap)*s/2,o=alongOff(r,front);ox=t.shown[0]-o[0];oy=t.shown[1]-o[1];front=Math.max(half*1.001,Math.min(end-half*1.001,front))+t.dirSign*half}   // the airport's two tracks are both real, and its trains stop at the very ends: centred on its spot, all of it on the track, and moved over while it changes tracks
    for(let i=0;i<cars;i++){const f=front-t.dirSign*i*(len+gap)*s,b=f-t.dirSign*len*s;if(b<0||b>end||f<0||f>end){out.push(null);continue}   // both ends sit on the track, so the train bends round curves
      const p=alongOff(r,f),q=alongOff(r,b),l=Math.hypot(p[0]-q[0],p[1]-q[1])||1,ux=(p[0]-q[0])/l,uy=(p[1]-q[1])/l;
      out.push({x:(p[0]+q[0])/2-uy*side+ox,y:(p[1]+q[1])/2+ux*side+oy,ux,uy,l:len*s/2,w:1.7*s})}
    return out}
  function touching(a,b){const dx=b.x-a.x,dy=b.y-a.y,c=Math.abs(a.ux*b.ux+a.uy*b.uy),n=Math.abs(a.ux*b.uy-a.uy*b.ux);   // two cars seen from above: apart if they're apart along either one's length or width
    return Math.abs(dx*a.ux+dy*a.uy)<a.l+b.l*c+b.w*n&&Math.abs(dy*a.ux-dx*a.uy)<a.w+b.l*n+b.w*c&&Math.abs(dx*b.ux+dy*b.uy)<b.l+a.l*c+a.w*n&&Math.abs(dy*b.ux-dx*b.uy)<b.w+a.l*n+a.w*c}
  const clash=(A,B,cross=true)=>A.some(a=>a&&B.some(b=>b&&(cross||Math.abs(a.ux*b.uy-a.uy*b.ux)<.5)&&touching(a,b)));   // cross: count ones going across each other too
  // (one line crossing another does it over a bridge or in the subway, so nobody gives way there.)
  // trains are drawn larger than life, so one close behind another, or on the line alongside, can still touch: those shrink, to about half at most, until there's a little room between them
  // A train gives way at once but takes its size back only after 15 quiet seconds, and both slowly, so it never pulses
  let fitAt=0,placedAt=0;
  function fitTrains(on,big){const reach=new Map(on.map(t=>[t,CAR3[t.L.sys].cars*(CAR3[t.L.sys].len+1)*big]));for(const t of on)t.fitTo=1;
    const size=t=>Math.max(MM,big*t.fitTo),near=[];on.forEach((a,i)=>{for(const b of on.slice(i+1))if(Math.hypot(a.shown[0]-b.shown[0],a.shown[1]-b.shown[1])<reach.get(a)+reach.get(b))near.push([a,b])});
    for(let again=true,n=0;again&&n<4;n++){again=false;                        // shrinking for one neighbour can bring a train up against another: look again
      for(const[a,b]of near)while(clash(carsAt(a,size(a)*1.05),carsAt(b,size(b)*1.05),a.L===b.L)){const t=a.fitTo>=b.fitTo?a:b;if(size(t)<=Math.max(MM,big*.45))break;t.fitTo-=.05;again=true}}
    const now=performance.now();for(const t of on){const less=t.fitHold==null||t.fitTo<=t.fitHold;if(less)t.fitUntil=now+15000;if(less||now>t.fitUntil)t.fitHold=t.fitTo}}
  const bigNow=upp=>Math.max(MM,CARPX*(.6+.4*Math.max(0,Math.min(1,(mapZoom()-13.6)/1.4)))*upp/14.6);   // metres -> map units, as drawn
  const busGL=busLayer(THREE,{add,flat,uM,ribbon,band,rgb,css,model});
  const crowd=peopleLayer(THREE,scene,402);
  function placeTrains(O,upp,near){warmNext();crowd.begin();
    const big=bigNow(upp);const now=performance.now();if(near>.01&&now-fitAt>=250){fitAt=now;fitTrains([...trains,...atsTrains].filter(t=>t.in3d&&t.pose),big)}
    const dt=now-placedAt;placedAt=now;
    for(const[t,m]of models)if(t.gone){scene.remove(m);models.delete(t)}
    for(const t of[...trains,...atsTrains]){const q=near>.01&&newTrains&&!t.hidden&&t.known&&!t.stale&&!t.held&&!(focusKey&&t.L.key!==focusKey)&&scr(t.shown);
      t.in3d=!!q&&q[0]>-300&&q[0]<cw()+300&&q[1]>-300&&q[1]<ch()+300;let m=models.get(t);
      if(!t.in3d){t.fit=t.fitHold=t.pax=null;if(m)m.visible=false;continue}
      if(!m){models.set(t,m=model(t.L));scene.add(m)}m.visible=true;
      const to=t.fitHold;t.fit=t.fit==null||to==null||reduceMotion()?to:t.fit+(to-t.fit)*(1-Math.exp(-dt/(to<t.fit?1000:4000)));const s=Math.max(MM,big*(t.fit??1)),cars=t.cars=carsAt(t,s);
      m.children.forEach((c,i)=>{const q=cars[i];c.visible=!!q;if(!q)return;c.position.set(q.x-O[0],O[1]-q.y,0);c.rotation.z=Math.atan2(-q.uy,q.ux);c.scale.setScalar(s*near)});
      if(!t.ats)crowd.add(t,t.L.sys,stopLeft(t,now),cars,s,near,O,now)}
    crowd.end();
    if(now-underAt>=100){underAt=now;hideUnder(near)}}
  /* station markers sit in #map, on top of this canvas: one a 3D train is standing over steps aside until it has passed */
  let underAt=0;const under=new Set;
  function hideUnder(near){const boxes=[];if(near>.5)for(const t of trains)if(t.in3d&&t.cars)for(const c of t.cars)if(c){
        const a=scr([c.x+c.ux*c.l,c.y+c.uy*c.l]),b=scr([c.x-c.ux*c.l,c.y-c.uy*c.l]),k=(a[2]+b[2])/2*cw()/vb.w,up=c.w*2.5*Math.sin(PITCH)*k/2;boxes.push([a[0],a[1]-up,b[0]-a[0],b[1]-a[1],c.w*k*Math.cos(PITCH)+up+3])}   // seen from the camera: a car's middle line, halfway up its side, and how far it reaches either way
    for(const rec of STATIONS){const on=boxes.length>0&&rec.inst.some(i=>{const p=scr(i.xy);return boxes.some(([x,y,dx,dy,r])=>{const u=Math.max(0,Math.min(1,((p[0]-x)*dx+(p[1]-y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p[0]-x-dx*u,p[1]-y-dy*u)<r})});
      if(on!==under.has(rec)){rec.g.classList.toggle("under",on);on?under.add(rec):under.delete(rec)}}}

  let renderer;const cam=new THREE.Camera;
  function place(main){                                                         // sizes, fades and the camera, just before drawing
    uM.value.fromArray(main).multiply(new THREE.Matrix4().makeTranslation(OX,OY,0)).multiply(new THREE.Matrix4().makeScale(U,U,U));
    const upp=vb.w/cw(),tw=twPx(),e=ctaK<0?0:ctaK*ctaK*(3-2*ctaK);uGap.value=bundleGap(upp);
    for(const t of tracks){const ease=(k,want)=>reduceMotion()||Math.abs(want-k)<.01?want:k+(want-k)*.12;t.k=ease(t.k,lineDim(t.key));t.g=ease(t.g,lineGlow(t.key));
      const o=t.k*(t.metra?1:1-e*(1-CTA_GHOST)),y=t.key==="y"&&theme==="light",set=(m,w)=>{m.visible=o>.004;m.material.uniforms.w.value=w*upp/2;m.material.uniforms.o.value=o};
      set(t.edge,tw+(y?2.2:1.6));set(t.glow,tw*7+8);t.glow.material.uniforms.o.value=o*t.g*.55;t.glow.visible=o*t.g>.01;set(t.line,tw*(t.metra?.92:1));if(t.stripe)set(t.stripe,tw*.34);
      const up=focusKey===t.key?90:0;t.line.renderOrder=t.at+up;if(t.stripe)t.stripe.renderOrder=t.at+up+.5}
    airport.forEach((m,i)=>{m.visible=atsAlpha>.01;m.material.uniforms.w.value=(i?2.2:5)*upp/2;m.material.uniforms.o.value=atsAlpha});
    const near=near3d(),O=ground();drawTrails(upp,1-e,near);placeTrains(O,upp,near);busGL.place({O,upp,big:bigNow(upp),MM,fade:1-e});
    cam.projectionMatrix.fromArray(main).multiply(new THREE.Matrix4().makeTranslation(OX+O[0]*U,OY+O[1]*U,0)).multiply(new THREE.Matrix4().makeScale(U,-U,U));cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()}
  function ground(){const c=Math.cos(ROT.a),s=Math.sin(ROT.a),dx=vb.x+vb.w/2-ROT.cx,dy=vb.y+vb.h/2-ROT.cy;return[ROT.cx+dx*c+dy*s,ROT.cy-dx*s+dy*c]}   // the spot at the middle of the screen

  /* ---- the street map: OpenFreeMap's quiet style (OpenStreetMap data, no key). No 3D
     buildings and no town names (NITABot's own and the stations' are enough); street names stay upright and readable ---- */
  let streets=[],asking=false;const plain=on=>document.body.classList.toggle("nostreets",on);
  const NIGHT={background:"--bg",water:"--lake",waterway:"--lake",transportation:"#3A5062",building:"#223747",park:"#1D3A37",landcover:"#1B3336",landuse:"#1B2C38",boundary:"#4B6578",aeroway:"#2A4052"};
  const LATE={...NIGHT,transportation:"#1D2D39",building:"#101D27",park:"#0E201F",landcover:"#0D1C1E",landuse:"#0D1921",boundary:"#2B3E4B",aeroway:"#172732"};   // night mode: streets step back
  function streetPaint(l,light){const p={...l.paint},hue=c=>c&&c.startsWith("--")?css(c):c,layer=l.type==="background"?"background":l["source-layer"];   // by day the style's own colours with NITABot's water, at night NITABot's own
    if(l.type==="symbol"){if(!/shield/.test(l.id)){p["text-color"]=light?"#4A5866":nightOn?"#7F909E":"#B9C6D2";p["text-halo-color"]=light?"#FFFFFF":css("--bg");p["text-halo-width"]=1.4}return p}
    const c=light?(/^water/.test(layer||"")?css("--lake"):null):hue((nightOn?LATE:NIGHT)[layer]);
    if(c)for(const k of["background-color","fill-color","fill-outline-color","line-color"])if(k in p||k===l.type+"-color")p[k]=/casing/.test(l.id)&&!light?css("--bg"):c;
    return p}
  async function getStreets(){if(streets.length||asking)return;asking=true;
    try{const r=await fetch("https://tiles.openfreemap.org/styles/positron",{signal:AbortSignal.timeout(FETCH_TIMEOUT)});if(!r.ok)throw new Error("error "+r.status);const st=await r.json();
      if(st.sprite)map.setSprite(st.sprite);for(const k in st.sources)if(!map.getSource(k))map.addSource(k,st.sources[k]);
      const got=[];for(const l of st.layers){if(l.type==="fill-extrusion"||l["source-layer"]==="place"||l["source-layer"]==="water_name"||l.id==="highway-name-path")continue;
        l.id="st-"+l.id;if(/highway.name/.test(l.id))l.layout={...l.layout,"text-pitch-alignment":"viewport","text-size":["interpolate",["linear"],["zoom"],13,11.5,17,15]};
        map.addLayer({...l,layout:{...l.layout,visibility:"none"}},"sat");got.push(l)}
      streets=got;plain(false);if(mapBg==="street")satCred.innerHTML=MAP_CRED.street}
    catch(e){console.warn("street map:",e.message);plain(true);if(mapBg==="street")satCred.textContent="The street map isn't answering, so this is a plain one. Trying again every 30 seconds.";
      setTimeout(()=>{if(glOn&&mapBg==="street")getStreets()},30000)}
    asking=false;paint()}
  let drawn="",drawnAt=0,slow=0,lastMove=0;                              // before mapChanged: S can be pressed while the rest is still loading
  mapChanged=()=>{if(mapBg==="street")getStreets();paint()};

  /* ---- colours, from the page's own theme ---- */
  let theme="";
  function paint(){theme=document.documentElement.dataset.theme;const sat=satOn,street=mapBg==="street"&&streets.length>0,P=(l,p,v)=>map.setPaintProperty(l,p,v);
    P("bg","background-color",css("--bg"));P("towns","fill-color",css("--town"));P("townedge","line-color",css("--townedge"));P("city","fill-color",css("--city"));P("grid","line-color",css("--grid"));
    P("lake","fill-color",css("--lake"));P("shore","line-color",css("--shore"));P("states","line-color",sat?"#fff":css("--stateline"));P("sat","raster-brightness-max",theme==="light"?.97:.75);
    const show=(l,v)=>map.setLayoutProperty(l,"visibility",v?"visible":"none");
    for(const l of["towns","townedge","city","grid"])show(l,mapBg==="street"&&!street&&document.body.classList.contains("nostreets"));show("sat",sat);for(const l of["lake","shore","states"])show(l,!street);
    for(const l of streets){show(l.id,street);if(street){const p=streetPaint(l,theme==="light");for(const k in p)P(l.id,k,p[k])}}
    const land=rgb(css("--city"));
    for(const t of tracks){t.edge.material.uniforms.c.value=t.key==="y"&&theme==="light"?rgb("#9C8A00"):land;t.line.material.uniforms.c.value=t.glow.material.uniforms.c.value=rgb(LINES[t.key].color);if(t.stripe)t.stripe.material.uniforms.c.value=land}
    airport.forEach((m,i)=>m.material.uniforms.c.value=i?rgb(ATS_RED):land);drawn=""}

  const ready=new Promise(ok=>map.once("load",ok));await ready;
  map.addLayer({id:"tracks",type:"custom",renderingMode:"3d",
    onAdd(m,gl){renderer=new THREE.WebGLRenderer({canvas:m.getCanvas(),context:gl,antialias:true});renderer.autoClear=false},
    render(gl,a){place(a.defaultProjectionData.mainMatrix);renderer.resetState();if(busGL.scene.visible){renderer.render(busGL.scene,cam);renderer.clearDepth()}renderer.render(scene,cam);renderer.resetState()}});
  function keepUp(now){const gap=now-lastMove,r=map.getPixelRatio();lastMove=now;if(gap>250)return;      // a graphics card that can't keep up while the map moves gets fewer pixels, until the page is reloaded
    slow=Math.max(0,slow+(gap>36?1:-1));if(slow>45&&r>1){slow=0;map.setPixelRatio(Math.max(1,r-.5))}}
  glFrame=now=>{if(!glOn)return;
    const key=[vb.x,vb.y,vb.w,ROT.a,ROT.cx,ROT.cy,PITCH,cw(),ch(),focusKey,ctaK,atsAlpha].join();
    if(key===drawn&&now-drawnAt<(tracks.some(t=>t.k!==lineDim(t.key)||t.g!==lineGlow(t.key))?0:near3d()>.01?30:66))return;   // a still map: only the trains creep along, so 15 times a second is plenty, 33 close in
    if(key!==drawn)keepUp(now);
    if(key!==drawn)map.jumpTo({center:ll(ground()),zoom:mapZoom(),bearing:-ROT.a*180/Math.PI,pitch:PITCH*180/Math.PI});
    drawn=key;drawnAt=now;map.redraw()};
  map.getCanvas().addEventListener("webglcontextlost",()=>oldMap("the graphics card stopped"),{once:true});
  new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:["data-theme","data-night"]});
  if(chase)finishChase();                                                      // a ride that began on the old map: start clean
  mapChanged();glOn=true;document.body.classList.add("gl");
  window.__gl={map,busGL,get people(){return crowd.n},get doors(){return crowd.doors},tracks,models,touch:(a,b)=>clash(a.cars,b.cars),scr,ungeo,centre:c=>{const O=ground();return[c.position.x+O[0],O[1]-c.position.y]}};
})().catch(e=>oldMap(e.message));
