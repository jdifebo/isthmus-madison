import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require=createRequire(import.meta.url);
globalThis.window=globalThis;
globalThis.THREE=require('../assets/three.min.js');
require('../coach.js');

const cabin=MadisonCoach.occupants();
const rider=id=>({
  id,phase:'onboard',
  appearance:{
    jacket:new THREE.Color(0x110000+id),trousers:new THREE.Color(0x233445),
    hair:new THREE.Color(0x332211),skin:new THREE.Color(0x976849)
  }
});
const coach=()=>({body:new THREE.Group(),trailer:new THREE.Group(),riders:[]});
const first=coach();
const a=rider(0),b=rider(1);
first.riders=[a,b];
b.phase='boarding';
cabin.update(first);
const sections=[first.body.children[0],first.trailer.children[0]];
function locate(passenger) {
  const color=new THREE.Color(),pose=new THREE.Matrix4();
  for(const mesh of sections) {
    for(let i=0;i<mesh.count;i++) {
      mesh.getColorAt(i,color);
      if(color.getHex()===passenger.appearance.jacket.getHex()) {
        mesh.getMatrixAt(i,pose);
        return [sections.indexOf(mesh),...pose.elements.slice(12,15)];
      }
    }
  }
}
const seatA=locate(a);
assert.ok(seatA);
assert.equal(locate(b),undefined);
b.phase='onboard';
cabin.update(first);
const seatB=locate(b);
assert.ok(seatB);
assert.notDeepEqual(seatA,seatB);
first.riders.shift();
cabin.update(first);
assert.equal(locate(a),undefined);
assert.deepEqual(locate(b),seatB);

// Fill the simulated route's 20 places, including the articulated section.
first.riders.push(...Array.from({length:19},(_,i)=>rider(i+2)));
cabin.update(first);
assert.deepEqual(locate(b),seatB);
const seats=first.riders.map(locate);
assert.ok(seats.every(Boolean));
assert.equal(new Set(seats.map(s=>s.join(','))).size,20);
for(const mesh of sections) assert.ok(mesh.count>0 && mesh.count<=mesh.instanceMatrix.count);
const second=coach();
cabin.update(second);
assert.equal(locate(b),undefined);
assert.ok(sections[0].count>0); // Driver remains.
assert.equal(sections[1].count,0);
assert.equal(first.body.children.length+first.trailer.children.length,0);
cabin.release();
assert.equal(second.body.children.length+second.trailer.children.length,0);
console.log('Boarding, seat continuity, capacity, changing buses and release passed.');
