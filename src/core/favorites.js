
/* =====================================================================
   FAVORITE STATIONS — click a station, ☆ to pin (up to 5).
   Saved in this browser only (localStorage key nitabot.favorites).
   ===================================================================== */
const FAV_KEY="nitabot.favorites",FAV_MAX=5;
const FAV=(()=>{try{const v=JSON.parse(localStorage.getItem(FAV_KEY)||"{}");return{ids:(Array.isArray(v.ids)?v.ids:[]).filter(id=>STN.has(id)).slice(0,FAV_MAX),min:!!v.min}}catch(_){return{ids:[],min:false}}})();
function saveFav(){try{localStorage.setItem(FAV_KEY,JSON.stringify(FAV))}catch(_){}}
const isFav=id=>FAV.ids.includes(id)||savedStops.some(s=>s.id===id);
const favRecs=()=>[...FAV.ids.map(id=>STN.get(id)).filter(Boolean),...savedStops];   // stations, then bus stops
// stations saved on CTABot or MetraBot (same site address, so the same browser storage): offered once the board is empty
function oldFavs(){const out=[],get=k=>{try{const v=JSON.parse(localStorage.getItem(k)||"{}");return Array.isArray(v.ids)?v.ids:[]}catch(_){return[]}};
  for(const id of get("ctabot.favorites"))if(STN.has(id)&&!out.includes(id))out.push(id);
  for(const nm of get("metrabot.favorites")){const rec=STATIONS.find(r=>r.mb===nm);if(rec&&!out.includes(rec.id))out.push(rec.id)}   // MetraBot saved station names
  return out.slice(0,FAV_MAX)}
function toggleFav(rec){if(rec.stop)toggleStop(rec);else if(isFav(rec.id))FAV.ids=FAV.ids.filter(x=>x!==rec.id);else if(FAV.ids.length<FAV_MAX)FAV.ids.push(rec.id);else return;
  saveFav();boardSig="";renderBoard();renderStationPop();refit();arrivalsTick()}
function refit(){FIT_W=fitAll().w;syncZoom();labelsDirty=true}

/* ---- station popover ---- */
const spop=$("spop");let spopRec=null;
let spopBack=null;
function openStationPop(rec){if(spopRec===rec){closeStationPop();return}
  leaveTrain();cardOpen=false;if(!spopRec)spopBack=document.activeElement;
  hideTip();closeAlerts();closeBoardSheet();if(selected)closeCard();
  spopRec=rec;spop.classList.add("on");document.body.classList.add("pop");renderStationPop();placeStationPop();labelsDirty=true;arrivalsTick();atsOnStation(rec);
  spop.setAttribute("aria-labelledby","spopName");spop.focus({preventScroll:true});
  setTimeout(()=>{const b=spop.querySelector(".star");if(spopRec===rec&&!rec.stop&&b&&!b.disabled)showHint(`<b>☆ Save station</b> keeps it in Your stations, up to ${FAV_MAX}.`,
    ()=>{const b=spop.querySelector(".star");if(spopRec!==rec||!b)return null;const r=b.getBoundingClientRect();return r.width?{x:r.left+Math.min(60,r.width/2),y:r.top,yb:r.bottom}:null},{key:"save",below:true})},700)}       // keyboard and screen-reader users land in the sheet
function leaveTrain(){const t=spopRec&&spopRec.t;if(!t)return;if(following===t)following=null;if(riding(t))endChase(performance.now(),false)}   // an airport train's or a bus's card closes: stop riding it
function closeStationPop(){if(!spopRec)return;leaveTrain();const back=spop.contains(document.activeElement);spopRec=null;spop.classList.remove("on");document.body.classList.remove("pop");labelsDirty=true;
  if(back&&spopBack&&spopBack.isConnected&&spopBack.focus)spopBack.focus({preventScroll:true})}
let spopSig="";
function renderStationPop(){const rec=spopRec;if(!rec)return;
  if(rec.ats||rec.bus){const html=rec.bus?busPopHTML(rec):atsPopHTML(rec),t=rec.t;spop.classList.toggle("slim",!!t&&slimCard());if(html===spopSig)return;
    const had=spop.contains(document.activeElement);spopSig=html;spop.innerHTML=html;labelsDirty=true;spop.querySelector(".x").onclick=closeStationPop;
    const fl=spop.querySelector(".fl"),fold=spop.querySelector(".sl,.mn");
    if(fl)fl.onclick=()=>{if(riding(t))endChase(performance.now(),false);else if(following===t)following=null;else{rideAlong(t);return}renderStationPop()};
    if(fold)fold.onclick=()=>{cardOpen=!cardOpen;renderStationPop();const b=spop.querySelector(".sl,.mn");if(b)b.focus({preventScroll:true})};
    for(const s of spop.querySelectorAll("[data-stop]"))s.onclick=()=>pickStop(s.dataset.stop,t);
    if(had)(fl||spop).focus({preventScroll:true});return}
  spop.classList.remove("slim");
  const lines=ORDER.filter(k=>rec.lines.has(k)),on=isFav(rec.id),kind=rec.stop?"stop":"station",max=rec.stop?BSTOP_MAX:FAV_MAX,full=!on&&(rec.stop?savedStops:FAV.ids).length>=max;   // CTA's full station name in the title
  const html=`<button class="x" aria-label="Close ${kind}">×</button><div class="nm" id="spopName">${esc(rec.full)}</div><div class="ln">${rec.stop?rec.rts.map(r=>rtBadge(r,rec.pace)).join("")+`<span class="atssub">${rec.dir?rec.dir+" ":""}${rec.pace?"Pace bus":rec.dir?"bus":"Bus"} stop</span>`:lines.map(bullet).join("")}</div>`
    +(rec.stop?stopCard(rec):stationSchedule(rec,3)+xferHTML(rec))
    +`<button class="star" aria-pressed="${on}" ${full?"disabled":""}>${on?"★ Saved":"☆ Save "+kind}</button>`
    +(full?`<div class="note">You can save up to ${max} ${rec.stop?"bus stops":"stations"}. Remove one to save this.</div>`:on?`<div class="note">Click again to remove it.</div>`:"");
  if(html===spopSig)return;spopSig=html;spop.innerHTML=html;labelsDirty=true;
  for(const b of spop.querySelectorAll(".xf button"))b.onclick=()=>{const r=STN.get(b.dataset.id);if(r){const z=Math.min(vb.w,FIT_W*.12),ra=cw()/ch();flyTo({x:r.xy[0]-z/2,y:r.xy[1]-z/ra/2,w:z,h:z/ra});openStationPop(r)}};
  spop.querySelector(".x").onclick=closeStationPop;spop.querySelector(".star").onclick=()=>toggleFav(rec)}
// transfers: to the other system, and CTA walks between two stations, from the checked list only (data/transfers.json)
function xferHTML(rec){const btn=r=>`<button data-id="${esc(r.id)}" title="Show ${esc(r.full)}">${ORDER.filter(k=>r.lines.has(k)).map(bullet).join("")}<span>${esc(r.label)}</span></button>`;
  const xs=(XFER.get(rec.id)||[]).map(id=>STN.get(id)).filter(Boolean);
  const ws=XLINKS.filter(x=>x.kind==="cc"&&(x.a===rec||x.b===rec)).map(x=>x.a===rec?x.b:x.a);
  let h="";
  if(xs.length)h+=`<div class="xf"><span class="kick2">${rec.sys==="metra"?"Transfer to the L":"Transfer to Metra"}</span>${xs.map(btn).join("")}</div>`;
  if(ws.length)h+=`<div class="xf"><span class="kick2">Free walking transfer</span>${ws.map(btn).join("")}</div>`;
  return h}
function placeStationPop(){if(!spopRec)return;if(isNarrow()){spop.style.transform="";spop.style.maxHeight="";return}
  const I=uiInsets(),W=cw(),H=ch(),mh=Math.max(160,H-I.top-I.cardBot-12)+"px";if(spop.style.maxHeight!==mh)spop.style.maxHeight=mh;   // a tall sheet scrolls inside the space between header and line bar
  const sx=cw()/vb.w,sy=ch()/vb.h,px=(spopRec.xy[0]-vb.x)*sx,py=(spopRec.xy[1]-vb.y)*sy,w=spop.offsetWidth,h=spop.offsetHeight;
  let x=px+18,y=py-24;if(x+w>W-12)x=px-18-w;if(ATS&&spopRec.id===ATS.hub&&atsAlpha>.5)x=12;   // at the airport: out of the way, on the left
  if(spopRec.t&&riding(spopRec.t)){x=W/2+70;y=lowRide()?scr(spopRec.t.shown)[1]+34:H*.62-h/2}   // riding along: beside the train, like an L train's card
  x=Math.max(12,Math.min(W-w-12,x));y=Math.max(I.top,Math.min(H-I.cardBot-h-6,y));   // always inside the window, clear of the header and line bar
  const tf=`translate(${x.toFixed(0)}px,${y.toFixed(0)}px)`;if(tf!==spop.style.transform){spop.style.transform=tf;labelsDirty=true}}
spop.addEventListener("pointerdown",e=>e.stopPropagation());
for(const q of document.querySelectorAll(".pnl"))q.addEventListener("transitionend",e=>{if(e.target===q&&(e.propertyName==="scale"||e.propertyName==="translate"))labelsDirty=true});   // re-place labels once a panel settles

/* ---- find a station: / or the magnifier. Matches the start of a name first, then anywhere in it ---- */
const search=$("search"),sInput=$("sq"),sList=$("sres"),searchBtn=$("searchBtn");
const normQ=s=>String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();
let sHits=[],sIdx=0,searchBack=null;
function runSearch(){const q=normQ(sInput.value);sIdx=0;if(q)nearReset();
  if(!q&&!nearOn){sHits=[NEAR];sList.innerHTML=`<li role="option" id="sr0" class="nearrow" data-i="0" aria-selected="true"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="5.4"/><path d="M10 1.8v2.8M10 15.4v2.8M1.8 10h2.8M15.4 10h2.8M10 10h.01"/></svg><span class="sn">Stations near me<small>Your location stays on this device</small></span></li>`
    +`<li class="sh-hint">Or type a station, like Belmont${glOn?", or a bus stop&rsquo;s streets, like Damen Addison":" or Ogilvie"}</li>`;sInput.setAttribute("aria-activedescendant","sr0");return}
  const sc=r=>{const a=normQ(r.label),f=normQ(r.full);return a.startsWith(q)?0:f.startsWith(q)?1:(" "+f).includes(" "+q)?2:f.includes(q)?3:9};
  const[near,nearBus]=nearOn?nearHits():[];
  sHits=near||STATIONS.map(r=>[sc(r),r]).filter(x=>x[0]<9).sort((a,b)=>a[0]-b[0]||a[1].label.localeCompare(b[1].label)).slice(0,8).map(x=>x[1]);
  const trains=sHits.length,found=!near&&glOn?findStops(sInput.value):[],more=found.length-8;sHits.push(...nearBus||found.slice(0,8).map(s=>stopRec(s.row)));
  const busNote=!glOn||bstops&&!bstopsErr?"":bstopsErr?`${bstops?"Some bus":"Bus"} stops didn&rsquo;t load. Close this and try again.`:"Getting bus stops…";
  sList.innerHTML=(sHits.length?sHits.map((r,i)=>(i===trains?`<li class="sh-kick kick2" role="presentation">Bus stops</li>`:"")+`<li role="option" id="sr${i}" data-i="${i}" aria-selected="${i===0}">`
      +`<span class="sn">${esc(r.full)}${r.stop?`<small>${r.dir}</small>`:""}${near?`<small>${fmtMi(milesTo(r.xy))} away</small>`:""}</span><span class="sb">${r.stop?r.rts.slice(0,5).map(x=>rtBadge(x,r.pace)).join("")+(r.rts.length>5?`<small>+${r.rts.length-5}</small>`:""):ORDER.filter(k=>r.lines.has(k)).map(bullet).join("")}</span></li>`).join("")
    :busNote?"":`<li class="sh-hint">No station${glOn?" or bus stop":""} matches “${esc(sInput.value.trim())}”. Try part of the name, like “Fuller” or “Union”.</li>`)
    +(more>0?`<li class="sh-hint">${more} more bus stops match. Add the cross street.</li>`:"")+(busNote?`<li class="sh-hint">${busNote}</li>`:"");
  if(sHits.length)sInput.setAttribute("aria-activedescendant","sr0");else sInput.removeAttribute("aria-activedescendant")}
function markSearch(){[...sList.querySelectorAll("[role=option]")].forEach((li,i)=>li.setAttribute("aria-selected",String(i===sIdx)));
  sInput.setAttribute("aria-activedescendant","sr"+sIdx);const li=$("sr"+sIdx);if(li)li.scrollIntoView({block:"nearest"})}
function pickSearch(i){const r=sHits[i];if(!r)return;if(r.near){findNear();return}closeSearch(false);closeAlerts();if(selected)closeCard();stopFollowing();
  flyTo(viewOf(r,FIT_W*.22));
  setTimeout(()=>{if(spopRec!==r){openStationPop(r);spopBack=searchBtn}},reduceMotion()?0:680)}
function openSearch(){searchBack=document.activeElement;closeAlerts();closeSndMenu();
  if(isNarrow()){search.style.left="8px";search.style.right="8px";search.style.top=(document.querySelector(".top").getBoundingClientRect().bottom+6)+"px"}
  else{const b=searchBtn.getBoundingClientRect();search.style.right="";search.style.left=Math.max(8,b.left-6)+"px";search.style.top=(b.bottom+8)+"px"}
  search.classList.add("on");searchBtn.setAttribute("aria-expanded","true");sInput.value="";nearReset();runSearch();if(glOn)loadStops().then(()=>{if(search.classList.contains("on"))runSearch()});sInput.focus({preventScroll:true})}
function closeSearch(refocus){if(!search.classList.contains("on"))return;search.classList.remove("on");nearAsk++;searchBtn.setAttribute("aria-expanded","false");
  if(refocus!==false&&searchBack&&searchBack.focus)searchBack.focus({preventScroll:true})}
searchBtn.onclick=e=>{e.stopPropagation();search.classList.contains("on")?closeSearch():openSearch()};
sInput.addEventListener("input",runSearch);
sInput.addEventListener("keydown",e=>{
  if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();if(!sHits.length)return;sIdx=(sIdx+(e.key==="ArrowDown"?1:sHits.length-1))%sHits.length;markSearch()}
  else if(e.key==="Enter"){e.preventDefault();pickSearch(sIdx)}
  else if(e.key==="Escape"){e.preventDefault();e.stopPropagation();closeSearch()}});
sList.addEventListener("click",e=>{const li=e.target.closest("[data-i]");if(li)pickSearch(+li.dataset.i)});
search.addEventListener("pointerdown",e=>e.stopPropagation());
document.addEventListener("pointerdown",e=>{if(search.classList.contains("on")&&!e.target.closest("#search,#searchBtn"))closeSearch(false)});

/* ---- the board ---- */
const board=$("board"),fstrip=$("fstrip");let boardSig="";
function closeBoardSheet(){if(document.body.classList.contains("boardsheet")){document.body.classList.remove("boardsheet");labelsDirty=true}}
function boardRows(rec,seen){return rec.stop?stopSections(rec,2,seen?60000:undefined):arrivalSections(rec,2)}
const stopCard=rec=>{const r=stopSections(rec,6,30000);return r.msg?`<div class="fav none" style="padding:0;border:0">${r.msg}</div>`:r.html+aboutTimes(rec.pace?"Minutes are Pace&rsquo;s live predictions for this stop.":"Minutes are CTA&rsquo;s live predictions for this stop. They cover about the next 30 minutes.")};
let boardOpenEmpty=false;                                                  // an empty board stays tucked into the ★ until you open it
function renderBoard(){
  const favs=favRecs(),narrow=isNarrow(),min=(FAV.min||(!favs.length&&!boardOpenEmpty))&&!narrow;
  document.body.classList.toggle("hasfav",favs.length>0);
  if(!board.classList.contains("fly"))board.classList.toggle("min",min);
  document.body.classList.toggle("favmin",min);
  let src="",body;const seen=narrow?document.body.classList.contains("boardsheet"):!min;
  if(!favs.length){const old=oldFavs();body=`<p class="bmsg">Tap or click any station on the map, then ☆ Save station. Up to ${FAV_MAX}.</p>`
    +(old.length?`<p class="bmsg"><button class="imp">Bring in ${old.length===1?"your station":"your "+old.length+" stations"} from CTABot and MetraBot</button></p>`:"")}
  else body=favs.map(rec=>{const r=boardRows(rec,seen);if(r.src)src=src||r.src;
    return`<div class="fav" data-id="${esc(rec.id)}"><div class="fn"><button class="go" title="Show ${esc(rec.full)} on the map">${esc(rec.label)}</button>${rec.stop?`<small>${rec.dir}</small>`:""}`
      +`<button class="rm" aria-label="Remove ${esc(rec.full)} from your stations" title="Remove">×</button></div>`
      +(r.html||`<div class="none">${r.msg}</div>`)+`</div>`}).join("");
  const foot=!favs.length?"":mode==="sim"?"Simulated trains, not live data.":src==="pred"?aboutTimes("Minutes are CTA's live predictions. Faded times are from the schedule: no train is reporting for them yet."):"";
  const html=`<div class="bh"><span class="kick2">★ Your stations</span>${favs.length?`<span class="cnt">${savedStops.length?favs.length:favs.length+"/"+FAV_MAX}</span>`:""}`
    +(mode==="sim"?`<span class="simtag">Simulated</span>`:"")
    +`<button class="col" aria-label="${narrow?"Close your stations":"Tuck your stations into the ★ button"}" title="${narrow?"Close":"Tuck into ★"}">${narrow?"×":"▴"}</button></div>`
    +`<div class="bl">${body}</div>${foot?`<div class="bf">${foot}</div>`:""}`;
  if(html===boardSig)return;boardSig=html;board.innerHTML=html;labelsDirty=true;
}
board.addEventListener("pointerdown",e=>e.stopPropagation());
board.addEventListener("click",e=>{
  if(e.target.closest(".imp")){FAV.ids=oldFavs();saveFav();boardSig="";renderBoard();refit();arrivalsTick();return}   // copies only: CTABot's and MetraBot's own lists stay as they are
  if(e.target.closest(".col")){if(isNarrow()){closeBoardSheet();return}if(!favRecs().length){boardOpenEmpty=false;boardSig="";renderBoard();refit();favBtn.focus({preventScroll:true});return}setBoardMin(true);return}
  const f=e.target.closest(".fav");if(!f)return;const rec=favRecs().find(r=>r.id===f.dataset.id);if(!rec)return;
  if(e.target.closest(".rm")){toggleFav(rec);return}
  if(e.target.closest(".go")){closeBoardSheet();stopFollowing();flyTo(viewOf(rec,FIT_W*.45));setTimeout(()=>openStationPop(rec),reduceMotion()?0:680)}});
/* desktop: the board tucks into the ★ next to the title, and grows back out of it */
const favBtn=$("favBtn");
function boardAtStar(){return"scale(.86)"}   // shrink into its own top corner
let boardAnim=0;
function setBoardMin(min){clearTimeout(boardAnim);
  if(min===FAV.min&&!board.classList.contains("fly"))return;
  FAV.min=min;saveFav();boardSig="";
  if(reduceMotion()){board.classList.remove("fly");renderBoard();refit();if(min)favBtn.focus({preventScroll:true});return}
  if(min){document.body.classList.add("favmin");board.classList.add("fly");board.style.transform=boardAtStar();board.style.opacity="0";
    favBtn.classList.add("catch");setTimeout(()=>favBtn.classList.remove("catch"),900);
    boardAnim=setTimeout(()=>{board.classList.remove("fly");board.style.transform=board.style.opacity="";renderBoard();refit()},330)}
  else{board.classList.remove("min");renderBoard();board.style.transform=boardAtStar();board.style.opacity="0";void board.offsetWidth;
    board.classList.add("fly");requestAnimationFrame(()=>{board.style.transform="";board.style.opacity=""});
    boardAnim=setTimeout(()=>{board.classList.remove("fly");refit()},350)}
}
favBtn.onclick=e=>{e.stopPropagation();if(isNarrow()){closeStationPop();if(selected)closeCard();document.body.classList.add("boardsheet");boardSig="";renderBoard();return}
  if(!favRecs().length){boardOpenEmpty=!boardOpenEmpty;if(boardOpenEmpty&&FAV.min){FAV.min=false;saveFav()}boardSig="";renderBoard();refit();return}setBoardMin(!FAV.min)};

/* phone: your saved stations and stops along the bottom, each with its next trains each way, no taps needed (more than
   fit take turns); tap for the whole board. With none saved it is one big button that opens the search. */
let stripIdx=0,stripT=0;
function stripTimes(rec,cap){if(mode==="sim")return{msg:"Arrival times show for live trains only"};
  const cell=(badge,to,when,pred)=>`<span class="arr${pred?" pred":""}">${badge}<span class="to">${esc(to||"")}</span><span class="when"><b>${when}</b></span></span>`;
  if(rec.stop){const f=stopTimes(rec,60000),next=(f.next||[]).filter(n=>busDue(n.t));
    return next.length?{cells:next.slice(0,2).map(n=>cell(rtBadge(n.rt,rec.pace),n.to,busMins(n.t)))}:{msg:f.err?"Bus times aren&rsquo;t answering":f.next?"No buses on the way":"Getting bus times…"}}
  if(rec.sys==="metra"&&M_DOWNTOWN.has(rec.id)){const now=serverNow()/1000,b=departuresAt(rec,now,30);if(!b)return{msg:"Getting Metra&rsquo;s timetable…"};   // a downtown terminal: its departures
    const go=b.filter(x=>!x.cx).slice(0,cap);return go.length?{cells:go.map(x=>{const m=Math.round((x.tm-now)/60);return cell(bullet(x.key),x.dest,m<=0?"Due":m+" min",!x.pred)})}:{msg:"No Metra departures in the next 3 hours"}}
  const a=upcoming(rec),nowMs=serverNow();if(!a)return{msg:"Getting arrival times…"};if(a.err||metraOut(rec))return{msg:"Arrival times aren&rsquo;t answering"};
  let ways=new Map();for(const e of a.etas){const k=API_KEY[e.line]||METRA_KEY[e.line];if(!k)continue;const way=ORDER.indexOf(k)+100+platformHead(e.platform);if(!ways.has(way))ways.set(way,[]);ways.get(way).push({...e,k,way})}
  const leaving=[...ways].filter(([w])=>!w.endsWith("Arriving here"));if(leaving.length)ways=new Map(leaving);     // trains ending their run here are no use to someone waiting
  const each=[...ways.values()],show=each.length===1?each[0].slice(0,2):each.map(w=>w[0]).sort((x,y)=>x.arrives_at-y.arrives_at).slice(0,cap).sort((x,y)=>x.way<y.way?-1:1);   // the soonest ones, always in the same order
  return show.length?{cells:show.map(e=>cell(bullet(e.k),e.dest,etaWhen(e,nowMs),e.scheduled)),more:Math.max(0,each.length-cap)}:{msg:"No trains on the way"}}
function tickStrip(){if(!isNarrow())return;const favs=favRecs(),per=sideSheet()?1:ch()<700?2:3,cap=sideSheet()||cw()<360?2:4,pages=Math.ceil(favs.length/per)||1;
  if(pages>1&&++stripT>=8){stripT=0;stripIdx++}const page=stripIdx%pages;fstrip.classList.toggle("find",!favs.length);
  const html=!favs.length?searchBtn.innerHTML+"<b>Find my station</b>":favs.slice(page*per,page*per+per).map((rec,i)=>{const r=stripTimes(rec,cap);
    return`<span class="fs"><span class="s">★ ${esc(rec.label)}${rec.dir?` <small>${rec.dir}</small>`:""}${r.more?` <small>+${r.more} more</small>`:""}${pages>1&&!i?`<small class="n">${page+1}/${pages}</small>`:""}</span>${r.msg?`<span class="i">${r.msg}</span>`:`<span class="cs">${r.cells.join("")}</span>`}</span>`}).join("");
  if(fstrip.dataset.h===html)return;const turned=fstrip.dataset.p&&fstrip.dataset.p!==String(page);fstrip.dataset.h=html;fstrip.dataset.p=page;
  if(!turned||reduceMotion()){fstrip.innerHTML=html;return}
  fstrip.classList.add("swap");setTimeout(()=>{fstrip.innerHTML=fstrip.dataset.h;fstrip.classList.remove("swap")},200)}
// the buttons sit on top of it, whatever its height; the map makes room too, unless you've already moved it
let stripH=0,homeView=null;
function goHome(){homeView=fitAll();FIT_W=homeView.w;Object.assign(vb,homeView)}
new ResizeObserver(()=>{const h=fstrip.offsetHeight;document.body.style.setProperty("--fsh",(h?h+8:0)+"px");labelsDirty=true;
  if(!h||h===stripH||!homeView)return;stripH=h;insets=null;if(!chase&&!camAnim&&["x","y","w"].every(k=>vb[k]===homeView[k]))goHome();else refit()}).observe(fstrip);
fstrip.addEventListener("pointerdown",e=>e.stopPropagation());
fstrip.onclick=()=>{if(!favRecs().length){openSearch();return}closeStationPop();if(selected)closeCard();document.body.classList.add("boardsheet");boardSig="";renderBoard()};

/* ---- ambient: after 10 s with no input the controls step back (idle); after 90 s (15 s on a phone) they go away
   altogether (ambient mode): what stays is the map, the trains, the name, Live and the data-as-of stamp, plus the train
   of the moment's caption. Any touch, click, scroll or key brings everything straight back. ---- */
let lastInput=Date.now();
const AMBIENT_MS=90000,AMBIENT_PHONE_MS=15000;
for(const ev of["pointermove","pointerdown","keydown","wheel","touchstart"])addEventListener(ev,()=>{lastInput=Date.now();
  if(document.body.classList.contains("idle")||document.body.classList.contains("ambient")){document.body.classList.remove("idle","ambient");labelsDirty=true}},{passive:true,capture:true});
function tickIdle(){const busy=introOpen||welcomeOpen||$("apanel").classList.contains("on")||sndMenu.classList.contains("on")||$("search").classList.contains("on")||(spopRec&&!rideCard())||document.body.classList.contains("boardsheet")||(selected&&!(chase&&selected===chase.t));
  const quiet=Date.now()-lastInput;
  document.body.classList.toggle("idle",!busy&&quiet>10000);
  const amb=!busy&&quiet>(matchMedia("(pointer:coarse)").matches?AMBIENT_PHONE_MS:AMBIENT_MS);
  if(amb!==document.body.classList.contains("ambient")){document.body.classList.toggle("ambient",amb);labelsDirty=true}}
renderBoard();

/* ---- the ticker along the top bar ----
   News first, then what the map shows, then a line about the time of day: delays CTA reports, serious alerts in the
   agencies' own words, the next train at each saved station, counts read off the live map, and what's true by CTA's
   schedule at this hour (Purple Line Express runs only at weekday rush; the Red and Blue Lines run all night).
   Nothing here is guessed. Each item is worked out as it comes on, so it's never more than a pass old. */
const MOOD_WEEKDAY=[
  [240,330,["The first trains of the morning are rolling out.", "Most lines are making their first runs of the day.", "Early trains, quiet platforms.", "The Red and Blue Lines ran all night. Everything else is waking up."]],
  [330,420,["The morning rush is building.", "More trains joining the map every few minutes.", "Commuters are starting to head downtown.", "Purple Line Express is starting its morning runs."]],
  [420,570,["Rush hour: Purple Line Express is running to the Loop.", "Brown Line trains are lining up into the Loop.", "Rush hour: trains every few minutes on the Red and Blue.", "Morning rush. Packed trains headed downtown.", "The busiest part of the morning on the L."]],
  [570,630,["The morning rush is easing off.", "Purple Line Express is wrapping up for the morning.", "Fewer trains now as the rush winds down."]],
  [630,870,["Purple Line is shuttling between Linden and Howard.", "A calmer stretch between the rushes.", "Midday on the L. Easier to find a seat.", "Steady trains in both directions."]],
  [870,960,["The evening rush is starting to build.", "Purple Line Express is starting its evening runs.", "People are starting to head home."]],
  [960,1110,["Purple Line Express is heading back to Evanston.", "Loop trains are circling and heading home.", "Evening rush. Crowded trains leaving the Loop.", "Rush hour: trains every few minutes on the Red and Blue."]],
  [1110,1170,["The evening rush is winding down.", "Fewer trains now as the rush fades.", "The last Purple Line Express runs are heading out."]],
  [1170,1380,["A quieter evening on the L.", "Longer gaps between trains tonight.", "Purple Line is back to Linden–Howard shuttles.", "Evening trains, easy rides home."]],
  [1380,1470,["Most lines are wrapping up for the night.", "The last trains on several lines are heading out.", "Owl service soon: only the Red and Blue Lines run all night."]]];   // [from, to) in minutes after midnight
const MOOD_WEEKEND=[
  [240,540,["Weekend morning on the L.", "A slow weekend start.", "Purple Line is shuttling between Linden and Howard.", "Weekend trains are getting going."]],
  [540,1080,["Weekend service on the L.", "A good day for a trip downtown.", "Weekend trains, roomier rides.", "Purple Line is shuttling between Linden and Howard."]],
  [1080,1380,["A weekend evening on the L.", "Trains heading in for the night out.", "Evening trains, lighter service."]],
  [1380,1470,["Late weekend night. Most lines wrap up soon.", "Owl service soon: only the Red and Blue Lines run all night.", "The last trains on several lines are heading out."]]];
const MOOD_NIGHT=["Owl service: only the Red and Blue Lines run all night.", "Overnight on the L: the Red and Blue are still running.", "Everything else is parked until morning.", "A quiet night on the L."];
const moodEl=$("mood"),moodTxt=moodEl.querySelector(".mt"),dayFmt=new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",weekday:"short"});
const chiFmt=new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
function chiParts(ms){const p={};for(const x of chiFmt.formatToParts(new Date(ms)))p[x.type]=x.value;return p}
const LOOP_C=(()=>{const c=geo(41.8818,-87.6298),e=geo(41.8818,-87.6250);return{c,r:Math.hypot(e[0]-c[0],e[1]-c[1])*1.25}})();
// numbers straight off the live map
function liveStats(live,mlive=[]){
  const by={};for(const t of live)by[t.L.key]=(by[t.L.key]||0)+1;
  const top=ORDER.filter(k=>by[k]).sort((a,b)=>by[b]-by[a])[0];
  const loop=live.filter(t=>Math.hypot(t.shown[0]-LOOP_C.c[0],t.shown[1]-LOOP_C.c[1])<LOOP_C.r).length;
  const ohare=live.filter(t=>t.L.key==="blue"&&t.cta&&/o'?hare/i.test(t.cta.dest||"")).length;
  const out=[`${live.length} trains on the L right now.`];
  if(top&&by[top]>=3){const to={};for(const t of live)if(t.L.key===top&&t.cta&&t.cta.dest)to[t.cta.dest]=(to[t.cta.dest]||0)+1;   // the busiest line, by where its trains are headed
    out.push(`The ${LINES[top].name} is the busiest: ${by[top]} trains`+(Object.keys(to).length===2?`, ${Object.entries(to).map(([d,n])=>`${n} to ${d}`).join(" and ")}.`:"."))}
  if(loop>=12)out.push(`A busy moment in the Loop: ${loop} trains in and around it.`);else if(loop>=4)out.push(`${loop} trains around the Loop right now.`);
  if(ohare>=2&&top!=="blue")out.push(`${ohare} Blue Line trains heading to O'Hare.`);
  // Metra, from its own feed: how many are out, the busiest line, and how many are 6+ minutes late (Metra's on-time line)
  if(mEverLoaded&&Date.now()-mLastOk<3*METRA_POLL&&mlive.length){
    const mb={};for(const t of mlive)mb[t.L.key]=(mb[t.L.key]||0)+1;
    const mtop=METRA_ORDER.filter(k=>mb[k]).sort((a,b)=>mb[b]-mb[a])[0];
    const lates=mlive.filter(t=>t.cta&&t.cta.delay>=360).sort((a,b)=>b.cta.delay-a.cta.delay),late=lates.length,worst=late&&`${Math.round(lates[0].cta.delay/60)} min on ${lates[0].L.name}`;
    out.push(mlive.length===1?"One Metra train out across the region.":`${mlive.length} Metra trains out across the region.`);
    if(mtop&&mb[mtop]>=3)out.push(`${LINES[mtop].name} has the most Metra trains out: ${mb[mtop]}.`);
    out.push(late===0?"Every Metra train reporting is within 6 minutes of its time.":late===1?`One Metra train is running 6 or more minutes late: ${worst}.`:`${late} Metra trains are running 6 or more minutes late, the most ${worst}.`)}
  return out}
function clockLine(now){const p=chiParts(now);let m=+p.hour*60+ +p.minute;
  const late=m<30,wd=dayFmt.format(new Date(late?now-3600e3:now)),weekend=wd==="Sat"||wd==="Sun";if(late)m+=1440;   // after midnight still counts as the night before until 12:30 AM
  const q=(weekend?MOOD_WEEKEND:MOOD_WEEKDAY).find(([a,b])=>m>=a&&m<b),l=q?q[2]:MOOD_NIGHT;return l[Math.floor(Math.random()*l.length)]}
function tickerItems(){const now=Date.now();if(mode==="sim"||!feedHealthy())return[clockLine(now)];
  const out=[],live=trains.filter(t=>!t.stale&&!t.gone&&t.L.sys!=="metra"),mlive=trains.filter(t=>!t.stale&&!t.gone&&t.L.sys==="metra");
  for(const k of ORDER){const n=live.filter(t=>t.L.key===k&&t.cta&&t.cta.delayed).length;if(n)out.push(`${LINES[k].name}: CTA reports ${n===1?"a train":n+" trains"} delayed.`)}
  for(const a of(alerts||[]).filter(a=>a.serious&&a.header&&!(a.start>now/1000)).slice(0,2))out.push(`${SYS_NAME[a.sys]} alert: ${a.header.length>110?a.header.slice(0,108).replace(/\s+\S*$/,"")+"…":a.header}`);
  for(const rec of FAV.ids.map(id=>STN.get(id)).filter(Boolean)){const a=upcoming(rec),e=a&&!a.err&&a.etas&&a.etas[0],k=e&&(API_KEY[e.line]||METRA_KEY[e.line]);   // the time, not the minutes: those would be wrong by the time it has crossed the screen
    if(k&&e.arrives_at)out.push(`★ ${rec.label}: next is the ${LINES[k].name}${e.dest?` to ${e.dest}`:""}, ${fmtClock(e.arrives_at/1000)}.`)}
  if(live.length)out.push(...liveStats(live,mlive));out.push(clockLine(now));return out}
// a real ticker: items come on at the right, cross to the left and drop off, one after another
const TICK_SPEED=42,TICK_STILL=9000;                                      // pixels a second; how long each one stays put with reduced motion
let tickQ=[],tickX=0,tickW=0,tickAt=0;
function nextTick(){if(!tickQ.length)tickQ=tickerItems();const x=tickQ.shift(),k=ORDER.find(k=>x.includes(LINES[k].name)),s=document.createElement("span");
  s.className="ti";s.innerHTML=(k?`<i style="background:${LINES[k].color}"></i>`:"")+esc(x);moodTxt.appendChild(s);return s.w=s.offsetWidth}
function moodFrame(dt){
  const W=moodEl.clientWidth;if(!W||document.hidden)return;
  if(reduceMotion()){const now=performance.now();if(now-tickAt<TICK_STILL&&moodTxt.firstChild)return;tickAt=now;tickW=tickX=0;moodTxt.textContent="";moodTxt.style.transform="";nextTick();return}
  if(!moodTxt.firstChild)tickX=W*.6;
  if(!hoverStop.matches||!moodEl.matches(":hover"))tickX-=TICK_SPEED*dt;   // hold it with the mouse to read it
  while(tickX+tickW<W+40)tickW+=nextTick();
  for(let f=moodTxt.firstChild;f&&tickX+f.w<0;f=moodTxt.firstChild){tickX+=f.w;tickW-=f.w;f.remove()}
  moodTxt.style.transform=`translateX(${tickX.toFixed(1)}px)`}
const hoverStop=matchMedia("(hover:hover)");
new ResizeObserver(()=>document.documentElement.style.setProperty("--toph",Math.round(document.querySelector(".top").getBoundingClientRect().height)+"px")).observe(document.querySelector(".top"));
