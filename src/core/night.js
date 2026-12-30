
/* =====================================================================
   NIGHT MODE
   While most routes have stopped for the night, the map goes dark, the lines still running glow and the ones that
   stopped fade. When the night begins and ends comes from CTA's timetable (night.json, tools/build_night.py). Which lines
   are asleep comes from the live trains: none on the map for three minutes, while that agency's feed is answering.
   N, or the View menu, turns it on or off by hand, until the next time the timetable would.
   ===================================================================== */
let nights=[],nightOn=false,nightAuto=false,nightMine=null,nightWas="",nightSig="";
const asleep=new Set,lineSeen={};
const wallNow=()=>{const p=chiParts(serverNow());return p.year+p.month+p.day+p.hour+p.minute};
const lineDim=key=>focusKey?(focusKey===key?1:.07):nightOn&&asleep.has(key)?.18:1;
const lineGlow=key=>nightOn&&!asleep.has(key)&&(!focusKey||focusKey===key)&&document.documentElement.dataset.theme==="dark"?1:0;
function loadNights(){fetch("night.json",{cache:"no-cache"}).then(r=>r.ok?r.json():Promise.reject()).then(n=>{nights=n;nightTick()}).catch(()=>{})}   // without it, only by hand
function setNight(on){nightOn=on;const root=document.documentElement,was=root.dataset.theme;
  root.toggleAttribute("data-night",on);
  if(on){nightWas=was;if(was!=="dark")setTheme("dark");busOn=true}         // the Owl buses are half of what's out
  else{if(nightWas==="light"&&was==="dark")setTheme("light");busOn=busKept()}
  busUI();nightSig="";nightLines();syncViewMenu()}
function nightLines(){const mark=(g,v)=>g&&g.classList.toggle("asleep",v),off=keys=>nightOn&&keys.every(k=>asleep.has(k));
  for(const[id,L]of labelEls){const rec=STN.get(id);if(rec)mark(L.t,off([...rec.lines]))}   // names come and go as the map moves
  const now=Date.now(),ok={cta:feedHealthy(),metra:mEverLoaded&&now-mLastOk<3*METRA_POLL};
  for(const t of trains)if(!t.gone)lineSeen[t.L.key]=now;
  for(const k of ORDER)if(ok[isMetra(k)?"metra":"cta"])now-(lineSeen[k]||0)>180000?asleep.add(k):asleep.delete(k);
  const sig=nightOn+[...asleep].join();if(sig===nightSig)return;nightSig=sig;setTimeout(nightLines,50);
  for(const k of ORDER){mark(lineEls[k].track,off([k]));mark(lineEls[k].cases,off([k]))}
  for(const rec of STATIONS)mark(rec.g,off([...rec.lines]));
  for(const x of XLINKS)mark(x.g,off([...x.a.lines])||off([...x.b.lines]))}
function nightTick(){const w=wallNow(),auto=nights.some(([a,b])=>w>=a&&w<b);
  if(auto!==nightAuto){nightAuto=auto;nightMine=null}
  const on=nightMine??auto;if(on!==nightOn){setNight(on);if(on&&nightMine==null)showHint("Night mode: lines glow while they&rsquo;re running and fade once they stop. Turn it off in the View menu.",null,{key:"night",ms:8000})}
  else if(nightOn)nightLines()}
function nightToggle(){nightMine=!nightOn;nightTick()}
setInterval(nightTick,2000);loadNights();setInterval(loadNights,6*3600e3);
