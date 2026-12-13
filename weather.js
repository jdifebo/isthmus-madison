(() => {
  'use strict';

  const T=THREE;
  // A moving window onto a periodic volume of drops. Only the boundary
  // follows the viewer, so turning and driving produce real parallax.
  function rainfall(scene,random,uniforms) {
    const rng=random(87821),count=10500;
    const seeds=new Float32Array(count*4);
    for(let i=0;i<seeds.length;i++) seeds[i]=rng();
    const geometry=new T.InstancedBufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute([
      -1,0,0, 1,0,0, -1,1,0, 1,1,0
    ],3));
    geometry.setIndex([0,1,2,2,1,3]);
    geometry.setAttribute('seed',new T.InstancedBufferAttribute(seeds,4));
    const material=new T.ShaderMaterial({
      transparent:true,side:T.DoubleSide,depthWrite:false,uniforms,
      vertexShader:`
        attribute vec4 seed;
        uniform float rainClock, rain;
        uniform vec4 roof;
        uniform vec3 roofSize;
        varying float fade;
        varying vec2 streak;
        void main() {
          float size=seed.w<.35?16.:40.;
          float speed=9.+seed.w*6.;
          float gust=sin(rainClock*1.45+seed.z*2.);
          vec3 travel=vec3(2.7*rainClock-.7*gust,-speed*rainClock,1.2*rainClock);
          vec3 offset=mod(seed.xyz*size+travel-cameraPosition,size)-size*.5;
          float d=length(offset);
          fade=smoothstep(.65,1.95,d)*(1.-smoothstep(size*.29,size*.49,d));
          vec3 world=cameraPosition+offset;
          vec2 rel=world.xz-roof.xy;
          vec2 local=abs(vec2(dot(rel,roof.zw),dot(rel,vec2(roof.w,-roof.z))));
          if(world.y<roofSize.z && all(lessThan(local,roofSize.xy))) fade=0.;
          fade*=smoothstep(seed.w*.67,seed.w*.67+.30,rain)*(.12+seed.y*.25);
          vec3 velocity=vec3(2.7-cos(rainClock*1.45+seed.z*2.),-speed,1.2);
          vec3 tail=mat3(viewMatrix)*velocity;
          vec3 p=mat3(viewMatrix)*offset+tail*(position.y-.5)*.022;
          vec2 side=normalize(vec2(tail.y,-tail.x)+.0001);
          p.xy+=side*position.x*(.0038+d*.00074);
          streak=position.xy;
          gl_Position=projectionMatrix*vec4(p,1.);
        }
      `,
      fragmentShader:`
        uniform float night;
        varying float fade;
        varying vec2 streak;
        void main() {
          float opacity=fade*(1.-abs(streak.x))*sin(streak.y*3.14159);
          gl_FragColor=vec4(mix(vec3(.68,.80,.92),vec3(.24,.35,.53),night),opacity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    material.forceSinglePass=true;
    const drops=new T.Mesh(geometry,material);
    drops.frustumCulled=false;
    drops.renderOrder=6;
    scene.add(drops);
    return reduced=>{
      drops.visible=uniforms.rain.value>.002;
      geometry.instanceCount=reduced?count*.6:count;
    };
  }

  function create(scene,random,initial) {
    let target=Number(initial),cover=target;
    const uniforms={
      rain:{value:target},rainClock:{value:0},wetness:{value:target},
      shelter:{value:0},night:{value:0},overcast:{value:target},
      roof:{value:new T.Vector4()},roofSize:{value:new T.Vector3()}
    };
    const drops=rainfall(scene,random,uniforms);
    const muted=new T.Color(0xabc5e4),stormFog=[0x8498ad,0x776f81,0x384967].map(c=>new T.Color(c));
    const roofs=[];
    function registerRoof(station,canopy) {
      const center=canopy.getWorldPosition(new T.Vector3());
      const {width,depth}=canopy.geometry.parameters;
      roofs.push({center,width,depth,dx:Math.sin(station.rotation.y),dz:Math.cos(station.rotation.y)});
    }
    function shelterAt(camera,ride) {
      const {x,y,z}=camera.position;
      const roof=uniforms.roof.value,size=uniforms.roofSize.value;
      if(ride) {
        // Match the offset seat in the front section of the articulated bus.
        const dx=Math.sin(ride.yaw),dz=-Math.cos(ride.yaw);
        const {along,across}=ride.view;
        roof.set(x-dx*along-dz*across,z-dz*along+dx*across,dx,dz);
        size.set(5.1,1.27,y+1.1);
        return 1;
      }
      let best=32*32,covered=false;
      size.set(0,0,0);
      for(const {center,width,depth,dx,dz} of roofs) {
        const a=x-center.x,b=z-center.z,d=a*a+b*b;
        if(d>=best) continue;
        best=d;
        roof.set(center.x,center.z,dx,dz);
        size.set(depth*.5,width*.5,center.y);
        covered=y<center.y && Math.abs(a*dx+b*dz)<size.x && Math.abs(a*dz-b*dx)<size.y;
      }
      return covered?.68:0;
    }
    function advance(dt,reduced,instant,shelter) {
      const step=Math.min(.35,Math.max(0,dt));
      const previous=cover;
      cover=instant?target:T.MathUtils.clamp(cover+step*(target?.24:-.17),0,1);
      uniforms.overcast.value=T.MathUtils.smoothstep(cover,0,1);
      const rain=uniforms.rain.value=T.MathUtils.smoothstep(cover,.34,.98);
      uniforms.rainClock.value+=instant?0:step;
      uniforms.shelter.value=shelter;
      const wet=uniforms.wetness;
      // Puddles persist after the last drops have fallen.
      wet.value=instant?target:T.MathUtils.clamp(wet.value+step*(rain*.31-.037),0,1);
      drops(reduced);
      return previous!==cover;
    }
    function light(i,mood,sun,hemisphere,fill,evening) {
      const t=uniforms.overcast.value;
      uniforms.night.value=i===2?1:i===1?.42:0;
      sun.intensity=mood.sun*(1.-t*.93);
      hemisphere.color.set(mood.ambient).lerp(muted,.65*t);
      hemisphere.intensity=mood.fill*(1.-.18*t);
      fill.intensity=(i===1?.69:i===2?.14:.22)*(1.-.48*t);
      scene.fog.color.set(mood.fog).lerp(stormFog[i],t);
      scene.fog.density=mood.density+t*.00108;
      evening.value=[0,.29,.92][i]+t*[.34,.36,.08][i];
    }
    return {uniforms,advance,light,registerRoof,shelterAt,setRain(enabled){target=Number(enabled);}};
  }

  window.MadisonWeather={create};
})();
