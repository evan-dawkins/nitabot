/* =====================================================================
   3D TRAINS for the new map: original models, built from boxes, with no agency marks. An 'L' train is stainless cars with a
   coloured cab at each end; a Metra train is a diesel locomotive and taller two-level coaches; O'Hare's airport train is
   three small white cars, see-through because where it is is simulated. Sizes are in metres: x runs
   along the car (front is +x), y across it, z up. Every train gets the same number of cars: neither feed says how long a
   train really is, and the guide says so.
   ===================================================================== */
const CAR3={cta:{len:14.6,gap:.9,cars:4},metra:{len:22,gap:1,cars:4},ats:{len:12.8,gap:.6,cars:3},bus:{len:12.2,gap:0,cars:1}};
function trainModels(THREE){
  const made=new Map(),ghost=new THREE.MeshLambertMaterial({vertexColors:true,transparent:true,opacity:.72}),lit=new THREE.MeshLambertMaterial({vertexColors:true,transparent:true}),
    shade=new THREE.MeshBasicMaterial({color:0,transparent:true,opacity:.28,depthWrite:false});
  function build(draw){const pos=[],nor=[],col=[];
    const add=(g,c)=>{g=g.index?g.toNonIndexed():g;g.computeVertexNormals();const k=new THREE.Color(c),n=g.attributes.position.count;
      pos.push(...g.attributes.position.array);nor.push(...g.attributes.normal.array);for(let i=0;i<n;i++)col.push(k.r,k.g,k.b)};
    draw((x,y,z,l,w,h,c)=>add(new THREE.BoxGeometry(l,w,h).translate(x,y,z),c),
      (x0,x1,W,H,r,c,b=.75)=>{                                                // a body with a rounded roof: one cross-section pulled from x0 to x1
        const s=new THREE.Shape().moveTo(-W/2,b).lineTo(W/2,b).lineTo(W/2,H-r).quadraticCurveTo(W/2,H,W/2-r,H).lineTo(-W/2+r,H).quadraticCurveTo(-W/2,H,-W/2,H-r).closePath();
        add(new THREE.ExtrudeGeometry(s,{depth:x1-x0,bevelEnabled:false,curveSegments:5}).applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0,1,0),new THREE.Vector3(0,0,1),new THREE.Vector3(1,0,0))).translate(x0,0,0),c)});
    const g=new THREE.BufferGeometry;for(const[k,a]of[["position",pos],["normal",nor],["color",col]])g.setAttribute(k,new THREE.Float32BufferAttribute(a,3));return g}
  const wheels=(box,L,W)=>{for(const x of[-L*.33,L*.33])box(x,0,.42,2.8,W*.8,.7,"#2A333B")};
  const lCar=(color,cab)=>build((box,body)=>{const L=14.6,W=3.3,H=4.1,nose=cab?1.7:0;
    body(-L/2,L/2-nose,W,H,.85,"#D3DAE0");if(cab)body(L/2-nose,L/2,W,H,.85,color);wheels(box,L,W);
    for(const y of[-1,1]){const at=y*(W/2+.02);box(-nose/2,at,1.25,L-nose-.1,.08,.5,color);                        // the line's colour along each side
      for(let i=0;i<5;i++)box(-L/2+1.6+i*2.62,at,2.75,1.75,.08,1,"#1D2B38");                                       // windows
      for(const x of[-L*.19,L*.17])box(x,y*(W/2+.03),2.2,.12,.08,2.3,"#7F8A94")}                                   // doors
    for(const x of[-3.7,2.2])box(x,0,H+.12,3.4,W*.5,.34,"#7D8993");                                                // roof units
    if(cab){box(L/2+.03,0,2.75,.08,W*.72,1.15,"#101A23");for(const y of[-1.05,1.05])box(L/2+.05,y,1.45,.1,.42,.36,"#FFF3C2")}});
  const coach=color=>build((box,body)=>{const L=22,W=3.2,H=5;body(-L/2,L/2,W,H,.6,"#B9C2CA");wheels(box,L,W);
    for(const y of[-1,1]){const at=y*(W/2+.02);box(0,at,2.72,L-.1,.08,.42,color);                                  // the colour runs between its two decks
      for(const z of[1.95,3.62])for(let i=0;i<8;i++)if(i!==3&&i!==4||z>3)box(-L/2+1.9+i*2.6,at,z,1.9,.08,.72,"#1D2B38");
      box(0,y*(W/2+.03),1.8,2.4,.08,1.5,"#87929C")}
    for(const x of[-L*.3,L*.3])box(x,0,H+.1,2.4,W*.45,.24,"#8A959F")});
  const loco=color=>build((box,body)=>{const L=22,W=3.1;wheels(box,L,W);box(0,0,.95,L,W*.95,.5,"#39444E");
    body(-L/2,L/2-6.4,W,4.3,.45,"#5C6873",1.2);body(L/2-6.4,L/2-1.6,W,4.9,.5,color,1.2);body(L/2-1.6,L/2,W*.86,3,.5,color,1.2);   // engine room, cab, short nose
    for(const y of[-1,1]){box(-3.2,y*(W/2+.02),1.7,L-6.8,.08,.5,color);for(let i=0;i<4;i++)box(-9+i*3.1,y*(W/2+.02),3.1,2.1,.08,.9,"#3C4751");
      box(L/2-4.2,y*(W/2+.02),3.75,2,.08,.8,"#101A23");box(L/2+.03,y*.75,2.1,.08,.4,.4,"#FFF3C2")}
    for(const x of[-8.6,-5.4,-2.2])box(x,0,4.45,2,1.7,.34,"#2A333B");                                              // roof fans
    box(L/2-1.57,0,3.95,.1,W*.7,.85,"#101A23")});
  const mover=color=>build((box,body)=>{const L=12.8,W=2.9,H=3.7;body(-L/2,L/2,W,H,.5,"#F2F5F8",.6);box(0,0,.45,L*.8,W*.7,.5,"#2A333B");
    for(const y of[-1,1]){const at=y*(W/2+.02);box(0,at,1.25,L-.1,.08,.42,color);for(const x of[-4.6,0,4.6])box(x,at,2.45,2.5,.08,1.2,"#1D2B38");for(const x of[-2.3,2.3])box(x,at,2.1,1.5,.08,2.2,"#9AA5AF")}
    for(const x of[-1,1])box(x*(L/2+.03),0,2.4,.08,W*.75,1.3,"#101A23");box(0,0,H+.1,5,W*.5,.24,"#B4BEC7")});
  const coachBus=()=>build((box,body)=>{const L=12.2,W=2.6,H=3.2,C="#5B6E82";body(-L/2,L/2,W,H,.35,"#E9EEF2",.4);   // a city bus: windows, two doors on the right, a sign at the front
    for(const x of[-3.4,3.7])box(x,0,.5,1.05,W+.06,1,"#1C252D");box(0,0,H+.1,5.4,W*.6,.3,"#B9C4CD");
    for(const y of[-1,1]){const at=y*(W/2+.02);box(0,at,1.2,L-.1,.06,.34,C);for(let i=0;i<5;i++)box(-4.5+i*2.05,at,2.15,1.75,.06,1,"#1D2B38")}
    for(const x of[4.9,-.9])box(x,-W/2-.04,1.65,1.1,.06,2.2,"#2C3B48");
    box(L/2+.03,0,1.95,.08,W*.88,1.35,"#101A23");box(L/2+.05,0,2.86,.08,W*.62,.34,C);for(const y of[-.95,.95])box(L/2+.05,y,.85,.1,.36,.26,"#FFF3C2")});
  function parts(L){let p=made.get(L.sys+L.key);if(p)return p;
    if(L.sys==="ats"){const a=mover(L.color);p=[a,a,a]}else if(L.sys==="metra"){const a=loco(L.color),b=coach(L.color);p=[a,b,b,b]}else{const a=lCar(L.color,true),b=lCar(L.color,false);p=[a,b,b,a]}
    made.set(L.sys+L.key,p);return p}
  const flats={};for(const k in CAR3)flats[k]=new THREE.PlaneGeometry(CAR3[k].len+1,4.9);                      // shadows, shared by every train
  const make=L=>{const{cars}=CAR3[L.sys],train=new THREE.Group,flat=flats[L.sys];
    parts(L).forEach((g,i)=>{const c=new THREE.Group,m=new THREE.Mesh(g,L.sys==="ats"?ghost:lit),sh=new THREE.Mesh(flat,shade);if(L.sys==="cta"&&i===cars-1)m.rotation.z=Math.PI;   // the 'L' has a cab at both ends
      m.renderOrder=401;sh.renderOrder=400;sh.position.set(.4,-.5,.05);for(const q of[m,sh])q.frustumCulled=false;c.add(sh,m);train.add(c)});
    return train};
  // buses can be many: one body and one shadow, drawn n times over
  make.bus=n=>[[flats.bus,shade],[coachBus(),lit]].map(([g,mat],i)=>{const m=new THREE.InstancedMesh(g,mat,n);m.count=0;m.frustumCulled=false;m.renderOrder=i;return m});
  return make}
