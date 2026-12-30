/* =====================================================================
   PEOPLE getting on and off, for show: no feed says how many riders there are, and the guide says so. They come and go only
   while a 3D train or bus stands at a stop (stopLeft, busStand), a handful at each door, always on its right-hand side. Those
   getting off go first, and everyone is aboard before the doors slide shut and it pulls away (unless news of a train sends
   it off early). None with reduced motion. Metres in the vehicle's own frame:
   +x is its front, -y its right. shortcut: which side a station's platform is on isn't known, add it if a feed ever says
   ===================================================================== */
const DOORS={cta:[[-2.8,2.5],1.65,[0,1,2,3],[1.7,2.5,2.15]],metra:[[0],1.6,[1,2,3],[2.2,2.1,1.8]],bus:[[4.9,-.9],1.3,[0],[1.2,2.3,1.6]]};   // along the car, half its width, which cars (a Metra engine has none), and a door's width, height and middle
const PAX={WALK:2300,LEAST:3500,MOST:14000,SIZE:{cta:2,metra:2,bus:1.5},MAX:400};                                      // ms, ms, ms, how much bigger than life (trains are seen from further off), how many drawn at once
const COATS=["#C8452F","#2F6DB5","#E0A02B","#3C7A57","#7B4FA0","#29384A","#D9DEE3","#B5487A"],SKINS=["#F1CDB0","#D9A47C","#A8714A","#6F4630"];
// how long a train goes on standing at a station, in ms: 0 if it's moving, or waiting between two
function stopLeft(t,now){const a=t.ahead;if(!a){const l=t.dwell&&t.plan&&t.plan.find(l=>l.stop&&now-t.segT0<l.t0+l.dur);return l?l.t0+l.dur-(now-t.segT0):0}
  const m=GP.k/1000,i=Math.max(0,Math.min(PLAN-2,Math.floor((now-a.t0)/1000/STEP))),p=a.at[i];if(a.at[i+1]-p>.05*m||!a.stops.some(x=>Math.abs(x-p)<(t.L.sys==="metra"?40:12)*m))return 0;
  let j=i+1;while(j<PLAN&&a.at[j]-p<.05*m)j++;return j*STEP*1000-(now-a.t0)}
// the cast for one stop: seconds are shared out so the last one is aboard as the doors close
function paxCast(sys,ms){const[xs,,cars]=DOORS[sys],R=Math.random,out=[],span=Math.min(ms,PAX.MOST)-PAX.WALK-1000,half=span*.45;
  for(const car of cars)xs.forEach((x,d)=>{const one=(off,i,n)=>out.push({car,x:x+(R()-.5)*.5,off,t0:400+(off?0:half)+(i+R()*.6)/n*(off?half:span-half),dx:(R()-.5)*5,far:2.6+R()*3,coat:Math.floor(R()*COATS.length),skin:Math.floor(R()*SKINS.length),tall:.88+R()*.2});
      const bus=sys==="bus",off=bus?d?1+Math.floor(R()*3):0:sys==="metra"?1+Math.floor(R()*4):Math.floor(R()*3),on=bus?d?0:1+Math.floor(R()*3):sys==="metra"?1+Math.floor(R()*4):Math.floor(R()*3);   // a bus: on at the front, off at the back
      for(let i=0;i<off;i++)one(true,i,off);for(let i=0;i<on;i++)one(false,i,on)});
  return out}
function peopleLayer(THREE,scene,order){
  const part=(list)=>{const pos=[],nor=[],col=[];for(let[g,c]of list){g=g.index?g.toNonIndexed():g;const k=new THREE.Color(c);pos.push(...g.attributes.position.array);nor.push(...g.attributes.normal.array);for(let i=0;i<g.attributes.position.count;i++)col.push(k.r,k.g,k.b)}
    const g=new THREE.BufferGeometry;for(const[k,a]of[["position",pos],["normal",nor],["color",col]])g.setAttribute(k,new THREE.Float32BufferAttribute(a,3));return g};
  const mat=new THREE.MeshLambertMaterial({vertexColors:true}),mk=list=>{const m=new THREE.InstancedMesh(part(list),mat,PAX.MAX);m.count=0;m.frustumCulled=false;m.renderOrder=order;m.setColorAt(0,new THREE.Color);scene.add(m);return m};
  const coat=mk([[new THREE.CylinderGeometry(.2,.3,.85,7).rotateX(Math.PI/2).translate(0,0,1.03),"#FFFFFF"],...[-.12,.12].map(y=>[new THREE.BoxGeometry(.17,.16,.65).translate(0,y,.32),"#2A3440"])]),
    head=mk([[new THREE.SphereGeometry(.17,8,6).translate(0,0,1.62),"#FFFFFF"]]);
  const door=new THREE.BoxGeometry(1,.05,1),way=mk([[door,"#FFE7AE"]]),leaf=mk([[door,"#AEB9C2"],[new THREE.BoxGeometry(.6,.03,.42).translate(0,-.03,.2),"#1D2B38"]]);let nd=0;   // the lit doorway, and the two halves that slide off it
  const coats=COATS.map(c=>new THREE.Color(c)),skins=SKINS.map(c=>new THREE.Color(c)),M=new THREE.Matrix4,Q=new THREE.Matrix4;let n=0;
  return{begin(){n=nd=0},
    // t: the train or bus; left: how much longer it stands; cars: where its cars are; s: map units in a drawn metre
    add(t,sys,left,cars,s,near,O,now){
      if(reduceMotion()){t.pax=null;return}
      if(left>0&&!t.pax)t.pax={t0:now,at:now,open:0,cast:left<PAX.LEAST?[]:paxCast(sys,left)};                  // too short a stop for anyone: nobody comes
      const x=t.pax;if(!x)return;if(left>0)x.gone=0;else{x.gone||=now;if(now-x.gone>400){t.pax=null;return}}   // it's off: whoever is still out steps away
      const e=now-x.t0,out=x.gone?1-(now-x.gone)/400:1,wide=DOORS[sys][1],big=PAX.SIZE[sys];
      x.open=Math.max(0,Math.min(1,x.open+(left>600&&x.cast.length?1:-1)*(now-x.at)/500));x.at=now;const ajar=smooth(x.open),k0=s*near,[dw,dh,dz]=DOORS[sys][3];
      if(ajar>0)for(const i of DOORS[sys][2]){const c=cars[i];if(c)for(const dx of DOORS[sys][0]){if(nd>=PAX.MAX/2)break;
        const at=(m,j,x,y,w)=>m.setMatrixAt(j,M.makeTranslation(c.x-O[0],O[1]-c.y,0).multiply(Q.makeRotationZ(Math.atan2(-c.uy,c.ux))).multiply(Q.makeTranslation(x*k0,y*k0,dz*k0)).multiply(Q.makeScale(w*k0,k0,dh*k0)));
        at(way,nd,dx,-wide-.09,dw);for(const e of[-1,1])at(leaf,nd*2+(e>0),dx+e*dw*(.25+.5*ajar),-wide-.15,dw/2);nd++}}
      for(const p of x.cast){const c=cars[p.car];if(!c||n>=PAX.MAX)continue;
        const u=(e-p.t0)/PAX.WALK;if(p.off?u<0||u>1:u>1)continue;                                   // off: out of the door and away. On: waits, then walks to the door
        const w=Math.max(0,Math.min(1,p.off?u:1-u)),size=out*Math.min(1,p.off?Math.min(u*6,(1-u)*5):Math.min(e/350,(1-u)*6));if(size<=0)continue;
        const lx=p.x+p.dx*w*w,ly=-wide-.15-p.far*w,walking=u>0&&u<1,bob=walking?Math.abs(Math.sin(e/110+p.dx))*.09:0,k=s*near;
        const turn=Math.atan2(p.off?-p.far:p.far,p.off?2*p.dx*w:-2*p.dx*w);
        M.makeTranslation(c.x-O[0],O[1]-c.y,0).multiply(Q.makeRotationZ(Math.atan2(-c.uy,c.ux))).multiply(Q.makeTranslation(lx*k,ly*k,bob*k)).multiply(Q.makeRotationZ(turn)).multiply(Q.makeScale(k*big*size,k*big*size,k*big*size*p.tall));
        coat.setMatrixAt(n,M);head.setMatrixAt(n,M);coat.setColorAt(n,coats[p.coat]);head.setColorAt(n++,skins[p.skin])}},
    end(){for(const m of[coat,head]){m.count=n;m.instanceMatrix.needsUpdate=true;m.instanceColor.needsUpdate=true}
      way.count=nd;leaf.count=nd*2;way.instanceMatrix.needsUpdate=leaf.instanceMatrix.needsUpdate=true},
    get n(){return n},get doors(){return nd}}}
