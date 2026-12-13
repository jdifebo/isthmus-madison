import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require=createRequire(import.meta.url);
globalThis.window=globalThis;
globalThis.THREE=require('../assets/three.min.js');
require('../weather.js');
require('../coach.js');

const scene=new THREE.Scene();
const weather=MadisonWeather.create(scene,()=>Math.random,false);
const {rain,wetness,overcast}=weather.uniforms;
const tick=seconds=>{
  for(let i=0;i<seconds*30;i++) weather.advance(1/30,false,false,0);
};
tick(1);
assert.equal(scene.children[0].visible,false);
weather.setRain(true);
tick(1);
assert.ok(overcast.value>0 && rain.value===0);
tick(7);
assert.equal(rain.value,1);
assert.equal(wetness.value,1);
assert.ok(scene.children[0].visible);
weather.setRain(false);
tick(6);
assert.equal(rain.value,0);
assert.equal(overcast.value,0);
assert.ok(wetness.value>0);
tick(30);
assert.equal(wetness.value,0);
weather.setRain(true);
weather.advance(0,true,true,1);
assert.equal(rain.value,1);
assert.equal(wetness.value,1);
assert.equal(weather.uniforms.shelter.value,1);
// Check the roof space against a rotated station and a bus heading east.
const station=new THREE.Group();
station.rotation.y=Math.PI/2;
station.position.set(12,0,8);
const roof=new THREE.Mesh(new THREE.BoxGeometry(3,.15,10));
roof.position.set(0,3,-1);
station.add(roof);
weather.registerRoof(station,roof);
const camera=new THREE.PerspectiveCamera();
camera.position.set(7,2,8);
assert.equal(weather.shelterAt(camera,null),.68);
camera.position.z+=2;
assert.equal(weather.shelterAt(camera,null),0);
camera.position.set(10,4,8);
assert.equal(weather.shelterAt(camera,null),0);
for(const view of MadisonCoach.views) {
  camera.position.set(10+view.along,4,8-view.across);
  assert.equal(weather.shelterAt(camera,{yaw:Math.PI/2,view}),1);
  assert.ok(Math.abs(weather.uniforms.roof.value.x-10)<.001);
  assert.ok(Math.abs(weather.uniforms.roof.value.y-8)<.001);
}
console.log('Weather transitions, drying, reduced motion and shelter bounds passed.');
