
/* =====================================================================
   TRAIN OF THE MOMENT (screensaver)
   After 2 minutes with no input (20 seconds on a phone), the camera picks a live train, swings in behind it (the map turns
   so the train points up the screen, and tilts back in 3D), rides along for about a minute, then
   pulls back to the whole map and rests before picking another. Any mouse move, touch, scroll or
   key brings the normal map straight back. Only trains with a known direction and fresh GPS are
   picked, so the camera never guesses. Tilt is skipped on small computers, and on phones showing the simple map; the
   whole thing is off with reduced motion.
   ===================================================================== */
const ROT={a:0,cx:0,cy:0};                 // world turn (radians) around a pivot; the label layout uses it too
function rotPt(p){if(!ROT.a)return p;const c=Math.cos(ROT.a),s=Math.sin(ROT.a),dx=p[0]-ROT.cx,dy=p[1]-ROT.cy;return[ROT.cx+dx*c-dy*s,ROT.cy+dx*s+dy*c]}
/* Where a map point is on screen: [x, y, size], size being how much the tilt enlarges things there. PITCH is the new map's
   real tilt (the old map tilts the whole stage with CSS instead). The same camera as MapLibre's: 1.5 screen heights away. */
let PITCH=0;
function scr(p){const q=rotPt(p),W=cw(),H=ch(),k=W/vb.w,x=(q[0]-vb.x)*k,y=(q[1]-vb.y)*k;if(!PITCH)return[x,y,1];
  const D=1.5*H,z=D-(y-H/2)*Math.sin(PITCH);if(z<D*.1)return[-1e4,-1e4,1];const s=D/z;                    // behind the camera
  return[W/2+(x-W/2)*s,H/2+(y-H/2)*Math.cos(PITCH)*s,s]}
const turned=()=>glOn&&!!(ROT.a||PITCH);
// the same in the map's own units, for things drawn inside #map: while the new map turns, they're placed one by one and stand upright
function seen(p){if(!turned())return[p[0],p[1],1];const q=scr(p),k=vb.w/cw();return[vb.x+q[0]*k,vb.y+q[1]*k,q[2]]}
const CH={IDLE:120000,IN:3200,RIDE:50000,OUT:2800,REST:25000,EXIT:550},PHONE_IDLE=20000,isTouch=()=>matchMedia("(pointer:coarse)").matches;let wakeLock=null;function wakeOn(){if(wakeLock||!navigator.wakeLock||!isTouch())return;wakeLock="wait";navigator.wakeLock.request("screen").then(l=>{if(chase&&wakeLock==="wait")wakeLock=l;else l.release()}).catch(()=>{wakeLock=null})}function wakeOff(){const l=wakeLock;wakeLock=null;if(l&&l!=="wait")l.release().catch(()=>{})}   // phones lock themselves within a minute: start sooner, and keep the screen on while it rides
let chase=null,chaseLast=null,chaseTilt=0,worldRotKey="";
const horizon=$("horizon");
const canTilt=()=>isNarrow()?glOn:(navigator.hardwareConcurrency||8)>4;   // iPhones report few cores whatever they can do; the new map drops pixels if one can't keep up
const easeIO=k=>k<.5?4*k*k*k:1-Math.pow(-2*k+2,3)/2;
const angDiff=(a,b)=>{let d=(b-a)%(2*Math.PI);if(d>Math.PI)d-=2*Math.PI;if(d<-Math.PI)d+=2*Math.PI;return d};
/* The new map's ride: low, behind the train and to one side. It swings in to FAR across, then eases down to NEAR (a little
   further off over the photos, which go soft any closer), the train just below the middle. Where it can't tilt it stays flat
   and straight behind, closer in on a phone so the 3D train shows. Kilometres; angles in radians. */
const RIDE={SIDE:38*Math.PI/180,PITCH:60*Math.PI/180,FAR:6,NEAR:2.1,PHOTO:3,PHONE:1,EASE:9000};
const swoop=()=>chase.manual?.6:1;                                    // you pressed Follow: get there sooner than a ride that starts by itself
const lowRide=()=>glOn&&!!chase&&!!chase.goTilt;
function rideWidth(){const near=(mapBg==="satellite"?RIDE.PHOTO:RIDE.NEAR)*(chase&&chase.t&&chase.t.bus?!tour?.7:mapBg==="satellite"?.4:.3:1)*(tour?.72:1);if(!lowRide())return(isNarrow()&&!sideSheet()?RIDE.PHONE:near)*GP.k;
  const q=isNarrow()?Math.max(.36,cw()/1440):1;                          // a phone sees a narrower slice, so trains are as big as on a computer
  const g=easeIO(Math.max(0,Math.min(1,(performance.now()-chase.start-CH.IN*swoop()*.6)/(RIDE.EASE*swoop()))));return Math.exp(Math.log(RIDE.FAR)+(Math.log(near)-Math.log(RIDE.FAR))*g)*q*GP.k}
// the new map's glides zoom at an even pace (each moment the same share closer), on the same straight path
const glide=(a,b,k)=>{const q=b.w/a.w;return lerpVB(a,b,glOn&&Math.abs(q-1)>.01?(1-Math.pow(q,k))/(1-q):k)};
const lerpVB=(a,b,k)=>({x:a.x+(b.x-a.x)*k,y:a.y+(b.y-a.y)*k,w:a.w+(b.w-a.w)*k,h:a.h+(b.h-a.h)*k});
function chaseOk(t){return t&&!t.gone&&!t.stale&&!t.held&&!t.hidden&&t.dirSign!==0&&t.rot!=null&&(t.bus||!focusKey||t.L.key===focusKey)}
const onTheMove=t=>t.bus?metres(t.from,t.to)>60:t.ahead?t.ahead.pace>0||t.reps.length<2:Math.abs(t.segTo-t.segFrom)>.05;
function pickChaseTrain(){const c=trains.filter(chaseOk);if(!c.length)return null;
  const moving=c.filter(onTheMove),pool=(moving.length?moving:c).filter(t=>t!==chaseLast||c.length===1);
  return pool[Math.floor(Math.random()*pool.length)]}
const headingOf=t=>-Math.PI/2-t.rot*Math.PI/180;                     // the world turn that points this train up the screen
// a heading along the map (radians) -> how it points on screen (degrees), with the ride's turn and tilt
const seenAng=a=>{if(turned())a=Math.atan2(Math.sin(a+ROT.a)*Math.cos(PITCH),Math.cos(a+ROT.a));return a*180/Math.PI};
// a station stands where its spot on the turned map is; on the flat map it's drawn in place
function standUp(g,p,turn){let tf="";if(turned()){const q=seen(p);
    if(q[0]<vb.x-vb.w*.1||q[0]>vb.x+vb.w*1.1||q[1]<vb.y-vb.h*.1||q[1]>vb.y+vb.h*1.1){if(g.st!=="off"){g.st="off";g.style.display="none"}return}
    tf=`translate(${q[0].toFixed(2)} ${q[1].toFixed(2)})${turn?` rotate(${(ROT.a*180/Math.PI).toFixed(1)})`:""} scale(${q[2].toFixed(3)}) translate(${(-p[0]).toFixed(2)} ${(-p[1]).toFixed(2)})`}
  if(g.st===tf)return;if(g.st==="off")g.style.display="";g.st=tf;tf?g.setAttribute("transform",tf):g.removeAttribute("transform")}
let stood=false;
function placeStations(){const on=turned();if(!on&&!stood)return;stood=on;
  for(const rec of STATIONS)standUp(rec.g,rec.xy,true);
  for(const x of XLINKS){const a=seen(x.a.xy),b=seen(x.b.xy),d=`M${a[0].toFixed(2)},${a[1].toFixed(2)}L${b[0].toFixed(2)},${b[1].toFixed(2)}`;x.c.setAttribute("d",d);x.i.setAttribute("d",d)}}
// the same, but from where the track goes over the next stretch (about a quarter of the screen ahead), so the
// camera starts round a bend smoothly and ignores small kinks
function chaseHeading(t,now){const r=t.L.routes[t.ri];if(t.bus&&!(r&&t.pose))return angDiff(0,headingOf(t));const p=t.ats||t.bus?t.pose:poseAt(r,curS(t,now)),L=(chase&&chase.fly?chase.fly.w1:vb.w)*.22,tot=r.ac[r.ac.length-1];
  const d1=Math.max(0,Math.min(tot,p.d+t.dirSign*L)),d0=Math.max(0,Math.min(tot,p.d-t.dirSign*L*.25));
  if(!(Math.abs(d1-d0)>L*.3))return headingOf(t);
  const a=along(r.anc,r.ac,d0),b=along(r.anc,r.ac,d1);return angDiff(0,-Math.PI/2-Math.atan2(b[1]-a[1],b[0]-a[0]))}   // the short way round
function rideVB(t,dt=1){const W=cw(),H=ch(),w=Math.max(MIN_W,Math.min(maxW(),(glOn?rideWidth():Math.max(MIN_W*3,FIT_W*.24))*(chase&&chase.zf||1))),h=w*H/W,k=w/W;let sx=W/2,sy=lowRide()?H/2+W*.05:H*.62;   // wide enough to keep the neighbouring stations and streets in view
  if(isNarrow()){const I=uiInsets(),box=spopRec?spop:card,full=box.classList.contains("on")&&!box.classList.contains("slim");   // phone: keep the train in the open map, clear of its card
    if(lowRide()){const side=full&&sideSheet(),X=side?(cardSize()[0]+16+W)/2:W/2,D=1.5*H,
        v=(full&&!side?Math.min(H/2,(I.top+H-66-cardSize()[1])/2):H/2)+W*.05-H/2,u=v*D/(Math.cos(RIDE.PITCH)*D+v*Math.sin(RIDE.PITCH)),e=1-Math.exp(-dt*5);   // where on the flat map lands there once tilted
      const at=chase.at||(chase.at=[X,H/2+u]);at[0]+=(X-at[0])*e;at[1]+=(H/2+u-at[1])*e;[sx,sy]=at}   // glides when the card opens or folds
    else if(sideSheet()){const cwid=(cardSize()[0]||Math.min(340,W*.46))+16;sx=cwid+(W-cwid)/2;sy=I.top+(H-I.top-I.bot)*.58}
    else{const sh=card.classList.contains("on")&&cardSize()[1]||220,bot=66+sh;sy=I.top+Math.max(40,H-I.top-bot)*.62}}
  return{x:t.shown[0]-sx*k,y:t.shown[1]-sy*k,w,h}}
function chaseBusy(){return introOpen||welcomeOpen||(selected&&!(chase&&(chase.card||chase.manual)&&selected===chase.t))||(spopRec&&!(chase&&chase.manual&&spopRec.t===chase.t))||document.body.classList.contains("boardsheet")}
function startRide(now){const t=pickChaseTrain();if(!t){chase={phase:"rest",t0:now};return}wakeOn();
  chaseLast=t;camAnim=null;following=null;ciPrep(t);nextStops(t,3);          // asks for its stops now, so they're there when the caption appears
  chase={phase:"in",t0:now,start:now,t,home:chase&&chase.home||fitAll(),from:{...vb},a:0,tilt:0,goTilt:canTilt()};
  document.body.classList.add("chasing")}
const ridden=()=>selected||spopRec&&spopRec.t;                           // the train whose card is open (an airport train's or a bus's is the station card)
const redrawCard=()=>{renderCard();renderStationPop()};
// Follow on a train's card: the same ride-along view, for that train, until you close its card
function rideAlong(t){
  cardOpen=false;if(reduceMotion()){following=t;redrawCard();return}                  // no motion: just keep it centred, flat
  const now=performance.now(),home=t.ats?t.home():chase&&chase.home||fitAll();
  if(chase){hideChaseCard();ROT.a=0;setTilt(0)}
  camAnim=null;following=null;
  chase={phase:"in",t0:now,start:now,t,manual:true,home:chaseTilt||t.ats?home:fitAll(),from:{...vb},a:0,tilt:0,goTilt:canTilt()};
  document.body.classList.add("chasing");redrawCard()}
const riding=t=>!!(chase&&chase.manual&&chase.t===t&&(chase.phase==="in"||chase.phase==="ride"));
function endChase(now,quick){endTour();if(!chase||chase.phase==="exit"||chase.phase==="out"&&!quick)return;
  if(quick)ciStop();else if(!chase.manual&&chase.phase==="ride")ciSay("end",chase.t);
  if(chase.phase==="rest"&&quick){finishChase();return}
  hideChaseCard();
  chase={...chase,phase:quick?"exit":"out",t0:now,from:{...vb},fromA:ROT.a,fromTilt:chaseTilt}}
// the train of the moment is introduced by a slim caption, not the rider's data card; "Details" opens the full card
const ridecap=$("ridecap");
function showChaseCard(t){if(selected&&selected!==t)return;                     // you picked a train yourself: leave it alone
  chase.cap=true;ridecap.classList.toggle("float",!!tour);if(!tour)ridecap.style.transform="";if(t.g)t.g.classList.add("sel");renderRideCap(t);ridecap.classList.add("on");labelsDirty=true}
function renderRideCap(t){const v=t.cta||{},no=t.bus?"":trainLabel(t),n=isNarrow()?2:3;
  const stops=t.bus?(stopsLeft(t).stops||[]).filter(s=>busDue(s.t)).slice(0,n).map(s=>({name:s.name,away:busMins(s.t)})):nextStops(t,n).filter(x=>x.away),next=document.createElement("div");
  next.innerHTML=`<div class="rc-m"><div class="rc-l"><span class="rc-k">${tour?chase.fly?"Flying to":"Riding along":"Train of the moment"}</span>${t.bus?`${busBadge(t)}<span class="rc-t">${busOf(t)} bus${t.dest?` <b>to ${esc(t.dest)}</b>`:""}`:`${bullet(t.L.key)}<span class="rc-t">${no?esc(no):esc(t.L.name)}${v.dest?` <b>to ${esc(v.dest)}</b>`:""}`}</span></div>`
    +(stops.length?`<div class="rc-n" aria-live="off"><span class="rc-k">Next stops</span>${stops.map(x=>`<span class="rc-s"><span>${esc(x.name)}</span> <b>${x.away}</b></span>`).join("")}</div>`:"")+`</div>`
    +(tour?`<button class="rc-x rc-q" title="Stop exploring (Esc)">Exit</button>`:`<button class="rc-d">Details</button><button class="rc-x" aria-label="Stop riding along">×</button>`);
  patch(ridecap,next)}                                                    // redrawn every second: the buttons keep their focus
function openRideCard(){if(!chase||!chase.t)return;const t=chase.t;hideRideCap(false);
  selected=t;t.g.classList.add("sel");card.classList.add("on");if(isNarrow())document.body.classList.add("sheet");
  chase.card=true;renderCard();placeCard();labelsDirty=true}
function hideRideCap(unsel){if(!chase||!chase.cap)return;chase.cap=false;ridecap.classList.remove("on");if(unsel&&chase.t&&chase.t.g&&selected!==chase.t)chase.t.g.classList.remove("sel")}
/* In Explore the caption floats just above the train or bus and points at it, a little to the left so the way ahead stays in
   view. On the flight there (nothing to point at yet), or with no room above, it waits at the bottom of the screen. */
let capUp=0,capAt=null;                                                  // how far up it is (0 to 1), and where it last pointed
const capBox=[0,0,0],capSee=new ResizeObserver(()=>{const top=document.querySelector(".top").getBoundingClientRect().bottom-stage.getBoundingClientRect().top;   // measured when it changes: every frame made rides choppy
  capBox.splice(0,3,ridecap.offsetWidth,ridecap.offsetHeight,top)});capSee.observe(ridecap);capSee.observe(document.querySelector(".top"));
function placeRideCap(now,dt){if(!tour||!chase||!chase.cap)return;
  const t=chase.t,W=cw(),H=ch(),[w,h,bar]=capBox,c=t.in3d&&t.cars&&t.cars[0];
  const q=scr(c?[c.x,c.y]:t.shown),roof=c?c.l*2/CAR3[t.L.sys].len*4.3*q[2]*W/vb.w*Math.sin(PITCH):14,y=q[1]-roof-18-h;
  const there=glOn&&(!chase.fly||now-chase.t0>chase.fly.ms*.85)&&q[0]>30&&q[0]<W-30&&q[1]<H-20&&y>bar+8;
  capUp=reduceMotion()?+there:Math.max(0,Math.min(1,capUp+(there?dt:-dt)/.7));const k=smooth(capUp);
  if(there||!capAt)capAt=[q[0],y];                                      // on its way down it leaves from where it was
  const x=Math.max(8,Math.min(W-w-8,capAt[0]-w+56)),dx=(W-w)/2,dy=H-h-22;
  ridecap.style.transform=`translate(${Math.round(dx+(x-dx)*k)}px,${Math.round(dy+(capAt[1]-dy)*k)}px)`;
  ridecap.style.setProperty("--px",Math.max(20,Math.min(w-20,capAt[0]-x)).toFixed(1)+"px");ridecap.style.setProperty("--up",k.toFixed(2))}
ridecap.addEventListener("pointerdown",e=>e.stopPropagation());
ridecap.addEventListener("click",e=>{if(e.target.closest(".rc-d"))openRideCard();else if(e.target.closest(".rc-x")&&chase){hideRideCap(true);endChase(performance.now(),false)}});
// the card of the train being ridden right now: only its × closes it
function rideCard(){return!!(chase&&(chase.manual||chase.card)&&ridden()===chase.t&&(chase.phase==="in"||chase.phase==="ride"))}
function hideChaseCard(){if(!chase)return;hideRideCap(true);if(!chase.card)return;chase.card=false;if(selected===chase.t)closeCard()}
function finishChase(){endTour();hideChaseCard();ciStop();wakeOff();chase=null;ROT.a=0;setTilt(0);worldRotKey="";world.removeAttribute("transform");document.body.classList.remove("chasing");labelsDirty=true;lastVB=""}   // place the stations once more: the last frame can round to the same view
function setTilt(k){chaseTilt=k;if(glOn){PITCH=k*RIDE.PITCH;horizon.style.opacity=k.toFixed(3);return}
  if(k<=.001){if(stage.classList.contains("tilt")){stage.classList.remove("tilt","moving");stage.style.transform="";horizon.style.opacity=0}return}
  stage.classList.add("tilt");stage.classList.toggle("moving",k<.999);stage.style.transform=`perspective(1000px) rotateX(${(34*k).toFixed(2)}deg) scale(${(1+.55*k).toFixed(3)})`;horizon.style.opacity=k.toFixed(3)}
function chaseFrame(now,dt){
  if(!chase){
    if(Date.now()-lastInput>(isTouch()?PHONE_IDLE:CH.IDLE)&&!chaseBusy()&&!reduceMotion()&&(!document.hidden||bgVoice())&&trains.length)startRide(now);
    return false}
  const e=now-chase.t0,t=chase.t;
  if(chase.phase==="rest"){if(e>CH.REST&&!chaseBusy()){chase.home=fitAll();startRide(now)}return false}
  if(tour&&!chaseBusy()&&(!chaseOk(t)||chase.phase==="ride"&&(e>FLY.RIDE||t.dirSign!==(chase.dir??=t.dirSign)))){tourNext(now);return true}
  if((chase.phase==="in"||chase.phase==="ride")&&(!chaseOk(t)||chaseBusy())){endChase(now,false);return true}   // (next frame starts the pull-back from here, instead of snapping)
  if((chase.phase==="in"||chase.phase==="ride")&&!chase.manual){if(chase.dir==null)chase.dir=t.dirSign;else if(t.dirSign!==chase.dir){endChase(now,false);return true}}   // it turned round: end the ride, don't spin the map
  if(chase.phase==="in"||chase.phase==="ride"){
    ROT.cx=t.shown[0];ROT.cy=t.shown[1];
    const want=tour?tourHeading(t,now):chaseHeading(t,now)+(lowRide()?RIDE.SIDE:0);
    {const d=angDiff(chase.a,want),w0=glOn?1.3:1.6;chase.av=(chase.av||0)+(w0*w0*d-2*w0*(chase.av||0))*dt;   // a soft spring, never faster than ~25 degrees a second
     chase.av=Math.max(-.45,Math.min(.45,chase.av));chase.a+=chase.av*dt}
    if(chase.fly)flyFrame(now,dt);
    else if(chase.phase==="in"){const k=Math.min(1,e/(CH.IN*swoop())),z=easeIO(k),r=easeIO(Math.max(0,(k-.2)/.8));
      if(k===0||chase.a===0)chase.a=want;
      Object.assign(vb,glide(chase.from,rideVB(t,dt),z));ROT.a=chase.a*r;setTilt(chase.goTilt?r:0);
      if(k>=1){chase.phase="ride";chase.t0=now;if(!chase.manual){showChaseCard(t);ciSay("start",t)}}}
    else{Object.assign(vb,rideVB(t,dt));ROT.a=chase.a;if(chase.goTilt)setTilt(1);
      if(!chase.manual&&!chase.ciMid&&e>(tour?FLY.RIDE:CH.RIDE)*.5){chase.ciMid=true;ciSay("mid",t)}
      if(e>CH.RIDE&&!chase.manual&&!tour)endChase(now,false)}
  }else{                                                                // "out" (ride over) or "exit" (you moved): back to the flat, whole map
    const d=chase.phase==="exit"?CH.EXIT:CH.OUT,k=Math.min(1,e/d),z=easeIO(k);
    if(t&&!t.gone&&!chase.fly){ROT.cx=t.shown[0];ROT.cy=t.shown[1]}
    Object.assign(vb,glide(chase.from,chase.home,z));ROT.a=chase.fromA*(1-z);setTilt(chase.fromTilt*(1-z));
    if(k>=1){if(chase.phase==="exit"||chase.manual||chase.stop){const m=chase.manual;finishChase();if(m)redrawCard()}else{ROT.a=0;setTilt(0);document.body.classList.remove("chasing");chase={phase:"rest",t0:now,home:chase.home};labelsDirty=true;lastVB=""}}
  }
  const rk=ROT.a?`rotate(${(ROT.a*180/Math.PI).toFixed(3)} ${ROT.cx.toFixed(2)} ${ROT.cy.toFixed(2)})`:"";
  if(!glOn&&rk!==worldRotKey){worldRotKey=rk;rk?world.setAttribute("transform",rk):world.removeAttribute("transform")}
  return true}
// mouse moves, clicks, scrolls and keys never end a ride: only closing the train's card (×) does
document.addEventListener("visibilitychange",()=>{if(!document.hidden||!chase||bgVoice())return;const home=chase.phase!=="rest"&&chase.home;finishChase();if(home){Object.assign(vb,home);applyVB();updateMarkers()}});   // leaving mid-ride: straighten the map and zoom back out
