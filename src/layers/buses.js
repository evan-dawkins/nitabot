/* =====================================================================
   BUSES
   Every CTA and Pace bus, from CTA's Bus Tracker and Pace's live feed through one Worker (workers/nitabot-bus.js); the
   trains' Worker isn't involved. The two share route and bus numbers, so a Pace bus is marked (b.pace), its id starts
   with p, and either agency can go quiet without touching the other's buses. Pace sends only a trip number: where a
   bus is headed, its streets and its stops' names come from pace/<route>.json (tools/build_pace.py). Off until you press Buses (B), kept in this browser, and always on during a ride or Explore. Asked for only
   while they show. A bus glides between two real reports and, unlike a train, never runs ahead of them. Close in it
   follows its route's own streets (asked for once per route path); further out a straight line is as good.
   There can be over a thousand, so the graphics card draws them (busLayer, used by glmap.js), not #map:
   dots far out, signs with the route number closer in, 3D buses up close. The simple map has none.
   A bus's card is the station card (spop), as the airport train's is. Never counted as trains, in the ticker or read out.
   ===================================================================== */
const BUS_POLL=30000,BUS_KEY="nitabot.buses",BUS_LEN=12.2;
const busKept=()=>{try{return localStorage.getItem(BUS_KEY)==="1"}catch(_){return false}};let busOn=busKept();
let buses=[],busGrow=1,busAlpha=0,busTry=0,busFails=0,busAsking=false,busTold="",busNews=0;
const busDown={CTA:0,Pace:0},busOf=b=>b.pace?"Pace":"CTA";
const busById=new Map(),busPaths=new Map(),busNext=new Map(),busBtn=$("busBtn");
const onRide=()=>!!tour||!!chase&&(chase.phase==="in"||chase.phase==="ride"||chase.phase==="out");
const busWanted=()=>glOn&&mode==="live"&&(busOn||onRide());
const busNear=()=>{const k=Math.max(0,Math.min(1,(mapZoom()-13.7)/.6));return k*k*(3-2*k)};          // 0: signs, 1: 3D buses
const busAge=b=>Date.now()-busSkew-b.src;                                  // since its agency last heard from it, by the Worker's clock
const metres=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])/GP.k*1000;

function takeBuses(d,pace){const now=performance.now(),seen=Date.now(),missing=new Set(d.missing||[]);
  for(const v of d.buses){const lat=+v.lat,lon=+v.lon,src=+v.t;if(!v.id||!isFinite(lat)||!isFinite(lon)||!isFinite(src))continue;
    const p=geo(lat,lon);let b=busById.get(v.id);
    if(!b){b={bus:true,pace,id:v.id,L:{sys:"bus",key:"bus",api:"",routes:[]},ri:0,dirSign:1,known:true,held:false,src,from:p,to:p,t0:now,dur:1,shown:p,rot:null};
      b.rec={bus:true,id:"bus:"+v.id,t:b,xy:p,full:"Bus",label:"Bus"};busById.set(v.id,b);buses.push(b)}
    else if(src>b.src){const gap=src-b.src;b.from=gap>STALE_AFTER||metres(b.to,p)>VMAX.cta*gap/1000+SLACK.metra?p:b.shown;   // too long or too far to know the way it went: put it there
      b.to=p;b.t0=now;b.dur=Math.max(5000,Math.min(75000,gap));b.src=src;b.hold=b.pax&&b.stand<b.dur/2?b.stand:0}   // news while people are boarding: they finish first
    else if(src<b.src){b.seen=seen;continue}
    if(pace&&b.trip!==v.trip)b.late=false;
    Object.assign(b,{rt:String(v.rt||""),hdg:v.hdg==null?b.hdg||0:+v.hdg,seen},pace?{trip:v.trip,stop:v.stop}:{dest:String(v.to||""),at:+v.at||0,late:!!v.late});
    if(pace)onTrip(b);else if(b.pid!==v.pid){b.pid=v.pid;b.L.routes=[]}
    putOnPath(b)}
  for(const b of[...buses]){if(b.pace!==pace)continue;if(missing.has(b.rt))b.seen=seen;                // that route's answer didn't come: unknown, not gone
    if(seen-b.seen>BUS_POLL*1.5||busAge(b)>HIDE_UNRESOLVED)dropBus(b)}}
function dropBus(b){b.gone=true;busById.delete(b.id);buses=buses.filter(x=>x!==b);if(spopRec===b.rec)closeStationPop()}
async function pollBuses(){busAsking=true;busTry=Date.now();
  let d={};try{d=await busGet("/all");busFails=0}catch(e){busFails++;console.debug("buses:",e.message)}
  if(d.cta)takeBuses(d.cta,false);if(d.pace)takeBuses(d.pace,true);
  busDown.CTA=d.cta?0:busDown.CTA+1;busDown.Pace=d.pace?0:busDown.Pace+1;
  const down=Object.keys(busDown).filter(a=>busDown[a]>1);if(!down.length)busTold="";
  if(busOn&&down.some(a=>!busTold.includes(a))){                             // once an outage, when someone is there to read it
    showHint(`${down.map(a=>a+"&rsquo;s").join(" and ")} bus feed${down[1]?"s aren":" isn"}&rsquo;t answering. ${buses.some(b=>down.includes(busOf(b)))?"Buses stay where they last reported.":"Buses will show when "+(down[1]?"they do.":"it does.")}`,null,{force:true,tag:"bus"});
    if(hintNow&&hintNow.tag==="bus")busTold=down.join()}
  busAsking=false}

/* a route path: its streets as map points, and its stops */
async function getPath(pid){busPaths.set(pid,{asked:Date.now()});
  try{const d=await busGet("/pattern?pid="+pid),anc=[],stops=[];
    for(const[lat,lon,,id,name]of d.pts){const p=geo(lat,lon),q=anc[anc.length-1];if(!q||p[0]!==q[0]||p[1]!==q[1])anc.push(p);if(id)stops.push({id,name,xy:p,lat,lon,i:anc.length-1})}
    if(anc.length<2)throw new Error("no path");
    busPaths.set(pid,{anc,off:anc,ac:cum(anc),feet:d.feet||1,stops});busNews++;
    for(const b of buses)if(b.pid===pid)putOnPath(b)}
  catch(e){console.debug("bus route:",e.message)}}
/* a Pace route's file: every path it runs, with its stops, and which trip takes which */
const paceRts=new Map();
function getPace(rt){const had=paceRts.get(rt);if(had&&(had.trips||Date.now()-had.asked<20000))return had.ask;
  const r={asked:Date.now(),trips:null,names:new Map()};paceRts.set(rt,r);
  return r.ask=(async()=>{const res=await fetch("pace/"+encodeURIComponent(rt)+".json",{signal:AbortSignal.timeout(FETCH_TIMEOUT)});if(!res.ok)throw new Error("error "+res.status);
    const d=await res.json(),trips=new Map(),xy=d.stops.map(s=>geo(s[2],s[3]));for(const s of d.stops)r.names.set(s[0],s[1]);
    d.paths.forEach((p,i)=>{const pid=rt+"/"+i,anc=[];for(let j=0;j<p.pts.length;j+=2){const q=geo(p.pts[j],p.pts[j+1]),l=anc[anc.length-1];if(!l||q[0]!==l[0]||q[1]!==l[1])anc.push(q)}
      if(anc.length<2)return;const ac=cum(anc);
      busPaths.set(pid,{anc,off:anc,ac,feet:ac[ac.length-1]/GP.k*1000,to:p.to,stops:p.stops.map((s,n)=>({id:d.stops[s][0],name:d.stops[s][1],xy:xy[s],pace:true,no:d.stops[s][4],at:p.at[n]}))});
      for(const t of d.trips[i].split(" "))trips.set(t,pid)});
    r.trips=trips;busNews++;for(const b of buses)if(b.pace&&b.rt===rt){onTrip(b);putOnPath(b)}
    if(spopRec&&spopRec.bus)renderStationPop()})().catch(e=>{console.debug("Pace route:",e.message);throw e})}
function onTrip(b){const r=paceRts.get(b.rt),pid=r&&r.trips&&r.trips.get(b.trip),p=busPaths.get(pid),s=p&&p.stops.find(s=>s.no===b.stop);   // a trip newer than our files: no path or end stop
  if(b.pid!==pid){b.pid=pid;b.L.routes=[]}b.dest=p?p.to:"";b.at=s?s.at:0}
const busTo=b=>b.dest?"to "+esc(b.dest):"Route "+esc(b.rt);
// how far along the path a spot is, near where the agency says the bus has got to; null if it's over 60 m off (a detour)
function spotOn(r,p,guess){let best=null,bs=Infinity;
  for(let i=1;i<r.anc.length;i++){const a=r.anc[i-1],b=r.anc[i],dx=b[0]-a[0],dy=b[1]-a[1],l2=dx*dx+dy*dy,u=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/l2)),d=r.ac[i-1]+u*(r.ac[i]-r.ac[i-1]);
    const m=metres([a[0]+dx*u,a[1]+dy*u],p);if(m>60)continue;const s=m+Math.max(0,Math.abs(d-guess)/GP.k*1000-300)*.1;if(s<bs){bs=s;best=d}}
  return best}
function putOnPath(b){const r=busPaths.get(b.pid);b.d1=null;if(!r||!r.anc)return;
  const to=spotOn(r,b.to,b.at/r.feet*r.ac[r.ac.length-1]),from=to==null?null:spotOn(r,b.from,to);
  b.L.routes=to==null?[]:[r];if(from==null)return;b.d0=from;b.d1=Math.max(from,to)}   // GPS wobble never drives a bus backwards

const stopsLeft=b=>{const f=busNext.get(b.id);if(f&&f.asking)return f;
  if(!f||Date.now()-f.at>(f.err?20000:30000)){const g={...f,asking:true};busNext.set(b.id,g);
    const trip=b.trip,ask=b.pace?Promise.all([busGet("/next?trip="+trip),getPace(b.rt)]).then(([d])=>{const names=paceRts.get(b.rt).names,next=d.next.filter(n=>names.has(n.stop)).map(n=>({...n,name:names.get(n.stop)}));
      if(b.trip===trip)b.late=!!(next.find(n=>busDue(n.t))||{}).late;return{next}}):busGet("/next?vid="+b.id);
    ask.then(d=>busNext.set(b.id,{at:Date.now(),stops:d.next}),()=>busNext.set(b.id,{at:Date.now(),err:true})).then(()=>{if(spopRec===b.rec)renderStationPop()});return g}
  return f};
const busBadge=b=>rtBadge(b.rt,b.pace);
function busPopHTML(rec){const b=rec.t,f=stopsLeft(b),fol=riding(b)||following===b,old=busAge(b),stops=(f.stops||[]).filter(s=>busDue(s.t));
  if(slimCard()){const s=stops[0];return`<button class="sl" aria-expanded="false" title="Show all its stops">${busBadge(b)}<span class="sm"><b>${busTo(b)}</b><span>${s?"Next: "+esc(s.name):f.err?"Stop times aren&rsquo;t answering":busOf(b)+" bus"}</span></span><strong>${s?busMins(s.t):""}</strong><span class="up" aria-hidden="true">▴</span></button><button class="x" aria-label="Stop following">×</button>`}
  const rows=stops.slice(0,fol&&isNarrow()?99:5).map((s,i)=>`<button class="arr" data-stop="${esc(s.stop)}" title="Show this stop's next buses"><span class="to">${i?"":"Next "}${esc(s.name)}</span><span class="when"><b>${busMins(s.t)}</b>${fmtClock((s.t+busSkew)/1000)}</span></button>`).join("");
  return`<button class="x" aria-label="Close">×</button><div class="nm" id="spopName">${busTo(b)}</div><div class="ln">${busBadge(b)}<span class="atssub">${busOf(b)} bus${b.late?b.pace?" · running late, by Pace&rsquo;s times":" · CTA says it&rsquo;s running late":""}</span></div>`
    +(b.stale?`<div class="note">Position out of date: last reported ${ago(Math.floor(old/60000)*60000)}.</div>`:"")
    +`<div class="sdir">${rows||`<div class="note">${f.err?"Stop times aren&rsquo;t answering. Trying again.":f.stops?busOf(b)+" has no stop times for this bus right now.":"Getting its next stops…"}</div>`}</div>`
    +`<div class="flrow"><button class="fl" aria-pressed="${fol}" title="Ride along behind this bus">${fol?"Following":"Follow"}</button>${fol&&isNarrow()?`<button class="mn" aria-label="Make this small again">▾</button>`:""}</div>`}

// which way the street runs around a spot, over 40 m each way: route paths jog out to the curb at every stop, and a bus shouldn't swing round for that
function busAng(r,d){const m=.04*GP.k,p=alongOff(r,d-m),q=alongOff(r,d+m);return metres(p,q)<10?null:Math.atan2(q[1]-p[1],q[0]-p[0])*180/Math.PI}
/* Between two reports a bus stops at the bus stops it passes, if there's time to spare: it arrives when it would have anyway.
   Which stops it really made isn't known. No spare time, or no stop on the way: it drives straight on. */
const BUS_GO=9,BUS_WAIT=[5500,11000];                                         // m/s between stops; ms at a stop, the least and the most
const stopDs=r=>r.sd||=r.stops.map(s=>s.i!=null?r.ac[s.i]:s.at/r.feet*r.ac[r.ac.length-1]).sort((a,b)=>a-b);
function busLegs(b,r){const key=[b.t0,b.d0,b.d1,b.dur].join();if(b.legKey===key)return b.legs;b.legKey=key;
  const m=GP.k/1000,far=b.d1-b.d0,hold=b.hold||0,time=b.dur-hold,spare=time-far/m/BUS_GO*1000,on=stopDs(r).map(x=>Math.min(x,b.d1+10*m)).filter((x,i,a)=>x>b.d0+15*m&&x<b.d1+10*m&&x!==a[i-1]).map(x=>Math.min(x,b.d1)),
    n=Math.min(on.length,Math.floor(spare/BUS_WAIT[0])),legs=hold?[{a:b.d0,b:b.d0,t0:0,dur:hold,stop:true}]:[];if(n<1){legs.push({a:b.d0,b:b.d1,t0:hold,dur:time,f:u=>u});return b.legs=legs}
  const wait=Math.min(BUS_WAIT[1],spare/n),go=time-wait*n;let at=b.d0,t=hold;
  for(let i=0;i<=n;i++){const to=i<n?on[Math.floor((i+.5)*on.length/n)]:b.d1,dur=go*(to-at)/far;if(dur>0)legs.push({a:at,b:to,t0:t,dur,f:i===n?easeIn:i?easeBoth:easeOut});t+=dur;at=to;
    if(i<n){legs.push({a:to,b:to,t0:t,dur:wait,stop:true});t+=wait}}
  return b.legs=legs}
let busT=0,busSeen=0;
function busFrame(now,dt){const want=busWanted(),k=+(reduceMotion()?want:busAlpha+Math.sign(want-busAlpha)*dt*2.5);busAlpha=Math.max(0,Math.min(1,k));
  const g=tour&&chase&&chase.t.bus?2.4:1;busGrow=reduceMotion()?g:busGrow+(g-busGrow)*(1-Math.exp(-dt*1.2));   // Explore's bus ride draws them over twice as big: they're a tenth of a train
  if(want&&!document.hidden&&!busAsking&&Date.now()-busTry>(busFails?Math.min(BUS_POLL,10000*busFails):BUS_POLL))pollBuses();
  if(!busAlpha){if(busSeen){busSeen=0;if(spopRec&&spopRec.bus)closeStationPop()}return}
  busSeen=1;const still=reduceMotion(),turn=1-Math.exp(-dt/.4);
  for(const b of buses){const u=Math.max(0,Math.min(1,(now-b.t0)/b.dur)),r=b.d1!=null&&b.L.routes[0];let ang;
    b.stand=0;if(r){const e=u*b.dur,l=busLegs(b,r).findLast(l=>e>=l.t0),d=l.stop?l.a:l.a+(l.b-l.a)*l.f(Math.min(1,(e-l.t0)/l.dur)),p=alongOff(r,d);b.shown=p;b.pose={d};if(l.stop)b.stand=Math.max(0,l.t0+l.dur-e);ang=busAng(r,d)??b.rot??b.hdg-90}
    else{b.shown=[b.from[0]+(b.to[0]-b.from[0])*u,b.from[1]+(b.to[1]-b.from[1])*u];b.pose=null;ang=b.rot!=null&&metres(b.from,b.to)<20?b.rot:b.hdg-90}   // a bus standing still can report any heading
    b.rec.xy=b.shown;const t=b.rot==null||still?null:((ang-b.rot)%360+540)%360-180;b.rot=t==null?ang:b.rot+t*turn;
    const a=busAge(b);b.stale=a>STALE_AFTER;b.hidden=a>HIDE_UNRESOLVED}
  if((busT-=dt)>0)return;busT=1;                                             // once a second: the streets of the buses you can see up close, a few at a time
  let asking=0;for(const p of busPaths.values())if(!p.anc&&Date.now()-p.asked<10000)asking++;
  for(const b of buses){if(asking>=4)break;if(!(b.in3d||spopRec===b.rec))continue;
    if(b.pace){const r=paceRts.get(b.rt);if(!r||!r.trips&&Date.now()-r.asked>60000){asking++;getPace(b.rt).catch(()=>{})}continue}
    const p=busPaths.get(b.pid);if(p&&(p.anc||Date.now()-p.asked<60000))continue;asking++;getPath(b.pid)}}

/* ---- taps and the mouse: the nearest bus within r pixels, after trains and stations have had their say ---- */
const busSpot=b=>scr(b.in3d&&b.cars?[b.cars[0].x,b.cars[0].y]:b.shown);
function busAt(x,y,r){if(busAlpha<.5||focusKey&&!onRide())return null;const s=stage.getBoundingClientRect();let best=null,bd=Infinity;
  for(const b of buses){if(b.hidden)continue;const q=busSpot(b),d=Math.hypot(q[0]+s.left-x,q[1]+s.top-y);if(d<bd&&d<=(b.in3d?Math.max(r,b.px*q[2]):r)){bd=d;best=b}}
  return best}
function busTap(e,touchy){const b=busAt(e.clientX,e.clientY,rideCard()?0:touchy?20:10);if(!b)return false;hideTip();if(!riding(b))openStationPop(b.rec);return true}
let busTip=false;
svg.addEventListener("pointermove",e=>{if(e.pointerType!=="mouse"||e.buttons||!busAlpha&&!busTip)return;
  const b=!e.target.closest(".train,.sg,.atst,.atss")&&busAt(e.clientX,e.clientY,9);
  if(b){if(b.pace&&!paceRts.has(b.rt))getPace(b.rt).catch(()=>{});tip.innerHTML=`<div>${busBadge(b)} ${busTo(b)}</div><div class="s">${busOf(b)} bus${b.late?" · running late":""}${b.stale?" · position out of date":""}</div>`;placeTip(e)}else if(busTip)hideTip();
  if(!!b!==busTip){busTip=!!b;svg.style.cursor=b?"pointer":""}});
svg.addEventListener("pointerleave",()=>{if(busTip){busTip=false;svg.style.cursor="";hideTip()}});

function busUI(){busBtn.setAttribute("aria-pressed",String(busOn));busBtn.title=(busOn?"Hide":"Show")+" buses (B)";busBtn.setAttribute("aria-label",busBtn.title)}
busBtn.onclick=e=>{e.stopPropagation();busOn=!busOn;try{busOn?localStorage.setItem(BUS_KEY,"1"):localStorage.removeItem(BUS_KEY)}catch(_){}busFails=0;busUI();
  if(!busOn&&spopRec&&spopRec.bus&&!riding(spopRec.t))closeStationPop()};
busUI();

/* ---- drawing, on the new map ---- */
function busLayer(THREE,{add,flat,uM,ribbon,band,rgb,css,model}){
  const MAX=3000,CELL=96,N=20,DPR=Math.min(2,devicePixelRatio||1);
  const attrs=(names,max)=>{const g=new THREE.BufferGeometry;for(const[k,n]of names)g.setAttribute(k,new THREE.BufferAttribute(new Float32Array(max*n),n).setUsage(THREE.DynamicDrawUsage));return g};
  const dotted=(names,max,uniforms,vert,frag,order)=>add(attrs(names,max),flat({uniforms:{m:uM,wc:{value:1},o:{value:1},...uniforms},
    vertexShader:`uniform mat4 m;uniform float wc,sz;${vert.head}void main(){gl_Position=m*vec4(position.xy,0.,1.);gl_PointSize=sz*${DPR.toFixed(2)}*clamp(wc/gl_Position.w,.35,1.3)*${vert.size};${vert.body}}`,fragmentShader:frag}),order,THREE.Points);
  // v: how solid it is, 1 if out of date (hollow) plus 2 if Pace's, how much bigger
  const DOT="uniform vec3 cta,pace,e;uniform float o,sz;varying vec3 q;void main(){float r=length(gl_PointCoord-.5)*2.,a=1.-smoothstep(.86,1.,r);if(a*q.x<.01)discard;float rim=smoothstep(.7,.8,r);bool p=q.y>1.5;vec3 c=p?pace:cta;gl_FragColor=vec4((p?q.y-2.:q.y)>.5?mix(e,c,rim):mix(c,e,rim),a*o*q.x);}";
  const dots=dotted([["position",2],["v",3]],MAX,{sz:{value:8},cta:{value:new THREE.Color},pace:{value:new THREE.Color},e:{value:new THREE.Color}},{head:"attribute vec3 v;varying vec3 q;",size:"v.z",body:"q=v;"},DOT,250);
  const stops=dotted([["position",2],["v",3]],9000,{sz:{value:9},cta:{value:new THREE.Color},pace:{value:new THREE.Color},e:{value:new THREE.Color}},{head:"attribute vec3 v;varying vec3 q;",size:"v.z",body:"q=v;"},DOT,6);
  const cv=document.createElement("canvas");cv.width=cv.height=CELL*N;const pen=cv.getContext("2d"),tex=new THREE.CanvasTexture(cv);tex.flipY=false;
  const signs=dotted([["position",2],["v",3],["cell",2]],MAX,{sz:{value:34},t:{value:tex}},{head:"attribute vec3 v;attribute vec2 cell;varying vec3 q;varying vec2 k;",size:"v.z",body:"q=v;k=cell;"},
    `uniform sampler2D t;uniform float o;varying vec3 q;varying vec2 k;void main(){vec4 p=texture2D(t,(k+gl_PointCoord)/${N}.);p.a*=o*q.x;if(p.a<.01)discard;gl_FragColor=p;}`,251);
  // each route's sign, painted once per look: the number on a plate, hollow when the bus is out of date
  let cells=new Map(),look="";
  function cellOf(rt,old,pace){const k=(pace?"p":"")+rt+(old?"|":"");let c=cells.get(k);if(c)return c;if(cells.size>=N*N)cells.clear();
    c=[cells.size%N,Math.floor(cells.size/N)];cells.set(k,c);const x=c[0]*CELL,y=c[1]*CELL,w=Math.min(90,34+rt.length*16),h=50;
    pen.clearRect(x,y,CELL,CELL);pen.beginPath();pen.roundRect(x+(CELL-w)/2,y+(CELL-h)/2,w,h,13);pen.fillStyle=css(old?"--bg":pace?"--pace":"--bus");pen.fill();pen.lineWidth=5;pen.strokeStyle=css(old?"--stalec":"--bg");pen.stroke();
    pen.fillStyle=css(old?"--stalec":pace?"--paceink":"--busink");pen.font="700 34px system-ui,sans-serif";pen.textAlign="center";pen.textBaseline="middle";pen.fillText(rt,x+CELL/2,y+CELL/2+2,w-10);tex.needsUpdate=true;return c}
  // 3D buses are a scene of their own, drawn first: the 'L' runs above the street
  const scene=new THREE.Scene(),sun=new THREE.DirectionalLight(0xffffff,2.2);sun.position.set(-.5,-.7,1);scene.add(sun,new THREE.AmbientLight(0xffffff,1.5));
  const pick=dotted([["position",2],["v",3]],1,{sz:{value:22},cta:{value:new THREE.Color},pace:{value:new THREE.Color},e:{value:new THREE.Color}},{head:"attribute vec3 v;varying vec3 q;",size:"v.z",body:"q=v;"},DOT,252);pick.geometry.attributes.v.setXYZ(0,1,1,1);   // the stop whose card is open
  const NB=500,body=model.bus(NB,"#5B6E82"),paceBody=model.bus(NB,"#1F4FD0"),M=new THREE.Matrix4,R=new THREE.Matrix4;scene.add(...body,...paceBody,stops);stops.renderOrder=-1;   // stops lie on the street, under the buses
  const crowd=peopleLayer(THREE,scene,2);let line=null,linePid=null,stopsAt=-1;
  function place({O,upp,big,MM,fade}){
    const on=busAlpha*fade*(focusKey&&!onRide()?.12:1),z=mapZoom(),near=busNear(),k=Math.max(0,Math.min(1,(z-12.3)/.6)),sign=k*k*(3-2*k),l=document.documentElement.dataset.theme;
    if(l!==look){look=l;cells.clear();for(const m of[dots,stops,pick]){m.material.uniforms.cta.value=rgb(css("--bus"));m.material.uniforms.pace.value=rgb(css("--pace"));m.material.uniforms.e.value=rgb(css("--bg"))}}
    const sel=spopRec&&spopRec.bus?spopRec.t:null,shows=on>.01;scene.visible=shows&&near>.01;dots.visible=shows&&sign<.99;signs.visible=shows&&sign>.01;
    const path=sel&&busPaths.get(sel.pid),pid=path&&path.anc&&shows?sel.pid:null;     // the route of the bus you picked
    if(pid!==linePid){linePid=pid;if(line){line.removeFromParent();line.geometry.dispose();line.material.dispose();line=null}if(pid!=null)line=add(ribbon([{pts:path.anc}]),band(),5)}
    if(line){const u=line.material.uniforms;u.c.value=rgb(css(sel.pace?"--pace":"--bus"));u.w.value=5*upp/2;u.o.value=.75*on}
    const ride=onRide()?near*busAlpha:0;stops.visible=ride>.01;                        // stops show on rides only: those of every route path asked for so far
    if(stops.visible){if(stopsAt!==busNews){stopsAt=busNews;const got=new Set,g=stops.geometry;let n=0;
        for(const p of busPaths.values())for(const s of p.stops||[]){if(got.has(s.id)||n>=9000)continue;got.add(s.id);g.attributes.position.setXY(n,...s.xy);g.attributes.v.setXYZ(n++,1,s.pace?3:1,1)}
        g.setDrawRange(0,n);g.attributes.position.needsUpdate=g.attributes.v.needsUpdate=true}
      stops.material.uniforms.o.value=ride}
    const at=spopRec&&spopRec.stop&&spopRec.xy;if(pick.visible=!!at&&fade>.01){pick.geometry.attributes.position.setXY(0,...at);pick.geometry.attributes.position.needsUpdate=true;const u=pick.material.uniforms,e=uM.value.elements;pick.geometry.attributes.v.setY(0,spopRec.pace?3:1);pick.geometry.attributes.v.needsUpdate=true;u.o.value=fade;u.wc.value=e[3]*O[0]+e[7]*O[1]+e[15]}
    if(!shows){for(const b of buses)b.in3d=false;for(const m of[...body,...paceBody])m.count=0;return}
    const e=uM.value.elements,wc=e[3]*O[0]+e[7]*O[1]+e[15];for(const m of[dots,signs,stops])m.material.uniforms.wc.value=wc;
    dots.material.uniforms.sz.value=7.5+3.5*Math.max(0,Math.min(1,(z-9.5)/3));dots.material.uniforms.o.value=on*(1-sign);signs.material.uniforms.o.value=on*sign;
    const s0=Math.max(MM,big*.8*busGrow),close=[],P=dots.geometry.attributes,S=signs.geometry.attributes,W=cw(),H=ch();let n=0;
    for(const b of buses){b.in3d=false;if(b.hidden||n>=MAX)continue;
      if(near>.01&&!b.stale&&close.length<NB){const q=scr(b.shown);b.in3d=q[0]>-200&&q[0]<W+200&&q[1]>-200&&q[1]<H+200;if(b.in3d)close.push(b)}if(!b.in3d)b.pax=null;
      const a=b.in3d?1-near:1,up=b===sel?1.35:1;P.position.setXY(n,...b.shown);P.v.setXYZ(n,1,(b.stale?1:0)+(b.pace?2:0),up);
      if(signs.visible){S.position.setXY(n,...b.shown);S.v.setXYZ(n,a,0,up);S.cell.setXY(n,...cellOf(b.rt,b.stale,b.pace))}n++}
    for(const g of[dots.geometry,signs.geometry]){g.setDrawRange(0,n);for(const q in g.attributes)g.attributes[q].needsUpdate=true}
    let nc=0,np=0;crowd.begin();const now=performance.now();                                             // every bus the same size: one that gave way to its neighbours kept shrinking and growing
    close.forEach(b=>{const s=s0,c=(b.cars=busCar(b,s))[0];b.px=BUS_LEN*s/2/upp;crowd.add(b,"bus",b.stand,b.cars,s,near,O,now);
      M.makeTranslation(c.x-O[0],O[1]-c.y,0).multiply(R.makeRotationZ(Math.atan2(-c.uy,c.ux))).multiply(R.makeScale(s*near,s*near,s*near));const i=b.pace?np++:nc++;for(const m of b.pace?paceBody:body)m.setMatrixAt(i,M)});
    crowd.end();for(const m of[...body,...paceBody]){m.count=body.includes(m)?nc:np;m.instanceMatrix.needsUpdate=true}}
  return{scene,place,get drawn(){return{dots:dots.visible,signs:signs.visible,n:dots.geometry.drawRange.count,people:crowd.n,doors:crowd.doors,cars:scene.visible?body[0].count+paceBody[0].count:0,stops:stops.visible?stops.geometry.drawRange.count:0,line:!!line,pick:pick.visible}}}}
// where a 3D bus stands: on the right-hand side of its street, so two going opposite ways pass side by side
function busCar(b,s){const a=b.rot*Math.PI/180,ux=Math.cos(a),uy=Math.sin(a),side=1.9*s;return[{x:b.shown[0]-uy*side,y:b.shown[1]+ux*side,ux,uy,l:BUS_LEN*s/2,w:1.3*s}]}
