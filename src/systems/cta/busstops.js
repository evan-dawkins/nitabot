/* =====================================================================
   BUS STOPS
   Find one by name (or tap one of a bus's next stops), see its next buses, save it to Your stations.
   busstops.json (tools/build_busstops.py) is every CTA stop with its direction and routes, pacestops.json
   (tools/build_pace.py) every Pace one; they are only downloaded when you search or pick a stop. A Pace stop's id has
   a letter in it, a CTA one's never does. Next buses come from the bus Worker (/next?stop= and /next?pstop=). Saved stops have a list of
   their own: Desk Glance rewrites the stations' list and would drop them. A stop is one side of the street,
   like the sign on its pole, and opens in the station card (spop).
   ===================================================================== */
const BUS_URL="https://nitabot-bus.edawk10.workers.dev",BSTOP_KEY="nitabot.busstops",BSTOP_MAX=5;
let busSkew=Infinity;                                                       // this device's clock against the bus Worker's
async function busGet(path){const r=await fetch(BUS_URL+path,{cache:"no-store",signal:AbortSignal.timeout(FETCH_TIMEOUT)}),d=await r.json();if(!r.ok||d.error)throw new Error(d.error||"error "+r.status);
  if(d.t)busSkew=Math.min(busSkew,Date.now()-d.t);return d}                 // an answer can be up to 25 s old: the quickest one sets the clock
const busMins=t=>{const m=Math.round((t+busSkew-Date.now())/60000);return m<1?"Due":m+" min"},busDue=t=>t+busSkew>Date.now()-45000;
const rtBadge=(rt,pace)=>`<span class="bullet busb${pace===true?" pace":""}">${esc(rt)}</span>`;

const BDIR={N:"Northbound",S:"Southbound",E:"Eastbound",W:"Westbound",NE:"Northeastbound",NW:"Northwestbound",SE:"Southeastbound",SW:"Southwestbound"};
const paceId=id=>!/^\d+$/.test(id);
const stopRec=r=>({stop:true,pace:paceId(r[0]),id:"bus:"+r[0],row:r,full:r[1],label:r[1],dir:BDIR[r[2]]||"",xy:geo(r[3],r[4]),rts:r[5].split(","),lines:new Set});
const okStop=r=>Array.isArray(r)&&/^[A-Za-z0-9]{1,16}$/.test(r[0])&&typeof r[1]==="string"&&isFinite(r[3])&&isFinite(r[4])&&typeof r[5]==="string";
let savedStops=(()=>{try{const v=JSON.parse(localStorage.getItem(BSTOP_KEY)||"[]");return(Array.isArray(v)?v:[]).filter(okStop).slice(0,BSTOP_MAX).map(stopRec)}catch(_){return[]}})();
function toggleStop(rec){if(isFav(rec.id))savedStops=savedStops.filter(s=>s.id!==rec.id);else if(savedStops.length<BSTOP_MAX)savedStops.push(rec);
  try{localStorage.setItem(BSTOP_KEY,JSON.stringify(savedStops.map(s=>s.row)))}catch(_){}}

/* ---- the list, and finding a stop in it ---- */
const stopQ=s=>normQ(s).split(" ").filter(w=>w&&w!=="and");
let bstops=null,bstopsErr=false,bstopsAsk=null;
const stopFile=f=>fetch(f,{signal:AbortSignal.timeout(FETCH_TIMEOUT)}).then(r=>{if(!r.ok)throw new Error("error "+r.status);return r.json()}).then(d=>d.filter(okStop).map(row=>({row,q:" "+stopQ(row[1]).join(" ")})));
const stopLists={};                                                         // each agency's, once it has come: one that fails is asked for again, and doesn't hide the other
function loadStops(){return bstops&&!bstopsErr?Promise.resolve():bstopsAsk||(bstopsErr=false,bstopsAsk=Promise.all(["busstops.json","pacestops.json"].map(f=>stopLists[f]||stopFile(f).then(l=>{stopLists[f]=l},e=>{bstopsErr=true;console.debug("bus stops:",e.message)})))
  .then(()=>{const l=Object.values(stopLists).flat();if(l.length)bstops=l}).finally(()=>{bstopsAsk=null}))}
function findStops(text){const w=stopQ(text),q=" "+w.join(" ");if(!bstops||q.length<3)return[];                // every word starts a word of the name, in any order: "damen addison"
  return bstops.filter(s=>w.every(x=>s.q.includes(" "+x))).sort((a,b)=>b.q.startsWith(q)-a.q.startsWith(q)||a.q.localeCompare(b.q)||a.row[2].localeCompare(b.row[2]))}

/* ---- its next buses ---- */
const stopNext=new Map();
function stopTimes(rec,every){const f=stopNext.get(rec.id);
  if(document.hidden||every===undefined||f&&(f.asking||Date.now()-f.at<(f.err?20000:every)))return f||{};
  const g={...f,asking:true};stopNext.set(rec.id,g);
  const ask=!rec.pace?busGet("/next?stop="+rec.row[0]):busGet("/next?pstop="+rec.row[0]).then(async d=>{   // Pace gives a trip number; its route's file says where that goes
    await Promise.all([...new Set(d.next.map(n=>n.rt))].map(rt=>getPace(rt).catch(()=>{})));
    return{next:d.next.map(n=>{const r=paceRts.get(n.rt),p=r&&r.trips&&busPaths.get(r.trips.get(n.trip));return{...n,to:p?p.to:""}})}});
  ask.then(d=>({at:Date.now(),got:Date.now(),next:d.next.filter(n=>n.t).sort((a,b)=>a.t-b.t)}),()=>({...f,at:Date.now(),err:true}))
    .then(v=>{stopNext.set(rec.id,v);if(spopRec&&spopRec.id===rec.id)renderStationPop();renderBoard()});
  return g}
// `every`: how old the times may get before asking again; leave it out for a stop nobody can see
function stopSections(rec,per,every){if(mode==="sim")return{msg:"Bus times show on the live map only."};
  const who=rec.pace?"Pace":"CTA",f=stopTimes(rec,every),next=(f.next||[]).filter(n=>busDue(n.t));
  if(!f.next)return{msg:f.err?who+"'s bus times aren't answering. Trying again every 20 seconds.":"Getting bus times…"};
  if(!next.length)return{msg:f.err?who+"'s bus times aren't answering. Trying again every 20 seconds.":"No buses on the way right now."};
  return{html:(f.err?`<div class="snote">Live times paused: these are ${who}'s times from ${ago(Date.now()-f.got)}. Trying again every 20 seconds.</div>`:"")
    +`<div class="sdir">${next.slice(0,per).map(n=>`<div class="arr">${rtBadge(n.rt,rec.pace)}<span class="to">${n.to?"to "+esc(n.to):""}</span><span class="when"><b>${busMins(n.t)}</b>${fmtClock((n.t+busSkew)/1000)}${n.late?`<span class="st late">Delayed</span>`:""}</span></div>`).join("")}</div>`}}

/* ---- opening one ---- */
function viewOf(rec,z){z=rec.stop?isNarrow()?22:44:z;z=chase&&chase.phase!=="rest"?z:Math.min(vb.w,z);const h=z*ch()/cw();return{x:rec.xy[0]-z/2,y:rec.xy[1]-h/2,w:z,h}}
// a next stop on a bus's card; a stop too new for the list still opens, from the bus's own route path
async function pickStop(id,b){await loadStops();if(spopRec!==b.rec)return;
  const s=bstops&&bstops.find(s=>s.row[0]===id),p=!s&&busPaths.get(b.pid),q=p&&p.stops&&p.stops.find(s=>s.id===id);
  if(!s&&!q){showHint("That stop&rsquo;s spot isn&rsquo;t known yet. Try again in a moment.",null,{force:true});return}
  const rec=stopRec(s?s.row:[id,q.name,"",q.lat,q.lon,b.rt]);
  if(riding(b))chase.home=viewOf(rec);else{if(following===b)following=null;flyTo(viewOf(rec))}   // off a ride, the camera comes down on the stop
  openStationPop(rec)}
