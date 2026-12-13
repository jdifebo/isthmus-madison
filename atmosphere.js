(() => {
  'use strict';

  const T = THREE;
  const skies = [
    { top:0x3569af, haze:0xb3cbda, glow:0xffebc8, lit:0xfff4db, shade:0x667d9d,
      direction:[-.54,.64,.36], warmth:0xffedda, ambient:0xc4ddfa, bounce:0x928672, sun:3.15, fill:1.30,
      deep:0x075666, shallow:0x43998b, fog:0xb3d1db, density:.00043, exposure:1.10 },
    { top:0x285083, haze:0xf89f6a, glow:0xff9e47, lit:0xffd5a4, shade:0x836482,
      direction:[-.425,.122,-.90], warmth:0xffb05d, ambient:0xc4d5eb, bounce:0xc59376, sun:4.45, fill:1.11,
      deep:0x0c3845, shallow:0x549788, fog:0xe39872, density:.00051, exposure:1.09 },
    { top:0x152f64, haze:0x877fa8, glow:0xff8392, lit:0xd2a3c4, shade:0x42537e,
      direction:[-.91,.082,-.42], warmth:0xa5c2fa, ambient:0xa9c4ed, bounce:0x776887, sun:.71, fill:1.04,
      deep:0x0d2540, shallow:0x456683, fog:0x8c6990, density:.00060, exposure:1.02 }
  ];

  function cloudTexture() {
    const size=128, data=new Uint8Array(size*size*4);
    const hash=(x,z)=> {
      const value=Math.sin(x*93.16+z*57.57+2.2)*43758.5453;
      return value-Math.floor(value);
    };
    const mix=(a,b,t)=>a+(b-a)*t;
    function value(x,z,period) {
      const i=Math.floor(x),j=Math.floor(z);
      const a=x-i,b=z-j,u=a*a*(3-2*a),v=b*b*(3-2*b);
      const ni=(i+1)%period,nj=(j+1)%period;
      return mix(mix(hash(i,j),hash(ni,j),u),mix(hash(i,nj),hash(ni,nj),u),v);
    }
    for(let z=0;z<size;z++) {
      for(let x=0;x<size;x++) {
        const u=x/size,v=z/size,index=(z*size+x)*4;
        data[index]=255*(.6*value(u*8,v*8,8)+.27*value(u*17,v*17,17)+.13*value(u*31,v*31,31));
        data[index+1]=255*value(u*13,v*13,13);
        data[index+2]=255*hash(x,z);
        data[index+3]=255;
      }
    }
    const texture=new T.DataTexture(data,size,size,T.RGBAFormat);
    texture.wrapS=texture.wrapT=T.RepeatWrapping;
    texture.magFilter=T.LinearFilter;
    texture.minFilter=T.LinearMipmapLinearFilter;
    texture.generateMipmaps=true;
    texture.needsUpdate=true;
    return texture;
  }

  function shoreTexture(polygons,bounds) {
    const [west,north,east,south]=bounds;
    const canvas=document.createElement('canvas');
    canvas.width=1024;
    canvas.height=640;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#000';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.lineCap='round';
    ctx.lineJoin='round';
    ctx.beginPath();
    // Broader strokes establish shallow color. Narrower strokes guide the edge highlights.
    for(const polygon of polygons) {
      for(const ring of polygon) {
        ring.forEach(([x,z],i)=>ctx[i?'lineTo':'moveTo'](
          (x-west)/(east-west)*canvas.width,(z-north)/(south-north)*canvas.height));
        ctx.closePath();
      }
    }
    for(const [width,color] of [[13,'#222'],[7,'#626262'],[3,'#b2b2b2'],[1.2,'#fff']]) {
      ctx.lineWidth=width;
      ctx.strokeStyle=color;
      ctx.stroke();
    }
    return new T.CanvasTexture(canvas);
  }

  const airShader=`
    uniform sampler2D cloudMap;
    uniform sampler2D cloudPlate;
    uniform vec3 skyTop, skyHaze, sunGlow, cloudLit, cloudShade, sun, sunlight;
    uniform float time, dusk, sunset, overcast;
    uniform vec3 horizonColor;

    vec3 airColor(vec3 ray, float disc) {
      float h=max(0.,ray.y);
      float toward=max(0.,dot(ray,sun));
      float horizon=exp(-h*9.);
      vec3 color=mix(skyTop,skyHaze,horizon);
      color+=sunGlow*(pow(toward,7.)*.19+pow(toward,28.)*.30)*(.34+horizon+sunset*.38);
      color+=sunGlow*(pow(toward,125.)*.36+pow(toward,550.)*.56)*(1.+sunset*.75);
      color+=disc*smoothstep(.99976,.99982,toward)*vec3(10.,7.3,3.7)*(1.-dusk);
      return color;
    }

    vec2 cloudDensity(vec2 uv) {
      float bend=texture2D(cloudMap,uv*.42+vec2(.33,.2)).g-.5;
      uv+=vec2(bend*.05,bend*.035);
      float packed=texture2D(cloudMap,uv).r;
      float detail=texture2D(cloudMap,uv*2.31+vec2(.37,.78)).r;
      float edge=texture2D(cloudMap,uv*6.23).r;
      return vec2(packed*.71+detail*.22+edge*.07,detail);
    }

    vec3 fairSky(vec3 color, vec3 ray, vec3 viewer) {
      #ifdef CLOUD_PANORAMA
        vec3 dir=normalize(ray+vec3(viewer.x*.000009,0.,viewer.z*.000009));
        float u=atan(dir.z,dir.x)*.159155+.5+time*.000012;
        float v=pow(asin(clamp(dir.y,0.,1.))*.63662,.76);
        vec3 plate=texture2D(cloudPlate,vec2(u,v)).rgb;
        float cloud=smoothstep(.22,.91,plate.r/max(.025,plate.b));
        vec3 grade=mix(vec3(.78,.96,1.04),mix(vec3(.57,.62,.79),vec3(1.88,.69,.30),cloud),sunset);
        grade=mix(grade,mix(vec3(.12,.16,.36),vec3(.52,.24,.39),cloud),dusk);
        float horizon=exp(-max(ray.y,0.)*9.);
        vec3 photo=mix(plate*grade,skyHaze,horizon*.82);
        photo+=sunset*cloud*vec3(.28,.075,.018)*(1.-horizon);
        photo+=dusk*exp(-max(ray.y,0.)*12.)*vec3(.23,.045,.031);
        vec3 glow=color-mix(skyTop,skyHaze,horizon);
        return mix(photo,skyTop,smoothstep(.86,1.,v))+glow*(1.-.33*cloud);
      #else
      float y=max(ray.y,.035);
      vec2 drift=vec2(time*.00012,-time*.000038);
      vec2 uv=(viewer.xz+ray.xz*(1230.-viewer.y)/y)*.000071+drift+vec2(.28,.71);
      uv.x*=.94;
      vec2 density=cloudDensity(uv);
      float body=smoothstep(.41,.61,density.x)*smoothstep(.025,.13,y);
      float sunEdge=cloudDensity(uv+sun.xz*.023).x;
      float edge=clamp(.5+(density.x-sunEdge)*4.5,0.,1.);
      float lower=clamp((density.x-.44)*2.7,0.,1.);
      vec3 cloud=mix(cloudShade*.78,cloudLit,edge*(.92-lower*.54)+.12);
      cloud+=sunGlow*.22*pow(max(0.,dot(ray,sun)),12.)*(1.-lower);
      color=mix(color,cloud,body*.88);
      float veil=texture2D(cloudMap,uv*.53+vec2(.22,.41)).r;
      float feather=smoothstep(.59,.75,veil)*smoothstep(.09,.28,y)*.18;
      return mix(color,cloudLit,feather*(1.-body));
      #endif
    }

    vec3 addClouds(vec3 color, vec3 ray, vec3 viewer) {
      vec3 clear=fairSky(color,ray,viewer);
      if(overcast<.001) return clear;
      // Project the low deck onto a curved sky instead of stretching it
      // infinitely at the horizon. A second layer travels with the wind.
      float h=max(0.,ray.y);
      vec2 uv=(viewer.xz+ray.xz*max(160.,970.-viewer.y)/(h+.13))*.00011;
      uv-=time*vec2(.0011,.00046);
      vec2 billow=cloudDensity(uv);
      float turbulence=cloudDensity(uv*2.44-vec2(time*.0006,.36)).x;
      float mass=smoothstep(.23,.78,billow.x*.74+turbulence*.26);
      float front=smoothstep(.02,.94,overcast+(mass-.5)*.65);
      float opening=pow(max(0.,dot(sun,ray)),12.)*(1.-mass);
      vec3 storm=mix(vec3(.27,.35,.44),vec3(.027,.047,.093),mass);
      storm*=1.-dusk*.71-sunset*.37;
      storm+=mix(vec3(.21,.24,.26),vec3(.61,.25,.09),sunset)*opening*(1.-dusk*.88);
      storm=mix(horizonColor,storm,smoothstep(.015,.35,h));
      return mix(clear,storm,front);
    }
  `;

  // Bank around the square and the two lakes. Bend the outer wing more
  // than the shoulder, with a short lag between the downstroke and the tip.
  function gulls(scene) {
    const vertices=[];
    for(const s of [-1,1]) {
      const rows=[[0,0,-.22,.24],[.17,.055,-.17,.10],[.45,.14,-.18,.052],
        [.66,.075,-.09,.09],[.92,-.08,.13,.13]];
      const at=(i,k)=>[s*rows[i][0],rows[i][1],rows[i][k]];
      for(let i=1;i<rows.length;i++) vertices.push(...at(i-1,2),...at(i-1,3),...at(i,2),
        ...at(i,2),...at(i,3),...at(i-1,3));
      vertices.push(0,0,-.35,s*.10,0,.30,0,-.11,.07);
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    const clock={value:0};
    const material=new T.MeshBasicMaterial({color:0x48434a,side:T.DoubleSide});
    material.onBeforeCompile=shader=>{
      shader.uniforms.seconds=clock;
      shader.vertexShader='uniform float seconds;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        float span=abs(position.x);
        float phase=seconds*2.3+instanceMatrix[3].y;
        float flap=smoothstep(-.1,.9,sin(phase*.45));
        float angle=.58*sin(phase*6.-span*.88)*flap;
        transformed.y+=span*sin(angle);
        transformed.x*=cos(angle);
      `);
    };
    const flocks=[[0,0,99,88,7],[370,560,25,107,11],[-1210,-350,24,84,9]];
    const birds=new T.InstancedMesh(geometry,material,flocks.reduce((n,f)=>n+f[4],0));
    birds.frustumCulled=false;
    scene.add(birds);
    const pose=new T.Object3D();
    return seconds=>{
      clock.value=seconds;
      let index=0;
      for(const [x,z,h,r,count] of flocks) for(let i=0;i<count;i++) {
        const a=seconds*8/r+.22+i*.066;
        const radius=r+12*Math.sin(i*2.1)+4*Math.sin(a*2+i);
        pose.position.set(x+radius*Math.sin(a),h+Math.sin(i*5.1)*4+Math.sin(a*3+i),z+radius*Math.cos(a));
        pose.rotation.set(.04,a-Math.PI/2,.24+.15*Math.cos(i+a),'YXZ');
        pose.updateMatrix();
        birds.setMatrixAt(index++,pose.matrix);
      }
      birds.instanceMatrix.needsUpdate=true;
    };
  }

  function create(scene,water,bounds,polygons,sky,facades,weather) {
    const flight=gulls(scene);
    if(sky) sky.wrapS=T.RepeatWrapping;
    const air={
      cloudMap:{value:cloudTexture()}, sun:{value:new T.Vector3()},
      cloudPlate:{value:sky},sunset:{value:0},horizonColor:{value:new T.Color()},
      skyTop:{value:new T.Color()}, skyHaze:{value:new T.Color()}, sunGlow:{value:new T.Color()},
      cloudLit:{value:new T.Color()}, cloudShade:{value:new T.Color()}, sunlight:{value:new T.Color()},
      time:{value:0}, dusk:{value:0},overcast:weather.uniforms.overcast
    };
    const dome=new T.Mesh(new T.SphereGeometry(7750,30,20),new T.ShaderMaterial({
      uniforms:air, defines:sky?{CLOUD_PANORAMA:1}:{}, side:T.BackSide, depthWrite:false,
      vertexShader:`
        varying vec3 direction;
        void main() {
          direction=position;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }
      `,
      fragmentShader:airShader+`
        varying vec3 direction;
        void main() {
          vec3 ray=normalize(direction);
          vec3 color=addClouds(airColor(ray,1.),ray,cameraPosition);
          float grain=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          gl_FragColor=vec4(color+(grain-.5)*.002,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #ifndef SKY_PROBE
            gl_FragColor.rgb=mix(linearToOutputTexel(vec4(horizonColor,1.)).rgb,gl_FragColor.rgb,smoothstep(-.006,.067,ray.y));
          #endif
        }
      `
    }));
    dome.renderOrder=20;
    scene.add(dome);

    // A small sky probe gives polished stone, metal and vehicles the same light as the lake.
    const probeScene=new T.Scene(),probeMaterial=dome.material.clone();
    probeMaterial.uniforms={...air,streetMap:{value:facades}};
    probeMaterial.defines={...dome.material.defines,SKY_PROBE:1};
    probeMaterial.fragmentShader='uniform sampler2D streetMap;\n'+probeMaterial.fragmentShader.replace('float grain=',`
      if(ray.y<0.) color=mix(skyHaze*.50,vec3(.082,.077,.063)*(1.-dusk*.68),smoothstep(0.,.28,-ray.y));
      `+(facades?`
      // A representative street surrounds the probe, supplying a broken roofline in glossy materials.
      float side=abs(ray.x);
      vec2 hit=ray.zy/max(.001,side)*13.+vec2(0.,2.);
      float block=floor(hit.x/15.);
      float roof=7.+fract(sin(block*53.+sign(ray.x)*17.)*1343.78)*10.;
      if(side>.24 && hit.y>0. && hit.y<roof) {
        vec2 bay=fract(hit/vec2(3.8,3.3));
        vec2 tile=vec2(mod(block,2.),step(3.3,hit.y));
        vec3 brick=texture2D(streetMap,(bay*.99+.005+tile)*.5).rgb;
        color=brick*mix(vec3(.51,.56,.61),sunlight*1.2,step(0.,-ray.x*sun.x))*(1.-dusk*.63);
      }
      `:'')+`
      float grain=`);
    const probeDome=new T.Mesh(dome.geometry,probeMaterial);
    probeDome.scale.setScalar(.001);
    probeScene.add(probeDome);
    const probes=[];
    const waves={...T.UniformsUtils.clone(T.UniformsLib.fog),...air,
      deep:{value:new T.Color()}, shallow:{value:new T.Color()},
      coast:{value:shoreTexture(polygons,bounds)}, extent:{value:new T.Vector4(...bounds)},
      mirrorMap:{value:null}, mirrorMatrix:{value:new T.Matrix4()}, mirrorMix:{value:0}
    };
    const surface=new T.ShaderMaterial({
      uniforms:waves, defines:dome.material.defines, fog:true, side:T.DoubleSide,
      vertexShader:`
        uniform mat4 mirrorMatrix;
        varying vec4 mirrorPosition;
        varying vec3 surface;
        #include <fog_pars_vertex>
        void main() {
          surface=position;
          mirrorPosition=mirrorMatrix*vec4(position,1.);
          vec4 mvPosition=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader:airShader+`
        uniform sampler2D coast,mirrorMap;
        uniform vec4 extent;
        uniform vec3 deep,shallow;
        uniform float mirrorMix;
        varying vec4 mirrorPosition;
        varying vec3 surface;
        #include <fog_pars_fragment>
        void main() {
          vec2 p=surface.xz;
          vec3 eye=normalize(cameraPosition-surface);
          float viewDistance=distance(cameraPosition,surface);
          float fineFade=1.-smoothstep(160.,1150.,viewDistance);
          vec2 windField=texture2D(cloudMap,p*.00086+vec2(time*.00008,.57)).rg-.5;
          float rolling=sin(dot(p,vec2(.041,.054))-time*.74+windField.x*7.);
          float a=dot(p,vec2(.26,.48))+time*1.3+rolling*.82;
          float b=dot(p,vec2(-.34,.23))+time*.96+rolling*.33;
          float c=dot(p,vec2(.93,.76))-time*2.4+sin(p.y*.18);
          float d=dot(p,vec2(-1.27,.88))+time*2.1;
          vec2 tilt=windField*.040+.043*vec2(.47,.88)*cos(a)*(1.-smoothstep(.5,3.,fwidth(a)))+.025*vec2(-.83,.56)*cos(b)*(1.-smoothstep(.5,3.,fwidth(b)))
            +fineFade*(.019*vec2(.77,.63)*cos(c)+.013*vec2(-.83,.57)*cos(d));
          vec2 chop=texture2D(cloudMap,p*vec2(.014,.033)+windField*.08+time*.004).rg-.5;
          float swell=texture2D(cloudMap,p*vec2(.004,.008)-time*.001).r;
          tilt=(tilt*.71+chop*vec2(.135,.23)*(.45+swell))*(1.+overcast*.84);
          vec3 normal=normalize(vec3(tilt.x,1.,tilt.y));
          vec3 reflected=reflect(-eye,normal);
          vec3 reflection=addClouds(airColor(reflected,0.),reflected,cameraPosition);
          if(mirrorMix>.001) {
            vec2 hit=mirrorPosition.xy/max(.001,mirrorPosition.w)*.5+.5+tilt*.062;
            vec2 margin=min(hit,1.-hit);
            float valid=smoothstep(0.,.045,min(margin.x,margin.y))*step(.01,mirrorPosition.w);
            reflection=mix(reflection,texture2D(mirrorMap,hit).rgb,mirrorMix*valid*.62);
          }
          vec2 uv=(p-extent.xy)/(extent.zw-extent.xy);
          float valid=step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);
          float bank=texture2D(coast,vec2(uv.x,1.-uv.y)).r*valid;
          vec3 subsurface=mix(deep,shallow,smoothstep(.08,.88,bank)*.70);
          subsurface*=.76+swell*.52+rolling*.035;
          float fresnel=.095+.82*pow(1.-clamp(dot(normal,eye),0.,1.),3.25);
          vec3 color=mix(subsurface,reflection,fresnel);
          vec3 halfDirection=normalize(eye+sun);
          float spec=max(0.,dot(halfDirection,normal));
          float shine=pow(spec,340.)*.77+pow(spec,94.)*.215+pow(spec,30.)*.04;
          float glitter=pow(spec,1750.)*smoothstep(.36,.63,swell+chop.x);
          color+=sunlight*(shine*1.45+glitter*5.)*(1.09-.98*dusk)*(1.-overcast);
          float shoreline=smoothstep(.46,.93,bank)*smoothstep(.78,.98,cos(b+rolling*1.8))*fineFade;
          color+=cloudLit*shoreline*.085;
          gl_FragColor=vec4(color,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }
      `
    });
    surface.extensions.derivatives=true;
    const lake=water.mesh(surface);
    scene.add(lake);

    const mirror=new T.PerspectiveCamera();
    const forward=new T.Vector3(), lookAt=new T.Vector3();
    const clip=[new T.Plane(new T.Vector3(0,1,0),-2.65)];
    let target, last=-Infinity, ready=false;
    function updateReflection(renderer,camera,seconds,enabled,refresh) {
      waves.mirrorMix.value=enabled&&ready?1:0;
      if(!enabled || !refresh || seconds-last<.24) return;
      if(!target) {
        target=new T.WebGLRenderTarget(480,300,{depthBuffer:true});
        waves.mirrorMap.value=target.texture;
      }
      mirror.position.copy(camera.position);
      mirror.position.y=5.3-camera.position.y;
      camera.getWorldDirection(forward);
      forward.y*=-1;
      mirror.up.set(0,-1,0);
      mirror.lookAt(lookAt.copy(mirror.position).add(forward));
      mirror.projectionMatrix.copy(camera.projectionMatrix);
      mirror.updateMatrixWorld();
      waves.mirrorMatrix.value.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
      const saved=renderer.getRenderTarget(), planes=renderer.clippingPlanes;
      const shadows=renderer.shadowMap.needsUpdate;
      try {
        lake.visible=false;
        renderer.shadowMap.needsUpdate=false;
        renderer.clippingPlanes=clip;
        renderer.setRenderTarget(target);
        dome.position.copy(mirror.position);
        renderer.render(scene,mirror);
        ready=true;
        waves.mirrorMix.value=1;
        last=seconds;
      } finally {
        renderer.setRenderTarget(saved);
        renderer.clippingPlanes=planes;
        renderer.shadowMap.needsUpdate=shadows;
        lake.visible=true;
        dome.position.copy(camera.position);
      }
    }

    return {
      setLight(index,renderer) {
        const mood=skies[index];
        const colors={skyTop:mood.top,skyHaze:mood.haze,sunGlow:mood.glow,cloudLit:mood.lit,
          cloudShade:mood.shade,sunlight:mood.glow,deep:mood.deep,shallow:mood.shallow};
        for(const [name,color] of Object.entries(colors)) waves[name].value.set(color);
        air.sun.value.set(...mood.direction).normalize();
        air.dusk.value=index===2?1:0;
        air.sunset.value=index===1?1:0;
        air.horizonColor.value.set(mood.fog);
        // Cache one probe per time of day, independent of transition progress.
        if(!probes[index]) {
          const target=new T.WebGLCubeRenderTarget(64);
          const camera=new T.CubeCamera(.1,16,target);
          probeMaterial.uniforms.overcast={value:0};
          camera.update(renderer,probeScene);
          probes[index]=target;
        }
        scene.environment=probes[index].texture;
        last=-Infinity;
        return {...mood,index,sunDirection:air.sun.value};
      },
      render(renderer,camera,seconds,reflections,refresh) {
        air.horizonColor.value.copy(scene.fog.color);
        flight(seconds);
        dome.position.copy(camera.position);
        air.time.value=seconds;
        updateReflection(renderer,camera,seconds,reflections,refresh);
      }
    };
  }

  window.MadisonAtmosphere={create};
})();
