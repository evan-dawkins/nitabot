/* =====================================================================
   CHRISTMAS (December 24 and 25, Chicago time, every year)
   Snow, header lights, Santa hats and a greeting on the lake. Looks only, and self-contained: it reads `trains` (to hang
   a hat in each marker) and adds or removes its own elements. To drop the theme, delete src/holiday/ and its two lines in PARTS.
   ?xmas=1 forces it on and ?xmas=0 off. Desk Glance shows classic.html, frozen without it.
   ===================================================================== */
{
  const force=new URLSearchParams(location.search).get("xmas");
  const chiDay=new Intl.DateTimeFormat("en-US",{timeZone:"America/Chicago",month:"numeric",day:"numeric"});
  const isXmas=()=>force==="1"||force!=="0"&&/^12\/2[45]$/.test(chiDay.format(new Date()));
  const calm=matchMedia("(prefers-reduced-motion: reduce)");
  let on=false,bits=[],hatTimer=0,snow=null,raf=0,lastDraw=0;

  // ---- snow: one canvas over the map and under every panel, about 30 frames a second
  const FLAKES=Array.from({length:90},(_,i)=>({x:Math.random(),y:Math.random(),kind:i%9===0?2:i%3?0:1,ph:Math.random()*6.3,v:.8+Math.random()*.4}));
  const FALL=[16,24,30],R=[1.3,2.1,4.2];                                  // px a second, and radius, for small, medium and six-armed flakes
  function drawSnow(now){
    raf=requestAnimationFrame(drawSnow);
    if(now-lastDraw<30)return;
    const dt=Math.min(.1,(now-lastDraw)/1000);lastDraw=now;
    const W=innerWidth,H=innerHeight,c=snow.getContext("2d");
    if(snow.width!==W||snow.height!==H){snow.width=W;snow.height=H}         // one canvas pixel per CSS pixel even on sharp screens: soft flakes, a quarter of the work
    else c.clearRect(0,0,W,H);
    const paths=[new Path2D,new Path2D,new Path2D],n=isNarrow()?35:FLAKES.length;
    for(let i=0;i<n;i++){const f=FLAKES[i],r=R[f.kind],p=paths[f.kind];
      f.y+=FALL[f.kind]*f.v*dt/H;if(f.y>1.02){f.y=-.02;f.x=Math.random()}
      const x=f.x*W+Math.sin(now/2600+f.ph)*14,y=f.y*H;
      if(f.kind<2){p.moveTo(x+r,y);p.arc(x,y,r,0,6.3)}
      else for(let a=0;a<3;a++){const t=f.ph+now/9000+a*Math.PI/3,dx=Math.cos(t)*r,dy=Math.sin(t)*r;p.moveTo(x-dx,y-dy);p.lineTo(x+dx,y+dy)}}
    c.lineCap="round";
    if(document.documentElement.dataset.theme==="light"&&!document.body.classList.contains("satmode")){   // light map: a soft icy-blue edge, or white snow wouldn't show
      c.globalAlpha=.5;c.fillStyle=c.strokeStyle="#7FA3C4";c.lineWidth=1.6;
      for(const p of paths.slice(0,2)){c.fill(p);c.stroke(p)}
      c.lineWidth=3;c.stroke(paths[2])}
    c.globalAlpha=.85;c.fillStyle=c.strokeStyle="#fff";c.fill(paths[0]);c.fill(paths[1]);c.lineWidth=1.3;c.stroke(paths[2])}
  function syncSnow(){
    const want=on&&!calm.matches;
    if(want&&!snow){snow=document.createElement("canvas");snow.id="xsnow";snow.setAttribute("aria-hidden","true");$("stage").after(snow)}
    if(!want&&snow){snow.remove();snow=null}
    cancelAnimationFrame(raf);raf=0;
    if(snow&&!document.hidden){lastDraw=performance.now();raf=requestAnimationFrame(drawSnow)}}

  // ---- hats: worn at the back of the marker, so the nose still shows the way and the line's colour stays in view
  function hatTrains(){for(const t of trains)if(!t.xhat){
    const g=t.xhat=el("g",{class:"xhat"},t.inner);
    el("path",{class:"r",d:"M-2,-5.2Q-9.5,-5 -13.6,1.4Q-8,.6 -2,5.2Z"},g);
    el("rect",{class:"w",x:-3.6,y:-6.3,width:3.4,height:12.6,rx:1.7},g);
    el("circle",{class:"w",cx:-13.8,cy:1.8,r:2.1},g);
    if(t.badge)santa(el("g",{transform:`translate(${t.plate[0]-18} ${-t.plate[1]-10.5})`},t.xhat2=el("g",{class:"xhat"},t.badge)))}}      // on a sign it sits upright, like the one in the header
  function santa(p){const h=el("g",{transform:"rotate(-16 10 11)"},p);
    el("path",{class:"r",d:"M4,11.5Q6,3 13,1.6Q18.5,2.4 20,8Q17,6.4 15.6,7.2Q17,9 17,11.5Z"},h);
    el("rect",{class:"w",x:2.4,y:10.4,width:16,height:3.8,rx:1.9},h);
    el("circle",{class:"w",cx:20,cy:8.6,r:2.1},h)}

  function setXmas(want){
    if(want===on)return;on=want;
    if(on){
      const lights=document.createElement("i");lights.className="xlights";lights.setAttribute("aria-hidden","true");
      document.querySelector(".top").append(lights);
      const hat=el("svg",{class:"xhat",viewBox:"0 0 21 17","aria-hidden":"true"},document.querySelector(".mark b"));
      santa(hat);
      bits=[lights,hat];
      const lake=document.querySelector(".lakelbl");                       // the greeting is written on the water, just offshore of the lake's name
      if(lake){const m=lake.cloneNode();m.setAttribute("class","xmerry");m.setAttribute("dy","-44");m.textContent="Merry Christmas";lake.after(m);bits.push(m)}
      hatTrains();hatTimer=setInterval(hatTrains,2000)}                    // new trains get theirs within 2 seconds
    else{
      clearInterval(hatTimer);for(const b of bits)b.remove();bits=[];
      for(const t of trains)if(t.xhat){t.xhat.remove();t.xhat=null;if(t.xhat2)t.xhat2.remove()}}
    syncSnow()}

  calm.addEventListener("change",syncSnow);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)setXmas(isXmas());syncSnow()});
  // the whole cost the rest of the year: one date check at the top of each minute (Chicago's midnight is always one of those)
  (function tick(){setXmas(isXmas());setTimeout(tick,60050-Date.now()%60000)})();
}
