// An original 'L' car, in metres: x runs along the car (front is +x), y across it, z up. One merged mesh per car.
import * as THREE from "three";
import {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";
export const CAR={len:14.6,gap:.9,w:3.3,h:4.1};

function carGeometry(color,cab){
  const {len:L,w:W,h:H}=CAR,parts=[];
  const add=(g,c)=>{g=g.index?g.toNonIndexed():g;g.deleteAttribute("uv");const n=g.attributes.position.count,k=new THREE.Color(c),a=new Float32Array(n*3);
    for(let i=0;i<n;i++)a.set([k.r,k.g,k.b],i*3);g.setAttribute("color",new THREE.BufferAttribute(a,3));parts.push(g)};
  const box=(x,y,z,l,w,h,c)=>add(new THREE.BoxGeometry(l,w,h).translate(x,y,z),c);
  // the body is one cross-section with a rounded roof, pulled along the car
  const r=.85,b=.75,s=new THREE.Shape().moveTo(-W/2,b).lineTo(W/2,b).lineTo(W/2,H-r).quadraticCurveTo(W/2,H,W/2-r,H).lineTo(-W/2+r,H).quadraticCurveTo(-W/2,H,-W/2,H-r).closePath();
  const pull=(len,c,x)=>{const g=new THREE.ExtrudeGeometry(s,{depth:len,bevelEnabled:false,curveSegments:5});
    g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0,1,0),new THREE.Vector3(0,0,1),new THREE.Vector3(1,0,0)));add(g.translate(x,0,0),c)};
  const nose=cab?1.7:0;pull(L-nose,"#D3DAE0",-L/2);if(cab)pull(nose,color,L/2-nose);
  for(const x of[-L*.32,L*.32])box(x,0,.42,2.6,W*.8,.7,"#2A333B");                                 // wheels and trucks
  for(const y of[-1,1]){const at=y*(W/2+.02);
    box(-nose/2,at,1.25,L-nose-.1,.08,.5,color);                                                      // the line's colour along each side
    for(let i=0;i<5;i++)box(-L/2+1.6+i*2.62,at,2.75,1.75,.08,1,"#1D2B38");                          // windows
    for(const x of[-L*.19,L*.17])box(x,y*(W/2+.03),2.2,.12,.08,2.3,"#7F8A94")}                      // door edges
  for(const x of[-3.7,2.2])box(x,0,H+.12,3.4,W*.5,.34,"#7D8993");                                   // roof units
  if(cab){box(L/2+.03,0,2.75,.08,W*.72,1.15,"#101A23");for(const y of[-1.05,1.05])box(L/2+.05,y,1.45,.1,.42,.36,"#FFF3C2")}
  const g=mergeGeometries(parts);g.computeVertexNormals();return g}

export function makeTrain(color,cars=4){
  const mat=new THREE.MeshLambertMaterial({vertexColors:true}),cab=carGeometry(color,true),mid=carGeometry(color,false);
  const shadow=new THREE.MeshBasicMaterial({color:0,transparent:true,opacity:.28,depthWrite:false}),flat=new THREE.PlaneGeometry(CAR.len+1,CAR.w+1.6);
  const group=new THREE.Group();
  for(let i=0;i<cars;i++){const c=new THREE.Group(),end=i===0||i===cars-1,m=new THREE.Mesh(end?cab:mid,mat);
    if(i&&end)m.rotation.z=Math.PI;                                                                  // the last cab faces backwards
    const sh=new THREE.Mesh(flat,shadow);sh.position.set(.4,-.5,.05);c.add(sh,m);group.add(c)}
  return group}
