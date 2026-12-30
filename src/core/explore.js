/* =====================================================================
   EXPLORE
   A flight around the whole area, started with its button (or E): the camera flies to a train or bus, rides along
   for half a minute, then flies on to the next, until Exit or Esc. It never pulls back to the whole map in between.
   Metra, the 'L', CTA buses and Pace buses get equal turns in a shuffled order, though there are far more buses.
   The ride is the train of the moment's (chase.js), which carries on as before when Explore isn't running; this file adds
   the picking and the flight. With reduced motion it cuts from one to the next and stays flat.
   ===================================================================== */
const FLY={RIDE:30000,MIN:9000,MAX:15000,HIGH:26,TURN:3},TOUR_KINDS=["cta","metra","bus","pace"],xpBtn=$("xpBtn");   // ms; kilometres across at the most; kilometres from which it turns to face where it's going
let tour=null;
const tourKind=t=>t.bus?t.pace?"pace":"bus":t.L.sys;
const smooth=k=>{k=Math.max(0,Math.min(1,k));return k*k*(3-2*k)};
function tourPick(){const by={};
  for(const t of[...trains,...buses])if(t!==tour.last&&chaseOk(t))(by[tourKind(t)]||=[]).push(t);
  if(!tour.bag.some(k=>by[k])){tour.bag=[...TOUR_KINDS];for(let i=tour.bag.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[tour.bag[i],tour.bag[j]]=[tour.bag[j],tour.bag[i]]}}
  const k=tour.bag.find(k=>by[k]);if(!k)return null;tour.bag.splice(tour.bag.indexOf(k),1);
  const go=by[k].filter(onTheMove),soon=go.filter(stopsSoon);return ciPick(soon.length?soon:go.length?go:by[k])}
// a train that pulls into a station during its ride (the flight there takes about 13 seconds): there are people to watch
const stopsSoon=t=>{const a=t.ahead;if(!a)return false;const i=Math.floor((performance.now()-a.t0)/1000/STEP),p=a.at[i+14/STEP],q=a.at[i+36/STEP];return p!=null&&q!=null&&a.stops.some(x=>x>p&&x<=q)}
// the ground at the middle of the screen, for a view turned by a around (cx, cy)
function ground(v,a,cx,cy){const dx=v.x+v.w/2-cx,dy=v.y+v.h/2-cy,c=Math.cos(a),s=Math.sin(a);return[cx+dx*c+dy*s,cy-dx*s+dy*c]}
function tourNext(now){const t=tourPick();if(!t){endChase(now,false);return}
  const c=ground(vb,ROT.a,ROT.cx,ROT.cy),w=vb.w,a=ROT.a,tilt=chaseTilt,still=reduceMotion();
  if(chase)hideChaseCard();
  const next=!!tour.last;tour.last=t;camAnim=null;following=null;ciPrep(t);if(!t.bus)nextStops(t,3);
  chase={phase:"in",t0:now,start:-1e9,t,home:chase&&chase.home||fitAll(),from:{...vb},a:0,tilt:0,goTilt:!still&&canTilt()};
  const v=rideVB(t,0),km=Math.hypot(t.shown[0]-c[0],t.shown[1]-c[1])/GP.k,f=chase.fly={c,w,a,tilt,next,w1:v.w,
    ms:still?0:Math.min(FLY.MAX,Math.max(FLY.MIN,7000+2200*Math.log(1+km)))};
  // it faces where it's going, then turns in behind the train
  f.d1=km>FLY.TURN?angDiff(a,-Math.PI/2-Math.atan2(t.shown[1]-c[1],t.shown[0]-c[0])):0;f.mid=a+f.d1;
  chase.a=f.mid+angDiff(f.mid,tourHeading(t,now));
  // it climbs with the distance, and crosses the ground faster the higher it is, so the map goes by at an even pace
  const top=Math.min(maxW(),Math.min(FLY.HIGH,km*.45)*GP.k);f.up=Math.max(0,Math.log(top)-(Math.log(w)+Math.log(v.w))/2)||0;
  let sum=0;f.way=[0];for(let i=1;i<=100;i++)f.way.push(sum+=flyW(f,(i-.5)/100)*Math.sin(Math.PI*(i-.5)/100));f.way=f.way.map(x=>x/sum);
  wakeOn();document.body.classList.add("chasing");ciSay("fly",t)}
const flyW=(f,k)=>Math.exp(Math.log(f.w)+(Math.log(f.w1)-Math.log(f.w))*smooth(k)+f.up*Math.sin(Math.PI*k)**2);
const tourHeading=(t,now)=>reduceMotion()?0:chaseHeading(t,now)+(lowRide()?RIDE.SIDE:0);
// (a frame's own time can be a moment before the click that started the flight)
function flyFrame(now,dt){const f=chase.fly,t=chase.t,k=f.ms?Math.max(0,Math.min(1,(now-chase.t0)/f.ms)):1,v=rideVB(t,dt),to=ground(v,chase.a,t.shown[0],t.shown[1]);f.w1=v.w;
  const i=Math.min(99,Math.floor(k*100)),s=f.way[i]+(f.way[i+1]-f.way[i])*(k*100-i),c=[f.c[0]+(to[0]-f.c[0])*s,f.c[1]+(to[1]-f.c[1])*s],w=Math.min(Math.max(maxW(),f.w),flyW(f,k)),h=w*ch()/cw();
  ROT.a=f.a+f.d1*smooth(k/.45)+(chase.a-f.mid)*smooth((k-.45)/.55);ROT.cx=c[0];ROT.cy=c[1];Object.assign(vb,{x:c[0]-w/2,y:c[1]-h/2,w,h});
  const flat=chase.goTilt?1:0;setTilt((f.tilt+(flat-f.tilt)*smooth(k/.5))*(1-.25*Math.sin(Math.PI*k)**2*Math.min(1,f.up)));
  if(k>=1){chase.fly=null;chase.phase="ride";chase.t0=now;showChaseCard(t);ciSay("start",t)}}
function startTour(){if(tour)return;closeStationPop();closeCard();closeAlerts();closeSearch();if(focusKey)setFocus(null);
  tour={bag:[],last:null};if(ciOn)for(const s of["fly","bus","pace"])voManifest(s).then(m=>m&&actx&&voPack("core",s));
  if(chase&&chase.phase==="rest")chase=null;if(!chase)ROT.a=0;tourNext(performance.now());
  if(tour)tourUI();else showHint("No trains or buses to visit yet. Try again in a moment.",null,{force:true,tag:"tour"})}
function tourUI(){document.body.classList.toggle("touring",!!tour);xpBtn.setAttribute("aria-pressed",String(!!tour));xpBtn.title=(tour?"Stop exploring":"Explore: fly from train to bus")+" (E)";xpBtn.setAttribute("aria-label",xpBtn.title)}
function endTour(){if(tour){tour=null;if(chase)chase.stop=true;tourUI()}}
xpBtn.onclick=e=>{e.stopPropagation();tour?endChase(performance.now(),false):startTour()};
tourUI();
