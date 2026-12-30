/* =====================================================================
   NEAR ME
   The first row of the search panel: the stations and bus stops closest to you, and a dot on the map where you are. The
   browser asks permission, once you tap it and never before. Where you are stays in this page: it isn't saved or sent anywhere.
   ===================================================================== */
const NEAR={near:true},FAR_MI=50,meDot=$("me"),nearMsg=$("nearmsg");
let me=null,nearOn=false,nearAsk=0;                                         // me: {xy, off: how far out it may be, in miles}
const milesTo=xy=>Math.hypot(xy[0]-me.xy[0],xy[1]-me.xy[1])/GP.k/1.609344;
const fmtMi=m=>m<.1?Math.max(50,Math.round(m*5280/50)*50)+" ft":m<10?m.toFixed(1)+" mi":Math.round(m)+" mi";
const closest=(l,xy,n)=>l.map(r=>[milesTo(xy(r)),r]).sort((a,b)=>a[0]-b[0]).slice(0,n).map(x=>x[1]);
function nearHits(){return[closest(STATIONS,r=>r.xy,5),glOn&&bstops?closest(bstops,s=>s.xy||=geo(s.row[3],s.row[4]),3).map(s=>stopRec(s.row)):[]]}
function sayNear(msg){nearMsg.textContent=msg}
function nearReset(){nearOn=false;nearAsk++;sayNear("")}
const NEAR_ERR={1:"Your browser isn’t sharing your location. Allow it for this site in your browser’s settings, or type a station.",
  2:"Your device couldn’t work out where you are. Try again, or type a station.",3:"Finding you took too long. Try again, or type a station."};
function findNear(){if(!navigator.geolocation){sayNear(NEAR_ERR[2]);return}
  const ask=++nearAsk;sayNear("Finding you…");if(!matchMedia("(pointer:coarse)").matches)sInput.focus({preventScroll:true});   // arrows and Enter go on working; on a phone the keyboard stays down
  navigator.geolocation.getCurrentPosition(({coords:c})=>{if(ask!==nearAsk)return;                             // closed, or typing by now: nobody is waiting for it
    me={xy:geo(c.latitude,c.longitude),off:c.accuracy/1609.344};
    const far=milesTo(closest(STATIONS,r=>r.xy,1)[0].xy);
    if(!(far<=FAR_MI)){me=null;sayNear(`The nearest station is about ${Math.round(far).toLocaleString("en-US")} miles from you. NITABot covers Chicago and its suburbs.`);return}
    nearOn=true;sInput.value="";sayNear(me.off>.5?`Your device only knows where you are to about ${fmtMi(me.off)}, so this may be off.`:"");runSearch()},
  e=>{if(ask===nearAsk)sayNear(NEAR_ERR[e.code]||NEAR_ERR[2])},{enableHighAccuracy:true,timeout:15000,maximumAge:60000})}
function placeMe(){const q=me&&scr(me.xy),on=!!q&&q[0]>-20&&q[1]>-20&&q[0]<cw()+20&&q[1]<ch()+20&&q[2]>0;
  if(meDot.hidden===on)meDot.hidden=!on;if(!on)return;
  const tf=`translate(${q[0].toFixed(1)}px,${q[1].toFixed(1)}px)`;if(tf!==meDot.style.transform)meDot.style.transform=tf}
