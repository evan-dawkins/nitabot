/* =====================================================================
   THE NEW MAP (?preview): MapLibre GL draws the land, water and photos, and three.js the tracks and trails, both on
   the graphics card in one canvas under #map. Nothing here moves the camera or takes a tap: it follows vb, ROT and
   PITCH (core/camera.js, core/chase.js), and the stations, names and trains in #map sit on top as before.
   Colours come from styles.css. If the graphics card or a library isn't there, the page simply keeps the old map.
   ===================================================================== */
let glFrame=()=>{};
if(GLMAP)(async()=>{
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
    style:{version:8,sources:{
        towns:src(B.towns.filter(t=>t!==city).map(t=>feat("MultiPolygon",t.rings.map(ring)))),city:src([feat("MultiPolygon",city.rings.map(ring))]),grid:src(gridLines()),
        states:src((B.states||[]).map(s=>feat("LineString",s.pts.map(ll)))),lake:src([feat("MultiPolygon",LAKE_RINGS.map(ring))]),shore:src([feat("MultiLineString",shore)]),
        sat:{type:"raster",tiles:[SAT_URL("{z}","{x}","{y}")],tileSize:256,minzoom:SAT_ZMIN-1,maxzoom:SAT_ZMAX}},
      layers:[{id:"bg",type:"background",paint:{}},layer("sat","raster",{"raster-saturation":-.12,"raster-fade-duration":150},"sat",false),
        layer("towns","fill",{}),layer("townedge","line",{"line-width":1},"towns"),layer("city","fill",{}),layer("grid","line",{"line-width":1}),
        layer("states","line",{"line-width":1.3,"line-opacity":.8,"line-dasharray":[7,3,1.5,3]}),layer("lake","fill",{}),layer("shore","line",{"line-width":1.8})]}});
  map.on("error",e=>console.debug("map:",e.error&&e.error.message));             // a tile that didn't load: MapLibre asks again by itself

  /* ---- tracks: one ribbon per line. Where lines share track, each corner carries how far to step aside per unit of
     spacing (offsetLine's rule), so fanning the stripes out as you zoom is one number per frame, not a redraw ---- */
  const U=1/(360*111.32*GP.cos*GP.k),OX=(GP.lon0+180)/360,OY=(1-mercLat(GP.lat0)/Math.PI)/2;   // map units -> MapLibre's 0-1 world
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
  const scene=new THREE.Scene(),add=(geo,mat,order)=>{geo.boundingSphere=new THREE.Sphere;const m=new THREE.Mesh(geo,mat);m.frustumCulled=false;m.renderOrder=order;scene.add(m);return m};
  const tracks=ORDER.map((key,i)=>{const L=LINES[key],g=ribbon(L.routes.map(r=>({pts:r.anc,slot:r.slot}))),metra=L.sys==="metra",at=metra?100+i:10+i;
    return{key,metra,at,k:1,edge:add(g,band(),0),line:add(g,band(),at),stripe:metra?add(g,band(),at+.5):null}});
  const airport=ATS?["edge","line"].map((q,i)=>add(ribbon(ATS.tracks.map(pts=>({pts}))),band(),200+i)):[];

  /* ---- trails: where each marker has really been drawn, never ahead of it (drawTrail picks the stretch) ---- */
  const TMAX=12000,trailG=new THREE.BufferGeometry,tp=new Float32Array(TMAX*2),tc=new Float32Array(TMAX*4),ti=new Uint32Array(TMAX*3);
  trailG.setAttribute("position",new THREE.BufferAttribute(tp,2).setUsage(THREE.DynamicDrawUsage));trailG.setAttribute("c",new THREE.BufferAttribute(tc,4).setUsage(THREE.DynamicDrawUsage));trailG.setIndex(new THREE.BufferAttribute(ti,1).setUsage(THREE.DynamicDrawUsage));
  add(trailG,flat({uniforms:{m:uM},vertexShader:"attribute vec4 c;varying vec4 q;uniform mat4 m;void main(){q=c;gl_Position=m*vec4(position.xy,0.,1.);}",fragmentShader:"varying vec4 q;void main(){gl_FragColor=q;}"}),300);
  function drawTrails(upp,fade){let n=0,f=0;
    for(const t of trains){if(t.hidden||t.trail.key!=="gl"||t.trail.d0==null)continue;
      const r=t.L.routes[t.ri],d1=t.pose.d,d0=t.trail.d0,a=(focusKey&&t.L.key!==focusKey?.1:1)*(t.L.sys==="metra"?1:fade);if(a<.01)continue;
      let pts=trackPath(r,d0,d1);if(d1<d0)pts.reverse();if((n+pts.length)*2>TMAX)break;
      const c=cum(pts),tot=c[c.length-1]||1,w=.75*upp;
      pts.forEach((p,i)=>{const q=pts[Math.min(pts.length-1,i+1)],o=pts[Math.max(0,i-1)],l=Math.hypot(q[0]-o[0],q[1]-o[1])||1,x=-(q[1]-o[1])/l*w,y=(q[0]-o[0])/l*w;
        tp.set([p[0]+x,p[1]+y,p[0]-x,p[1]-y],n*2);tc.set([1,1,1,.95*a*c[i]/tot,1,1,1,.95*a*c[i]/tot],n*4);
        if(i){ti.set([n-2,n-1,n,n-1,n+1,n],f);f+=6}n+=2})}
    for(const k of["position","c"])trailG.attributes[k].needsUpdate=true;trailG.index.needsUpdate=true;trailG.setDrawRange(0,f)}

  let renderer;const cam=new THREE.Camera;
  function place(main){                                                         // sizes, fades and the camera, just before drawing
    uM.value.fromArray(main).multiply(new THREE.Matrix4().makeTranslation(OX,OY,0)).multiply(new THREE.Matrix4().makeScale(U,U,U));
    const upp=vb.w/cw(),tw=twPx(),e=ctaK<0?0:ctaK*ctaK*(3-2*ctaK);uGap.value=bundleGap(upp);
    for(const t of tracks){const want=focusKey&&focusKey!==t.key?.07:1;t.k=reduceMotion()||Math.abs(want-t.k)<.01?want:t.k+(want-t.k)*.12;
      const o=t.k*(t.metra?1:1-e*(1-CTA_GHOST)),y=t.key==="y"&&theme==="light",set=(m,w)=>{m.visible=o>.004;m.material.uniforms.w.value=w*upp/2;m.material.uniforms.o.value=o};
      set(t.edge,tw+(y?2.2:1.6));set(t.line,tw*(t.metra?.92:1));if(t.stripe)set(t.stripe,tw*.34);
      const up=focusKey===t.key?90:0;t.line.renderOrder=t.at+up;if(t.stripe)t.stripe.renderOrder=t.at+up+.5}
    airport.forEach((m,i)=>{m.visible=atsAlpha>.01;m.material.uniforms.w.value=(i?2.2:5)*upp/2;m.material.uniforms.o.value=atsAlpha});
    drawTrails(upp,1-e)}

  /* ---- colours, from the page's own theme ---- */
  let theme="";
  function paint(){theme=document.documentElement.dataset.theme;const sat=satOn,P=(l,p,v)=>map.setPaintProperty(l,p,v);
    P("bg","background-color",css("--bg"));P("towns","fill-color",css("--town"));P("townedge","line-color",css("--townedge"));P("city","fill-color",css("--city"));P("grid","line-color",css("--grid"));
    P("lake","fill-color",css("--lake"));P("shore","line-color",css("--shore"));P("states","line-color",sat?"#fff":css("--stateline"));P("sat","raster-brightness-max",theme==="light"?.97:.75);
    for(const l of["towns","townedge","city","grid"])map.setLayoutProperty(l,"visibility",sat?"none":"visible");map.setLayoutProperty("sat","visibility",sat?"visible":"none");
    const land=rgb(css("--city"));
    for(const t of tracks){t.edge.material.uniforms.c.value=t.key==="y"&&theme==="light"?rgb("#9C8A00"):land;t.line.material.uniforms.c.value=rgb(LINES[t.key].color);if(t.stripe)t.stripe.material.uniforms.c.value=land}
    airport.forEach((m,i)=>m.material.uniforms.c.value=i?rgb(ATS_RED):land);drawn=""}

  const ready=new Promise(ok=>map.once("load",ok));await ready;
  map.addLayer({id:"tracks",type:"custom",renderingMode:"3d",
    onAdd(m,gl){renderer=new THREE.WebGLRenderer({canvas:m.getCanvas(),context:gl,antialias:true});renderer.autoClear=false},
    render(gl,a){place(a.defaultProjectionData.mainMatrix);renderer.resetState();renderer.render(scene,cam);renderer.resetState()}});
  let drawn="",drawnAt=0;
  glFrame=now=>{if(!glOn)return;
    const key=[vb.x,vb.y,vb.w,ROT.a,ROT.cx,ROT.cy,PITCH,cw(),ch(),focusKey,ctaK,atsAlpha].join();
    if(key===drawn&&now-drawnAt<(tracks.some(t=>t.k!==(focusKey&&focusKey!==t.key?.07:1))?0:66))return;   // a still map: only the trails creep along, 15 times a second is plenty
    if(key!==drawn){const c=Math.cos(ROT.a),s=Math.sin(ROT.a),dx=vb.x+vb.w/2-ROT.cx,dy=vb.y+vb.h/2-ROT.cy;                      // the ground at the middle of the screen
      map.jumpTo({center:ll([ROT.cx+dx*c+dy*s,ROT.cy-dx*s+dy*c]),zoom:Math.log2(cw()/vb.w/(512*U)),bearing:-ROT.a*180/Math.PI,pitch:PITCH*180/Math.PI})}
    drawn=key;drawnAt=now;map.redraw()};
  map.getCanvas().addEventListener("webglcontextlost",()=>{glOn=false;PITCH=0;document.body.classList.remove("gl");updateMarkers()});   // the graphics card gave up: back to the old map
  new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:["data-theme"]});
  satBtn.addEventListener("click",paint);
  if(chase)finishChase();                                                      // a ride that began on the old map: start clean
  paint();glOn=true;document.body.classList.add("gl");
  window.__gl={map,tracks,scr,ungeo};
})().catch(e=>console.warn("The new map couldn't start, so this is the old one:",e.message));
