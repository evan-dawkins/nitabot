
/* =====================================================================
   TRAIN CHECK-INS
   During train of the moment and Explore (never a train you picked yourself), a soft voice checks in on the train,
   like a weather stream's camera check-ins: which train, how it's running, what's next. Every phrase was
   recorded ahead of time (tools/build_voice.py, a free open-source voice) and is stitched together here,
   so nothing is generated live. Voice only, no caption. Toggle: View menu → Voice check-ins.
   ===================================================================== */
const ciTog=$("ciTog");
const VO={man:null,manP:null,bufs:{},loading:{},srcs:[],timers:[],hideT:0,gen:0};
// the L's clips live in voice/cta, Metra's (recorded for MetraBot, same voice) in voice/metra; each has its own manifest
const VOS={cta:VO,metra:{man:null,manP:null,bufs:{},loading:{}},bus:{bufs:{},loading:{}},pace:{bufs:{},loading:{}}};   // buses (Explore only) come from tools/build_bus_voice.py
const voSys=t=>t.bus?t.pace?"pace":"bus":t.L.sys,voLine=t=>t.bus?t.rt:t.L.key;
function setCheckins(on){ciOn=on;try{localStorage.setItem(CI_KEY,on?"1":"0")}catch(_){}
  ciTog.setAttribute("aria-checked",String(on));if(on){startAudio();applySound();ciPreload()}else ciStop()}
ciTog.setAttribute("aria-checked",String(ciOn));
function voManifest(sys="cta"){const V=VOS[sys];return V.manP||=fetch(`voice/${sys}/manifest.json`).then(r=>r.ok?r.json():null).then(m=>V.man=m).catch(()=>{V.manP=null;return null})}
// clips are decoded at the 24 kHz they were recorded at (half the memory of the usual 48 kHz)
function voDecoder(){try{return new OfflineAudioContext(1,1,24000)}catch(_){return actx}}
function voPack(name,sys="cta"){const V=VOS[sys];if(V.bufs[name])return Promise.resolve(V.bufs[name]);if(!actx)return Promise.resolve(null);
  return V.loading[name]||=fetch(`voice/${sys}/${name}.mp3`).then(r=>{if(!r.ok)throw 0;return r.arrayBuffer()})
    .then(b=>new Promise((res,rej)=>voDecoder().decodeAudioData(b,res,rej))).then(b=>V.bufs[name]=b)
    .catch(()=>{delete V.loading[name];return null})}
function ciPreload(){if(ciOn&&actx)for(const sys of["cta","metra"])voManifest(sys).then(m=>{if(m)voPack("core",sys)})}
// decoded clips are big (all 20 packs: hundreds of MB), so only the shared ones and this train's line are kept
function ciPrep(t){const sys=voSys(t),line=voLine(t);
  for(const s in VOS)for(const k of Object.keys(VOS[s].loading))if(k!=="core"&&!(s===sys&&k===line)){delete VOS[s].loading[k];delete VOS[s].bufs[k]}
  if(ciOn&&actx)voManifest(sys).then(m=>{if(m){voPack("core",sys);voPack(line,sys)}})}
const ciPick=a=>a[Math.floor(Math.random()*a.length)];
// what the check-in can honestly say about this train, from the same data as its card
// the voice clips are named after the words they say: "Howard" -> howard, "95th/Dan Ryan" -> 95th_dan_ryan
const vslug=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_|_$/g,"");
// what the check-in can honestly say about this train, from the same data as its card
function ciFacts(t){
  const r=t.L.routes[t.ri],s=t.lastObsS,n=r.st.length,near=Math.round(s),atStn=Math.abs(s-near)<0.12,v=t.cta||{};
  const lo=Math.floor(s),hi=Math.min(n-1,Math.ceil(s));
  const last=t.dirSign>0?stationAt(t,atStn?near:lo):stationAt(t,atStn?near:hi);
  const nx=v.next_sta_id&&STN.has(v.next_sta_id)&&STN.get(v.next_sta_id)!==last?{id:v.next_sta_id,tm:v.arrives_at?v.arrives_at/1000:0}:null;
  return{t,last,atStn,next:nx,dest:v.dest||"",delayed:!!v.delayed}}
// each sentence: [[pack,key],...] pieces plus the caption text
function ciLines(kind,f){
  const M=VO.man,L=[],nowSec=serverNow()/1000,lk=f.t.L.key,nm=id=>{const r=STN.get(id);return r?stnName(r):""};
  const tail=tm=>{if(!tm)return["t_up","coming up."];const m=Math.round((tm-nowSec)/60);
    return m<=0?["t_now","coming up now."]:m===1?["t_1","in about a minute."]:m<=90?["t_"+m,`in about ${m} minutes.`]:["t_up","coming up."]};
  const stop=(pre,word,p)=>{if(!p||!p.id||!STN.get(p.id))return;const[k,tx]=tail(p.tm);
    L.push({p:[[lk,pre+"_"+vslug(nm(p.id))],["core",k]],tx:`${word} ${nm(p.id)}, ${tx}`})};
  if(kind==="start"){
    const v=Math.random()<.5?0:1;
    L.push({p:[["core",`op_${lk}_${v}`]],tx:`${v?"Let's ride along with":"Checking in on"} a ${f.t.L.name} train.`});
    if(f.dest)L.push({p:[[lk,"to_"+vslug(shortName(f.dest))]],tx:`It's headed to ${shortName(f.dest)}.`});
    if(f.delayed)L.push({p:[["core","s_dly"]],tx:"CTA says it's running with a delay."});
    stop("nx","Next up,",f.next);
  }else if(kind==="mid"){
    if(f.last&&STN.get(f.last.id))L.push(f.atStn?{p:[[lk,"at_"+vslug(nm(f.last.id))]],tx:`Now at ${nm(f.last.id)}.`}
      :{p:[[lk,"ps_"+vslug(nm(f.last.id))]],tx:`Just passed ${nm(f.last.id)}.`});
    stop("nx","Next up,",f.next);
  }else{const v=Math.floor(Math.random()*3);
    L.push({p:[["core","end_"+v]],tx:["That's the check-in. Back out to the full map.","That's all for this one. Back to the whole system.","Okay, that wraps it up. Back out to the map."][v]})}
  // a sentence whose clip wasn't recorded (a destination CTA names some new way) is left out, not the whole check-in
  return M?L.filter(l=>l.p.every(([pk,k])=>pk==="core"?M.core&&M.core[k]:M.lines&&M.lines[pk]&&M.lines[pk][k])):L}
// a bus: its route, where it's headed, if it's late and its next stop, by the cross street as the bus itself says it (for
// Pace, just the minutes). "fly" is Explore taking off for its next train or bus
const crossOf=n=>n.split(" & ").pop().replace(/\s*\([^)]*\)?/g,"").trim();
// the neighborhood or town at a point of the map (places.json, tools/build_places.py): asked for when Explore first speaks
let places=null,placesAsk=null;
const loadPlaces=()=>placesAsk||=fetch("places.json").then(r=>r.ok?r.json():Promise.reject()).then(l=>{places=l.map(([name,rings])=>({name,rings:rings.map(r=>{const p=[r.slice(0,2)];for(let i=2;i<r.length;i+=2)p.push([p[p.length-1][0]+r[i],p[p.length-1][1]+r[i+1]]);return p})}))}).catch(()=>{placesAsk=null});
function placeAt(p){if(!places)return"";const[la,lo]=ungeo(...p),x=lo*1e4,y=la*1e4;
  const hit=places.find(q=>{let on=false;for(const r of q.rings)for(let i=0,j=r.length-1;i<r.length;j=i++){const[a,b]=r[i],[c,d]=r[j];if(b>y!==d>y&&x<(c-a)*(y-b)/(d-b)+a)on=!on}return on});return hit?hit.name:""}
/* Taking off, it says where to, by how far it is: "Staying in Pilsen,", "Just over to ...", "Let's fly over to ..." or, on a
   long one, "From Rogers Park, over to Naperville,". Outside every town it just says what it's flying to. */
const HOP=6,HAUL=25;                                                       // kilometres
function flyLine(k,what,to,from,km,M){const v=Math.random()<.5?0:1,pl=n=>["pl_"+vslug(n)[0],vslug(n)],has=n=>n&&(!M||M.lines[pl(n)[0]]?.[pl(n)[1]]);
  if(!has(to)||M&&!M.core["for_"+k])return null;
  const end=["core","for_"+k],tx=`for ${/^[AEIO]/.test(what)?"an":"a"} ${what}.`;
  if(to===from)return{p:[["core","go_same"],pl(to),end],tx:`Staying in ${to}, ${tx}`};
  if(km<HOP)return{p:[["core","go_near_"+v],pl(to),end],tx:`${v?"A short hop to":"Just over to"} ${to}, ${tx}`};
  if(!(km>HAUL))return{p:[["core","go_mid_"+v],pl(to),end],tx:`${v?"Next, over to":"Let's fly over to"} ${to}, ${tx}`};
  return!v&&has(from)?{p:[["core","go_from"],pl(from),["core","go_far_0"],pl(to),end],tx:`From ${from}, over to ${to}, ${tx}`}
    :{p:[["core","go_far_1"],pl(to),end],tx:`A longer flight this time, to ${to}, ${tx}`}}
function busLines(kind,b){const sys=kind==="fly"&&!b.pace?"bus":voSys(b),M=VOS[sys].man,L=[],lk=b.rt;
  if(kind==="fly"){const v=Math.random()<.5?0:1,k=b.bus?sys:!v&&b.L.sys==="metra"?"metra":b.L.key,what=b.bus?busOf(b)+" bus":k==="metra"?"Metra train":b.L.name+" train";
    const f=chase&&chase.fly,far=f&&f.next;                                 // the first flight starts from the whole map: no distance to speak of
    L.push(flyLine(k,what,placeAt(b.shown),far?placeAt(f.c):"",far?f.km:null,M)||{p:[["core",`fly_${k}_${v}`]],tx:`Let's ${v?"check out this":"fly over to "+(/^[AEIO]/.test(what)?"an":"a")} ${what}.`})}
  if(kind==="start"){const v=Math.random()<.5?0:1;
    L.push({p:[["core","op_"+v],[lk,"rt"]],tx:`${v?"Let's ride along with":"Checking in on"} ${busOf(b)} route ${b.rt}.`});
    if(b.dest)L.push({p:[[lk,"to_"+vslug(b.dest)]],tx:`It's headed to ${b.dest}.`});
    if(b.late)L.push({p:[["core","s_dly"]],tx:b.pace?"It's running late, by Pace's times.":"CTA says it's running late."})}
  if(kind!=="fly"){const s=(stopsLeft(b).stops||[]).find(s=>busDue(s.t)),m=s&&Math.max(0,Math.round((s.t+busSkew-Date.now())/60000));
    if(s){const c=vslug(crossOf(s.name)),pk="st_"+c.slice(0,2),named=!M||M.lines[pk]&&M.lines[pk][c];
      L.push({p:[["core","ns"],...(named?[[pk,c]]:[]),["core",m?"t_"+m:"t_now"]],tx:`Next stop, ${named?crossOf(s.name)+", ":""}${m?`in about ${m===1?"a minute":m+" minutes"}`:"coming up now"}.`})}}
  return M?L.filter(l=>l.p.every(([pk,k])=>pk==="core"?M.core&&M.core[k]:M.lines&&M.lines[pk]&&M.lines[pk][k])):L}
function ciStop(){VO.gen++;for(const x of VO.srcs)try{x.stop()}catch(_){}VO.srcs=[];for(const x of VO.timers)clearTimeout(x);VO.timers=[];
  if(duckG&&actx){const t=actx.currentTime;duckG.gain.cancelScheduledValues(t);duckG.gain.setTargetAtTime(1,t,.4)}}
async function ciSay(kind,t){
  const fly=kind==="fly";if(!ciOn||!t||t.bus&&kind==="end")return;          // off a bus and home: nothing to add
  const sys=fly&&!t.pace?"bus":voSys(t),V=VOS[sys];
  const gen=++VO.gen;for(const x of VO.srcs)try{x.stop()}catch(_){}VO.srcs=[];for(const x of VO.timers)clearTimeout(x);VO.timers=[];
  await Promise.all([voManifest(sys),fly&&loadPlaces()]);if(gen!==VO.gen)return;
  const nextOf=l=>l.tx.startsWith("Next ")&&l.tx.slice(0,l.tx.lastIndexOf(","));   // "Next up, Howard", without the minutes
  const lines=(fly||t.bus?busLines(kind,t):sys==="metra"?mciLines(kind,mciFacts(t)):ciLines(kind,ciFacts(t))).filter(l=>kind!=="mid"||!nextOf(l)||nextOf(l)!==chase?.said);   // a stop named at the start isn't named again halfway
  if(!lines.length)return;
  // can we speak it? every piece must be recorded and loaded, and audio must be allowed (after a first click)
  let voice=!!(V.man&&actx&&actx.state==="running");
  if(voice){const packs=[...new Set(lines.flatMap(l=>l.p.map(q=>q[0])))];
    const bufs=await Promise.race([Promise.all(packs.map(pk=>voPack(pk,sys))),new Promise(r=>setTimeout(()=>r(null),2500))]);if(gen!==VO.gen)return;
    voice=!!bufs&&bufs.every(Boolean)&&lines.every(l=>l.p.every(([pk,k])=>V.man[pk==="core"?"core":"lines"]&&(pk==="core"?V.man.core[k]:V.man.lines[pk]&&V.man.lines[pk][k])))}
  if(!voice)return;                                                        // no voice yet (before the first click): stay quiet
  if(chase)chase.said=lines.map(nextOf).find(Boolean)||chase.said;
  const a0=actx.currentTime+.12;let at=a0;
  duckG.gain.cancelScheduledValues(a0);duckG.gain.setTargetAtTime(.4,actx.currentTime,.25);
  for(const l of lines){for(const[pk,k]of l.p){const ix=pk==="core"?V.man.core[k]:V.man.lines[pk][k],src=actx.createBufferSource();
      src.buffer=V.bufs[pk];src.connect(voG);src.start(at,ix[0],ix[1]);VO.srcs.push(src);at+=ix[1]-(k.startsWith("go_")?.12:.03)}   // "over to" runs straight into the place's name
    at+=.32}
  duckG.gain.setTargetAtTime(1,at,.6)}
// in a background tab (sound on, check-ins on) rides and check-ins carry on: the ride clock ticks once a second
// without drawing, so you can listen while you work in another tab
function bgVoice(){return ciOn&&!!actx&&actx.state==="running"}
setInterval(()=>{if(!document.hidden||!bgVoice())return;const now=performance.now(),t=chase&&chase.t;
  if(t&&!t.gone&&t.L&&!t.bus&&!t.ats){const p=poseAt(t.L.routes[t.ri],curS(t,now));t.shown=[p.x,p.y]}
  chaseFrame(now,1)},1000);
document.addEventListener("visibilitychange",()=>{if(document.hidden&&!bgVoice())ciStop()});
