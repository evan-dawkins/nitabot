
/* =====================================================================
   TRAINS — real reported positions decide WHERE (CTA's come from its signal system, not GPS);
   a report is already 15-45 s old when it arrives, so the marker moves on from it (setAhead, below): the 'L' at most
   to the next station, Metra along its own predicted stop times, and never longer than a report is good for. A train with
   no sure direction only glides between reports.
   Direction comes only from two real fixes or the agency's own next station.
   ===================================================================== */
const POLL=30000,STALE_AFTER=150000,DROP_AFTER=240000,FETCH_TIMEOUT=15000;
let trains=[],live=new Map(),clockOffset=0,lastOkAt=0,lastFeedAt=0,everLoaded=false,fails=0,inflight=false,nextPollAt=0,pollTimer=0,lastError="";
const serverNow=()=>Date.now()-clockOffset;
// distance along a route's track -> station index (2.5 = halfway between its 3rd and 4th stations)
function sAtD(r,d){const ds=r.ds,n=ds.length;if(d<=ds[0])return 0;if(d>=ds[n-1])return n-1;
  let i=1;while(i<n-1&&ds[i]<d)i++;return(i-1)+(d-ds[i-1])/((ds[i]-ds[i-1])||1)}
/* Where a reported position sits on its line: on the real track. Where the same spot is on the route more
   than once (the track into the Loop, a terminal loop), CTA's next station picks the pass: the one whose next
   stop it is. Without one: the branch and place we already know. */
function locate(L,lat,lon,prefRi,nextId,prevS){
  const g=geo(lat,lon);let best=null;
  L.routes.forEach((r,ri)=>{const A=r.anc,c=r.ac,pr=[];let mn=Infinity;
    for(let i=1;i<A.length;i++){const a=A[i-1],b=A[i],dx=b[0]-a[0],dy=b[1]-a[1],l2=dx*dx+dy*dy;
      const t=l2?Math.max(0,Math.min(1,((g[0]-a[0])*dx+(g[1]-a[1])*dy)/l2)):0;
      const d2=(a[0]+dx*t-g[0])**2+(a[1]+dy*t-g[1])**2;pr.push([d2,c[i-1]+t*(c[i]-c[i-1])]);if(d2<mn)mn=d2}
    const lim=(Math.sqrt(mn)+.6)**2,occ=[];                          // within ~20 m of the closest: the same physical spot
    if(nextId)r.ids.forEach((id,k)=>{if(id===nextId)occ.push(r.ds[k])});
    for(const[d2,d]of pr){if(d2>lim)continue;const s=sAtD(r,d);
      let score=Math.sqrt(d2)*3+(ri===prefRi?0:1.5);
      if(occ.length)score+=Math.min(...occ.map(x=>Math.abs(x-d)));
      else score+=1e3+(prevS!=null&&ri===prefRi?Math.abs(s-prevS)*5:0);
      if(!best||score<best.score)best={score,d:d2,ri,s}}});
  if(!best||best.d>MAX_MATCH_D2)return null;
  return best}
const DWELL=20000,VAVG=0.5,DWELL_MIN=3000;   // ms at a stop; top average speed between stops (map units/s, ~15 m/s); shortest stop worth showing
const easeIn=u=>u*u*(2-u),easeOut=u=>1-(1-u)*(1-u)*(1+u),easeBoth=u=>u*u*(3-2*u);
function trackD(r,s){const n=r.ds.length,c=Math.max(0,Math.min(n-1,s)),i=Math.min(n-2,Math.floor(c));return r.ds[i]+(r.ds[i+1]-r.ds[i])*(c-i)}
function glidePlan(t){
  const key=t.segFrom+","+t.segTo+","+t.segT0+","+t.segDur+","+t.ri;if(t.planKey===key)return t.plan;t.planKey=key;
  const a=t.segFrom,b=t.segTo,r=t.L.routes[t.ri],dir=b>a?1:-1,isStn=s=>Math.abs(s-Math.round(s))<.02;
  let stops=[];
  if(Math.abs(b-a)>1e-3)for(let k=dir>0?Math.floor(a+.02)+1:Math.ceil(a-.02)-1;dir>0?k<b-.02:k>b+.02;k+=dir)stops.push(k);   // stations strictly between
  const dist=Math.abs(trackD(r,b)-trackD(r,a)),spare=Math.max(0,t.segDur-dist/VAVG*1000);
  let end=isStn(b)&&Math.abs(b-a)>.02;                                  // CTA puts it at a station: it gets there, then waits
  if(t.L.sys==="metra"){stops=[];end=false}                              // Metra sends GPS, and express trains skip stops: no made-up stops
  const nS=stops.length+(end?1:0);let dw=nS?Math.min(DWELL,spare/nS):0;
  if(dw<DWELL_MIN){dw=0;stops=[];end=false}                             // no time to stop: it flows through
  const pts=[a,...stops,b],moveT=t.segDur-dw*(stops.length+(end?1:0)),legs=[];let tt=0;
  for(let i=1;i<pts.length;i++){const p0=pts[i-1],p1=pts[i],len=Math.abs(trackD(r,p1)-trackD(r,p0));
    const st0=i>1||isStn(p0),st1=i<pts.length-1||isStn(p1),dur=dist>0?moveT*len/dist:moveT/(pts.length-1);
    legs.push({s0:p0,s1:p1,t0:tt,dur,f:st0&&st1?easeBoth:st0?easeIn:st1?easeOut:u=>u});tt+=dur;
    if(i<pts.length-1||end){legs.push({s0:p1,s1:p1,t0:tt,dur:dw,stop:true});tt+=dw}}
  return t.plan=legs}
/* A report is 15 to 45 s old when it gets here, so the marker doesn't wait at it: it moves on from there at a pace its own
   data supports, to where the train should be by now. CTA: the pace that reaches its next station when CTA predicts,
   never past that station. Metra: the speed between its own last reports to its next stop, a wait there, then on to the
   stops after it at the times Metra predicts (expresses skip the rest). Never for longer than a report is good for (AHEAD,
   AHEAD_M), and not at all if CTA says it's delayed or it stands still between stations.
   The marker is driven there like a train (drive): it speeds up and brakes, and never backs up. */
const AHEAD=120000,EASE=15,PASS={cta:5,metra:15},STEP=.5,PLAN=360;                          // ms a report is good for: the next one often lands 70-100 s after it. Then seconds: to close a gap, the shortest stop (made while catching up), and a step of the plan (PLAN steps)
const TOP={cta:27,metra:35.3},ACC=1.2,LOST=1500,BEHIND=4000;                   // m/s (60 and 79 mph), m/s2; a marker LOST metres too far on, or BEHIND metres short, is put right at once
const MPU=()=>1000/GP.k;                                                    // metres in a map unit
function nextStopD(r,d,dir,id){let best=null,near=null;                       // how far along the route its next station is
  r.ds.forEach((x,k)=>{const f=(x-d)*dir;if(f<-.3)return;if(r.ids[k]===id&&(best==null||f<(best-d)*dir))best=x;if(f>.3&&(near==null||f<(near-d)*dir))near=x});
  return best??near}
function setAhead(t,v,now,fresh){const was=t.ahead,r=t.L.routes[t.ri],d=trackD(r,t.segTo),dir=t.dirSign,fix=t.acc.fix,metra=t.L.sys==="metra";t.ahead=null;
  const h=(t.reps||[]).filter(q=>q.ri===t.ri&&fix-q.fix<180000&&(!dir||(d-q.d)*dir>=-.5));t.reps=[...h,{ri:t.ri,fix,d}].slice(-6);
  if(mode==="sim"||!dir)return;                                              // no direction: it glides between reports
  const stop=nextStopD(r,d,dir,v.next_sta_id),room=stop==null?0:Math.max(0,(stop-d)*dir),last=h[h.length-1];let pace=0;
  if(!v.delayed||metra){const from=h.filter(q=>fix-q.fix<=75000)[0]||last,own=from&&fix>from.fix?Math.abs(d-from.d)/(fix-from.fix):0;
    const arr=+v.arrives_at,byTime=arr>fix+1000&&v.next_sta_id?room/(arr-fix):null;
    pace=metra?own:byTime??own;
    if(last&&Math.abs(d-last.d)*MPU()<30)pace=0;                               // the same spot twice: standing still
    pace=Math.min(pace,VMAX[t.L.sys]/MPU()/1000)}
  // the way ahead as [ms after the report, how far along the route in its own direction]: to the next stop, and for Metra on through its next few
  const y=d*dir,m=1/MPU(),way=[[0,y]],stops=[];let ta=pace?room/pace:1/0,at=y;
  if(!metra){for(const x of r.ds)if(x*dir<y+room+.3)stops.push(x*dir);way.push(pace?[ta,y+room]:[1e9,y])}
  else{const list=(v.ahead||[]).map(q=>{const k=r.ids.indexOf(q.id);return k<0?null:{y:r.ds[k]*dir,at:q.at-fix}}).filter(q=>q&&q.y>y-150*m);
    const run=x=>(x/m)/RUN*1000+30000;let go=0;                                // ms between two stops, with getting going and braking
    for(const q of list){stops.push(q.y);
      if(at===y){if(q.y<=y+30*m){way.push([DWELL_M/2,q.y]);go=DWELL_M/2;at=q.y;continue}
        if(!pace){if(!r.ds.some(x=>Math.abs(x*dir-y)<200*m))break;                 // standing between stations: it waits for news
          go=Math.max(0,q.at-run(q.y-y));way.push([go,y]);ta=go+run(q.y-y)}
        way.push([ta,q.y])}
      else{const leave=Math.max(go,q.at-run(q.y-at));way.push([leave,at]);ta=leave+run(q.y-at);way.push([ta,q.y])}
      at=q.y;go=ta+DWELL_M}
    if(way.length<2||!list.length)way.push(pace?[ta,y+room]:[1e9,y])}
  const age=Math.max(0,serverNow()-fix),a=t.ahead={dir,pace,way,age,for:metra?AHEAD_M:AHEAD,t0:now};
  a.stops=[...new Set([...(was&&was.dir===dir&&was.ri===t.ri&&metra?was.stops:[]),...stops])];a.ri=t.ri;   // a stop Metra has dropped from its list, that the marker hasn't reached yet, still counts
  const from=fresh?aheadY(a,0)*dir:trackD(r,t.segFrom);
  a.at=drive(a,from*dir,fresh?pace*1000:was&&was.dir===dir?speedOf(was,now):0,t.L.sys)}
const DWELL_M=60000,RUN=22,AHEAD_M=150000;                                   // Metra: ms at a stop, m/s between stops; it goes on until it would turn grey (STALE_AFTER)
function aheadY(a,e){const x=Math.min(a.for,a.age+e),w=a.way;let i=1;while(i<w.length-1&&w[i][0]<x)i++;   // where the train should be
  const p=w[i-1],q=w[i];return p[1]+(q[1]-p[1])*Math.max(0,Math.min(1,(x-p[0])/((q[0]-p[0])||1)))}
const planD=(a,now)=>{const x=Math.max(0,Math.min(PLAN-1.001,(now-a.t0)/1000/STEP)),i=Math.floor(x);return(a.at[i]+(a.at[i+1]-a.at[i])*(x-i))*a.dir};
const speedOf=(a,now)=>Math.max(0,(planD(a,now)-planD(a,now-250))*a.dir*4);  // map units a second
function drive(a,p,v,sys){const m=1/MPU(),out=[],acc=ACC*m,near=1*m;let hold=0;
  const gap=aheadY(a,0)-p;if(gap>BEHIND*m||gap<-LOST*m)p=aheadY(a,0);
  const stops=a.stops.filter(x=>x>p+20*m).sort((x,z)=>x-z);
  for(let i=0;i<PLAN;i++){out.push(p);
    const to=aheadY(a,i*STEP*1000),pace=(aheadY(a,(i+1)*STEP*1000)-to)/STEP;
    if(hold>0){hold-=STEP;continue}
    if(v===0&&to<=p+near&&pace<=0)continue;
    // gain closes the gap; to a train that's standing it brakes and stops, rather than creeping in
    const stop=stops.length?stops[0]:1/0,gain=(to-p)/EASE,want=Math.min(Math.max(pace*.4,pace+(pace<=0&&to>p?Math.max(gain,Math.sqrt(acc*(to-p))):gain),0),TOP[sys]*m,Math.sqrt(2*acc*Math.max(0,stop-p))+near);
    v=Math.max(v-2*acc*STEP,Math.min(v+acc*STEP,want));p+=v*STEP;
    if(p>=stop-near){p=stop;v=0;hold=PASS[sys];stops.shift()}}
  return out}
function curS(t,now){const e=now-t.segT0;t.dwell=false;
  if(t.ahead)return sAtD(t.L.routes[t.ri],planD(t.ahead,now));
  if(e>=t.segDur||Math.abs(t.segTo-t.segFrom)<1e-4)return t.segTo;if(e<=0)return t.segFrom;
  for(const l of glidePlan(t)){if(e<l.t0+l.dur||l===t.plan[t.plan.length-1]){if(l.stop){t.dwell=true;return l.s0}
      const u=l.dur>0?Math.max(0,Math.min(1,(e-l.t0)/l.dur)):1;return l.s0+(l.s1-l.s0)*l.f(u)}}
  return t.segTo}
function poseAt(r,s){const n=r.ds.length;s=Math.max(0,Math.min(n-1,s));
  const i=Math.min(n-2,Math.floor(s)),t=s-i,d=r.ds[i]+(r.ds[i+1]-r.ds[i])*t,p=alongOff(r,d);   // on its own colour in a bundle
  return{x:p[0],y:p[1],d,ang:angAt(r,segAt(r.ac,d))}}
// polyline along the track between two distances (for trails)
function trackPath(r,d0,d1){const lo=Math.max(0,Math.min(d0,d1)),hi=Math.min(r.ac[r.ac.length-1],Math.max(d0,d1));
  const pts=[alongOff(r,lo)];for(let i=1;i<r.ac.length-1;i++)if(r.ac[i]>lo&&r.ac[i]<hi)pts.push(r.off[i]);
  pts.push(alongOff(r,hi));return pts}
function makeTrainVisual(L){
  const g=el("g",{class:"train",tabindex:"0",role:"button"},trainParent(L));
  el("title",{},g);
  el("circle",{class:"glow",r:10,fill:L.color},g);
  el("circle",{class:"halo",r:16},g);
  el("circle",{class:"ring",r:7,stroke:L.color},g);
  const inner=el("g",{},g);
  el("path",{class:"case a",d:"M12.5,0 L-7,8 L-3.2,0 L-7,-8 Z"},inner);                  // a band in the land colour, so the train lifts off its own line
  const arrow=el("path",{class:"body arrow",d:"M12.5,0 L-7,8 L-3.2,0 L-7,-8 Z",fill:L.color},inner);
  const METRA=L.sys==="metra";
  el("circle",{class:"case d",r:6.2},g);
  const dot=el("circle",{class:"body",r:6.2,fill:L.color},g);
  el("circle",{class:"hit",r:18},g);
  /* the new trains (badges): a round sign for the 'L', a plate for Metra, in the line's colour with a point that shows the way.
     Close in, the 3D train rides on the track (glmap.js) and its sign fades away. */
  const badge=el("g",{class:"badge"},g),w=METRA?L.code.length*5.7+9:20,h=METRA?16:20,plate=[w/2,h/2];
  el("circle",{class:"hit",r:18},badge);el("circle",{class:"halo",r:Math.max(16,w/2+5)},badge);
  const nose=el("path",{class:"body nose",d:"M8.5,0L.5,5.2L.5,-5.2Z",fill:L.color},badge);
  for(const c of["case","body"])el("rect",{class:c,x:-w/2,y:-h/2,width:w,height:h,rx:METRA?4:10,fill:L.color},badge);
  el("text",{class:"code",y:.5,"text-anchor":"middle","dominant-baseline":"central",fill:inkOn(L.color),"font-size":METRA?10:12.5},badge).textContent=METRA?L.code:SIGN[L.key];
  el("circle",{class:"latedot",cx:w/2,cy:-h/2,r:4},g);                                  // shows only when the agency says it's late; outside the sign, so it stays over the 3D train
  // trail: a soft band in the line's colour with a bright core, both fading out behind the train
  const tg=el("g",{class:"trail"},trailParent(L)),uid="tr"+(++trailUid);
  const mkGrad=(id,col,a)=>{const gr=el("linearGradient",{id,gradientUnits:"userSpaceOnUse"},tg);
    el("stop",{offset:0,style:`stop-color:${col};stop-opacity:0`},gr);el("stop",{offset:1,style:`stop-color:${col};stop-opacity:${a}`},gr);return gr};
  const gh=mkGrad(uid+"h",L.color,.8),gc=mkGrad(uid+"c","#FFFFFF",.95);
  const band=el("path",{class:"tband",stroke:`url(#${uid}h)`},tg),core=el("path",{class:"tcore",stroke:`url(#${uid}c)`},tg);
  return{g,inner,arrow,dot,badge,nose,plate,trail:{g:tg,band,core,grads:[gh,gc]},hist:[],histRi:-1}}
let trailUid=0;
const SIGN={red:"R",blue:"Bl",brn:"Br",g:"G",org:"O",pink:"Pk",p:"Pu",y:"Y"};   // so no two lines rely on colour alone
const TRAIL_MS=90000,TRAIL_MAX_PX=150;
function drawTrail(t,r,p,now,k){
  // the trail is where the marker has actually been drawn over the last ~24 s, capped in length;
  // it shrinks away while a train sits still and never extends ahead of the train
  if(t.histRi!==t.ri){t.hist=[];t.histRi=t.ri}
  const h=t.hist;if(!h.length||now-h[h.length-1][0]>200)h.push([now,p.d]);
  while(h.length>1&&now-h[0][0]>TRAIL_MS)h.shift();
  const T=t.trail;
  let d0=h[0][1],diff=p.d-d0;const cap=TRAIL_MAX_PX*k;
  if(Math.abs(diff)>cap){d0=p.d-Math.sign(diff)*cap;diff=p.d-d0}
  if(Math.abs(diff)<3*k||t.stale){if(T.g.style.display!=="none")T.g.style.display="none";T.key="";T.d0=null;return}
  if(glOn){T.key="gl";T.d0=d0;return}                                      // the new map draws it (glmap.js)
  if(T.g.style.display)T.g.style.display="";
  const tk=d0.toFixed(2)+"|"+p.d.toFixed(2)+"|"+t.ri;if(tk===T.key)return;T.key=tk;      // nothing moved: skip the redraw
  const pts=trackPath(r,d0,p.d),dStr="M"+pts.map(q=>q[0].toFixed(2)+","+q[1].toFixed(2)).join("L");
  T.band.setAttribute("d",dStr);T.core.setAttribute("d",dStr);
  const tail=alongOff(r,d0);
  for(const gr of T.grads){gr.setAttribute("x1",tail[0].toFixed(2));gr.setAttribute("y1",tail[1].toFixed(2));
    gr.setAttribute("x2",p.x.toFixed(2));gr.setAttribute("y2",p.y.toFixed(2))}
}
function applyTrainClass(t){const d=!!focusKey&&t.L.key!==focusKey;t.g.classList.toggle("dim",d);t.trail.g.classList.toggle("dim",d)}
function pingTrain(t){t.g.classList.remove("ping");clearTimeout(t.pingTO);
  requestAnimationFrame(()=>{if(!t.gone){t.g.classList.add("ping");t.pingTO=setTimeout(()=>t.g.classList.remove("ping"),1450)}})}
function removeTrain(t,fade){
  t.gone=true;clearTimeout(t.pingTO);live.delete(t.id);trains=trains.filter(x=>x!==t);
  if(selected===t)closeCard();
  if(fade){t.g.classList.add("bye");t.trail.g.classList.add("bye");setTimeout(()=>{t.g.remove();t.trail.g.remove()},900)}
  else{t.g.remove();t.trail.g.remove()}}
function trainNo(x){x=String(x??"").trim();return/^\d{1,5}$/.test(x)?x:""}
function runLabel(v){if(v.sim)return{sim:true,no:String(v.run)};return{no:trainNo(v.run)}}
// CTA says which station each train is heading to next. On its route that gives the direction from the very
// first fix (s counts stations along the route): toward a higher index = +1, lower = -1.
function nextDir(r,s,nextId){if(!nextId)return 0;let best=null;
  r.ids.forEach((id,k)=>{if(id===nextId&&(best==null||Math.abs(k-s)<Math.abs(best-s)))best=k});
  if(best==null||Math.abs(best-s)>3)return 0;
  return best>s+.02?1:best<s-.02?-1:0}
/* ---- position integrity ----
   Each train keeps three things apart:
     t.raw  the latest report exactly as it came in (source lat/lon and timestamp; never rewritten)
     t.acc  the last report NITABot trusts: the marker only ever glides between trusted reports
     t.pend a report that disagrees with the trusted one, held back until the next report settles it
   A report is held back when it would mean an impossible trip from the trusted one (further than the train could
   go in the time between them), a hop to another branch with neither report on shared track, or (as before) a
   step backwards. The next report decides: if it agrees with the trusted position the odd one was a blip
   (dropped); if it carries on from the held one, the move was real and is accepted. Time alone never accepts it.
   Thresholds (why these numbers):
     VMAX   fastest a train runs: the L tops out near 55-70 mph (31 m/s); Metra at 79 mph (35 m/s, +margin)
     SLACK  CTA positions come from its signal system and are placed by CTA's own predictions, so they can sit a
            block or two ahead (a few hundred metres; the back-and-forth measured in Oct 2026 was 1-3% of moves).
            Metra's is real GPS, refreshed about every 30 s.
   A train whose position can't be confirmed goes grey after 2.5 minutes (STALE_AFTER, from the trusted report's
   own time) and is hidden after 5 (HIDE_UNRESOLVED); it comes back the moment a report is confirmed. */
const VMAX={cta:31,metra:37},SLACK={cta:700,metra:450},HIDE_UNRESOLVED=300000,ONTRACK2=(60/33.3)**2;
const POSDIAG={accepted:0,held:0,blips:0,confirmed:0,replaced:0,old:0,dup:0,offtrack:0,events:[]};
function pdLog(t,what,o){POSDIAG.events.push({at:Date.now(),id:t?t.id:"",what,lat:o&&o.lat,lon:o&&o.lon,fix:o&&o.fix});
  if(POSDIAG.events.length>200)POSDIAG.events.shift();if(t){(t.log||(t.log=[])).push(what);if(t.log.length>8)t.log.shift()}}
function mDist(a,b){const dy=(a.lat-b.lat)*110540,dx=(a.lon-b.lon)*111320*Math.cos(a.lat*Math.PI/180);return Math.hypot(dx,dy)}
// could the train get from report a to report b in the time between them?
function reachable(L,a,b){const dt=Math.max(0,(b.fix-a.fix)/1000);return mDist(a,b)<=VMAX[L.sys]*dt+SLACK[L.sys]}
function nearRoute(r,lat,lon){const g=geo(lat,lon),A=r.anc;let mn=Infinity;
  for(let i=1;i<A.length;i++){const a=A[i-1],b=A[i],dx=b[0]-a[0],dy=b[1]-a[1],l2=dx*dx+dy*dy,t=l2?Math.max(0,Math.min(1,((g[0]-a[0])*dx+(g[1]-a[1])*dy)/l2)):0;
    mn=Math.min(mn,(a[0]+dx*t-g[0])**2+(a[1]+dy*t-g[1])**2)}return mn<ONTRACK2}
// a change of branch is believable when either report sits on track both branches use
function branchOk(L,a,b){if(a.ri===b.ri)return true;return nearRoute(L.routes[b.ri],a.lat,a.lon)||nearRoute(L.routes[a.ri],b.lat,b.lon)}
function suspicious(L,a,b){if(!reachable(L,a,b))return"jump";if(!branchOk(L,a,b))return"branch";return""}
const atStop=(v,lat,lon)=>{const q=STOPS[v.next_sta_id];return!!q&&mDist({lat,lon},q)<150};
// data.lines: line api name -> reports shaped like CTA's (Metra's are turned into this shape by systems/metra/feed.js)
function ingest(data,keys=CTA_ORDER){
  const ml=data.lines||{};const seenAll=new Set();let bad=0;
  for(const key of keys){const L=LINES[key],vs=Array.isArray(ml[L.api])?ml[L.api]:[];
    for(const v of vs){
      if(!v||(v.uid==null&&(v.run==null||v.run===""))){bad++;continue}
      const id=key+":"+(v.uid??v.run);if(seenAll.has(id))continue;         // CTA: run numbers are unique within a line; Metra: vehicle id
      const lat=+v.lat,lon=+v.lon;
      if(!isFinite(lat)||!isFinite(lon)||lat===0||lon===0){bad++;continue}
      let fix=+v.predicted_at;fix=isFinite(fix)&&fix>0?(fix<1e12?fix*1000:fix):serverNow();
      let t=live.get(id);
      const loc=locate(L,lat,lon,t?t.ri:null,v.next_sta_id,t?t.lastObsS:null);
      if(!loc){bad++;POSDIAG.offtrack++;if(t)pdLog(t,"off track",{lat,lon,fix});continue}   // fix isn't on this line (yard, bad data): doesn't count as seen, so a parked train leaves the map
      seenAll.add(id);
      const obs={lat,lon,fix,ri:loc.ri,s:loc.s,next:v.next_sta_id||""};
      const hint=nextDir(L.routes[loc.ri],loc.s,v.next_sta_id);
      const now=performance.now();
      if(!t){
        const vis=makeTrainVisual(L),p=poseAt(L.routes[loc.ri],loc.s);
        if(!reduceMotion()){for(const q of[vis.g,vis.trail.g])q.classList.add("born","grow");
          requestAnimationFrame(()=>requestAnimationFrame(()=>{for(const q of[vis.g,vis.trail.g])q.classList.remove("born");
            setTimeout(()=>{for(const q of[vis.g,vis.trail.g])q.classList.remove("grow")},700)}))}
        t={id,L,ri:loc.ri,segFrom:loc.s,segTo:loc.s,segT0:now,segDur:1,lastObsS:loc.s,dirSign:hint,
           updated:fix,lastSeen:Date.now(),stale:false,shown:[p.x,p.y],ang:0,a11y:"",raw:obs,acc:obs,pend:null,held:false,...vis};
        t.run=runLabel(v);t.cta=v;POSDIAG.accepted++;setAhead(t,v,now,true);              // a new train starts where it should be by now
        bindTrain(t);applyTrainClass(t);trains.push(t);live.set(id,t);
        continue}
      t.run=runLabel(v);t.lastSeen=Date.now();t.raw=obs;
      // older than what we trust, or the same report again: nothing new
      if(fix<t.acc.fix){POSDIAG.old++;pdLog(t,"older than trusted",obs);continue}
      if(fix===t.acc.fix){if(mDist(obs,t.acc)>1){POSDIAG.dup++;pdLog(t,"same time, other place",obs)}t.cta=v;continue}
      if(t.pend&&fix<=t.pend.fix)continue;                                  // a repeat of the report being checked
      // CTA now and then lists a train at its next station while it's still minutes away, and back on its track a report later.
      // Its arrivals are whole minutes, never under one, so "one minute" can be a train pulling in: only two or more count. Two minutes of this and it's believed
      if(L.sys==="cta"&&+v.arrives_at-fix>90000&&fix-t.updated<120000&&atStop(v,lat,lon)&&mDist(obs,t.acc)>600){POSDIAG.early=(POSDIAG.early||0)+1;pdLog(t,"at its next station early",obs);continue}
      let why=suspicious(L,t.acc,obs),corroborated=false;
      if(why){
        if(t.pend&&!suspicious(L,t.pend,obs)){corroborated=true;POSDIAG.confirmed++;pdLog(t,"confirmed "+t.pend.why,obs)}   // it carries on from the held report: real
        else{if(t.pend){POSDIAG.replaced++;pdLog(t,"held report contradicted",obs)}else{POSDIAG.held++;pdLog(t,"held: "+why,obs)}
          t.pend={...obs,why};t.held=true;continue}                        // hold the marker where it was trusted
      }else if(t.pend){POSDIAG.blips++;pdLog(t,"dropped a blip ("+t.pend.why+")",t.pend)}
      t.pend=null;t.held=false;t.cta=v;
      const moved=Math.abs(loc.s-t.lastObsS)>0.02||loc.ri!==t.ri;
      // CTA now and then puts a train a few hundred metres back, then forward again (1-3% of moves, measured
      // Oct 2026; often after placing it at its next station early). A train goes backwards on the map only if CTA
      // keeps saying so for 3 reports in a row (about a minute and a half), or turns it around.
      const exp=hint||t.dirSign;
      if(!corroborated&&moved&&loc.ri===t.ri&&exp&&(loc.s-t.lastObsS)*exp<-0.08){t.backN=(t.backN||0)+1;if(t.backN<3){pdLog(t,"held: step back",obs);continue}}
      t.backN=0;
      const gap=Math.max(5000,Math.min(75000,fix-t.acc.fix));
      const cs=curS(t,now);
      if(corroborated&&!reachable(L,t.acc,obs)){
        // a confirmed jump: put it there, without drawing a trip along track nobody saw it take
        t.ri=loc.ri;t.segFrom=loc.s;t.hist=[];t.dirSign=hint;
      }else if(loc.ri===t.ri){
        const dl=loc.s-t.lastObsS;if(Math.abs(dl)>0.03)t.dirSign=dl<0?-1:1;
        // a jump of more than a few stations isn't a train moving along the line (e.g. finishing a lap of the
        // Loop and heading back out): place it there, don't draw a path we don't know
        t.segFrom=Math.abs(loc.s-cs)>4?loc.s:cs;
      }else{
        // branch change: positions are comparable only while one of them is on the shared stretch
        const P=sharedPrefix(L,t.ri,loc.ri);
        if(Math.min(t.lastObsS,loc.s)<=P){const dl=loc.s-t.lastObsS;if(Math.abs(dl)>0.03)t.dirSign=dl<0?-1:1}else t.dirSign=0;
        t.segFrom=cs<=P?cs:loc.s;t.ri=loc.ri;
      }
      t.lastObsS=loc.s;t.segTo=loc.s;t.segT0=now;t.segDur=gap;t.updated=fix;t.acc=obs;POSDIAG.accepted++;
      if(moved)pingTrain(t);
      if(hint)t.dirSign=hint;                                               // CTA's own next station settles the direction
      setAhead(t,v,now);
    }
  }
  for(const t of[...trains])if(keys.includes(t.L.key)&&!seenAll.has(t.id)&&Date.now()-t.lastSeen>DROP_AFTER)removeTrain(t,true);
  return bad}
// what the map may say about a train's position right now
function posState(t){if(t.held&&serverNow()-t.updated>HIDE_UNRESOLVED)return"hidden";if(t.stale)return t.held?"held-stale":"stale";return t.held?"held":"ok"}
function posDiag(){const by={};for(const t of trains){const k=posState(t);by[k]=(by[k]||0)+1}
  return{...POSDIAG,events:POSDIAG.events.slice(-40),now:by,trains:trains.filter(t=>t.held||t.stale).map(t=>({id:t.id,state:posState(t),
    trusted:t.acc,raw:t.raw,held:t.pend,age_s:Math.round((serverNow()-t.updated)/1000),log:t.log||[]}))}}
async function poll(){
  clearTimeout(pollTimer);
  if(inflight)return;
  if(document.hidden&&mode==="live"&&!bgVoice()){nextPollAt=Date.now()+POLL;pollTimer=setTimeout(poll,POLL);return}   // tab in the background: don't ask (it catches up the moment you look), unless check-ins are talking
  inflight=true;refreshStatus();const pollT0=performance.now();
  const ac=new AbortController(),to=setTimeout(()=>ac.abort(),FETCH_TIMEOUT);
  try{
    const resp=await fetch(WORKER_URL+"/cta/positions",{cache:"no-store",signal:ac.signal});
    let data=null;try{data=await resp.json()}catch(_){}
    if(!data||typeof data!=="object")throw new Error(resp.ok?"NITABot's data server sent something it couldn't read":"NITABot's data server had a problem (error "+resp.status+")");
    if(data.error)throw new Error("CTA's feed returned an error: "+data.error);
    if(!resp.ok)throw new Error("NITABot's data server had a problem (error "+resp.status+")");
    let fa=+data.fetched_at;if(isFinite(fa)&&fa>0){if(fa<1e12)fa*=1000;clockOffset=Date.now()-fa;lastFeedAt=fa}else{clockOffset=0;lastFeedAt=Date.now()}
    if(mode==="sim"){liveBack=true}                 // live works again: offer to switch, don't mix it with simulated trains
    else{ingest(data);everLoaded=true}
    sonarPing();
    if(fails&&alertsErr)pollAlerts();                // the relay is back: fetch alerts now instead of in up to 2 minutes
    fails=0;lastOkAt=Date.now();lastError="";
  }catch(e){fails++;lastError=e&&e.name==="AbortError"?"The data took too long to arrive":(e&&e.message)||"Couldn't connect"}
  finally{clearTimeout(to);inflight=false;radarLanded(pollT0);const wait=fails?Math.min(POLL,10000*fails):POLL;   // after a miss, try again sooner
    nextPollAt=Date.now()+wait;pollTimer=setTimeout(poll,wait);refreshStatus()}
}
// service alerts come from CTA's Customer Alerts feed (through the Worker), checked every 2 minutes
let alertTimer=0,alertsAt=0;
async function pollAlerts(){clearTimeout(alertTimer);
  if(document.hidden){alertTimer=setTimeout(pollAlerts,120000);return}
  alertsAt=Date.now();
  try{const r=await fetch(WORKER_URL+"/cta/alerts",{cache:"no-store",signal:AbortSignal.timeout(FETCH_TIMEOUT)});let d=null;try{d=await r.json()}catch(_){}
    if(d&&Array.isArray(d.alerts))takeAlerts({alerts:d.alerts});else takeAlerts({alerts_error:(d&&d.error)||"No answer"})}
  catch(e){takeAlerts({alerts_error:(e&&e.message)||"Network error"})}
  alertTimer=setTimeout(pollAlerts,120000)}
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&Date.now()-alertsAt>120000)pollAlerts()});
/* ---- simulated mode: only on request, always labelled, never mixed with live data ----
   Fake trains are fed through the same pipeline as real reports (so they move the same way),
   every 8 s, at a sped-up pace so there's something to watch. */
let mode="live",liveBack=false,simTimer=0,simTrains=[];
