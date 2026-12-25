/* =====================================================================
   CHRISTMAS (December 24 and 25, Chicago time, every year)
   Snow (in 3D on a ride), header lights, Santa hats and a greeting on the lake. Looks only, and self-contained: it reads `trains` (to hang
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
  /* a ride: the flakes are really out there, in the ride's own camera (scr in core/chase.js, plus a height). They fall to the
     ground, tumble, grow as they pass close by, and stay put in the air while the train moves and the view turns */
  const AIR=Array.from({length:1100},(_,i)=>({x:Math.random(),y:Math.random(),z:Math.random(),six:i%4===0,ph:Math.random()*6.3,v:.7+Math.random()*.6}));
  let deep=0,wind=[0,0],was=null;
  const wrap=v=>v-Math.floor(v);
  function airSnow(now,dt,W,H){
    const D=1.5*H,top=D*.85,B=Math.max(W,H)*1.6,k=W/vb.w,at=chase&&chase.t&&chase.t.shown,c=Math.cos(ROT.a),s=Math.sin(ROT.a),cp=Math.cos(PITCH),sp=Math.sin(PITCH);
    if(at){if(was){const dx=(at[0]-was[0])*k,dy=(at[1]-was[1])*k;if(Math.hypot(dx,dy)<40){wind[0]-=dx/B;wind[1]-=dy/B}}was=[at[0],at[1]]}else was=null;
    const far=[new Path2D,new Path2D],mid=[new Path2D,new Path2D],near=[new Path2D,new Path2D],n=isNarrow()?600:AIR.length;
    for(let i=0;i<n;i++){const f=AIR[i];f.z-=70*f.v*dt/top;if(f.z<0){f.z=1;f.x=Math.random();f.y=Math.random()}
      const gx=(wrap(f.x+wind[0])-.5)*B+Math.sin(now/1900+f.ph)*22,gy=(wrap(f.y+wind[1])-.5)*B,x=gx*c-gy*s,y=gx*s+gy*c+D*sp*.3,z=f.z*top,
        away=D-y*sp-z*cp;if(away<D*.13)continue;                              // behind the camera, or right on the lens
      const q=D/away,X=W/2+x*q,Y=H/2+(y*cp-z*sp)*q;if(X<-20||X>W+20||Y<-20||Y>H+20)continue;
      const r=Math.min(11,(f.six?2.9:1.6)*q)*Math.min(1,f.z*12,(1-f.z)*7),p=q<1.05?far:q<3?mid:near;if(r<.3)continue;   // it settles at the bottom and fades in at the top
      if(!f.six||r<2){p[0].moveTo(X+r,Y);p[0].arc(X,Y,r,0,6.3)}
      else{const flip=Math.cos(now/1100*f.v+f.ph*3),a0=f.ph+now/4000;
        for(let a=0;a<3;a++){const t=a0+a*Math.PI/3,dx=Math.cos(t)*r,dy=Math.sin(t)*r*flip;p[1].moveTo(X-dx,Y-dy);p[1].lineTo(X+dx,Y+dy)}}}
    return[[far,.55,1],[mid,.85,1.4],[near,.5,2]]}
  function drawSnow(now){
    raf=requestAnimationFrame(drawSnow);
    if(now-lastDraw<30)return;
    const dt=Math.min(.1,(now-lastDraw)/1000);lastDraw=now;
    const W=innerWidth,H=innerHeight,c=snow.getContext("2d");
    if(snow.width!==W||snow.height!==H){snow.width=W;snow.height=H}         // one canvas pixel per CSS pixel even on sharp screens: soft flakes, a quarter of the work
    else c.clearRect(0,0,W,H);
    const riding=glOn&&chase&&(chase.phase==="in"||chase.phase==="ride");
    deep=Math.max(0,Math.min(1,deep+(riding?dt:-dt)/1.6));                 // the flat snow and the ride's trade places as it swings in and out
    const edge=document.documentElement.dataset.theme==="light"&&!document.body.classList.contains("satmode");   // light map: a soft icy-blue edge, or white snow wouldn't show
    const paint=(dots,arms,alpha,w)=>{c.lineCap="round";
      if(edge){c.globalAlpha=alpha*.6;c.fillStyle=c.strokeStyle="#7FA3C4";c.lineWidth=1.6;c.fill(dots);c.stroke(dots);c.lineWidth=w+1.7;c.stroke(arms)}
      c.globalAlpha=alpha;c.fillStyle=c.strokeStyle="#fff";c.fill(dots);c.lineWidth=w;c.stroke(arms)};
    if(deep>0)for(const[p,a,w]of airSnow(now,dt,W,H))paint(p[0],p[1],a*deep,w);
    if(deep===1)return;
    const dots=new Path2D,arms=new Path2D,n=isNarrow()?35:FLAKES.length;
    for(let i=0;i<n;i++){const f=FLAKES[i],r=R[f.kind];
      f.y+=FALL[f.kind]*f.v*dt/H;if(f.y>1.02){f.y=-.02;f.x=Math.random()}
      const x=f.x*W+Math.sin(now/2600+f.ph)*14,y=f.y*H;
      if(f.kind<2){dots.moveTo(x+r,y);dots.arc(x,y,r,0,6.3)}
      else for(let a=0;a<3;a++){const t=f.ph+now/9000+a*Math.PI/3,dx=Math.cos(t)*r,dy=Math.sin(t)*r;arms.moveTo(x-dx,y-dy);arms.lineTo(x+dx,y+dy)}}
    paint(dots,arms,.85*(1-deep),1.3)}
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
