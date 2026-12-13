import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require=createRequire(import.meta.url);
globalThis.window=globalThis;
globalThis.THREE=require('../assets/three.min.js');
require('../weather.js');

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
console.log('Weather transitions, drying and reduced motion passed.');
