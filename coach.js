(() => {
  'use strict';

  const T=THREE;
  // The player's bench on each side and the front window seat stay free.
  // Remaining rows correspond to the seat positions in traffic.js.
  const places=[
    [0,.84,1.32],[0,-.84,-.05],[0,.84,-.08],[0,-.84,-4.37],[0,.84,-4.17],
    [1,-.84,-3.16],[1,.84,-3.16],[1,.84,-1.95],[1,.84,-.51],
    [1,-.84,.11],[1,.84,.99],[1,-.84,1.32],[1,.84,2.22],
    [1,.13,-2.55],[1,-.12,-1.5],[1,.15,-.33],[1,-.12,.85],[1,.13,2.02],
    [0,.16,-3.78],[0,-.12,-2.85]
  ];
  const views=[
    {name:'Aisle',along:-1.43,across:0,look:0,standing:true},
    {name:'Right window',along:-1.43,across:-.74,look:1.23},
    {name:'Left window',along:-1.36,across:.74,look:-1.23},
    {name:'Front row',along:1.54,across:-.55,look:-.10}
  ];

  // Local cabin illumination does not add any real-time lights to the city.
  function interior(material,upholstery=false) {
    const liner=material.clone();
    liner.customProgramCacheKey=()=>upholstery?'coach cloth':'coach lighting';
    liner.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 cabin;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\ncabin=position;');
      shader.fragmentShader='varying vec3 cabin;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        float strip=exp(-abs(abs(cabin.x)-.65)*3.);
        float light=.25+.22*strip+.42*smoothstep(1.4,2.75,cabin.y);
        `+(upholstery?`
          vec2 weave=vec2(cabin.x+cabin.z,cabin.y)*vec2(18.,32.);
          weave.x+=mod(floor(weave.y),2.)*.5;
          vec2 f=fract(weave);
          float thread=smoothstep(.26,.32,f.x)*(1.-smoothstep(.53,.61,f.x));
          diffuseColor.rgb*=.79+.53*thread;
          diffuseColor.rgb+=vec3(.022,.048,.067)*thread*step(.48,f.y);
        `:'')+`
        totalEmissiveRadiance+=diffuseColor.rgb*light*vec3(1.,.85,.69);
      `);
    };
    return liner;
  }

  function passengerGlass(weather) {
    const glass=new T.MeshPhongMaterial({color:0x82b4c9,transparent:true,opacity:.095,depthWrite:false,
      specular:0xc6dae2,shininess:74,side:T.DoubleSide});
    glass.forceSinglePass=true;
    glass.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,weather.uniforms);
      shader.vertexShader='varying vec2 paneUV;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\npaneUV=abs(normal.x)>.5?position.zy:position.xy;');
      shader.fragmentShader=`
        varying vec2 paneUV;
        uniform float rainClock, rain, wetness;
        vec2 waterBead(vec2 cell,float slide) {
          vec3 h=fract(vec3(floor(cell).xyx)*vec3(.1031,.1030,.0973));
          h+=dot(h,h.yzx+33.33);
          h=fract((h.xxy+h.yzz)*h.zyx);
          vec2 delta=fract(cell)-.5-(h.xy-.5)*.51;
          delta.x+=.038*slide*sin(paneUV.y*160.);
          delta.y*=.88-.33*slide;
          float radius=.034+h.z*.112;
          float d=length(delta)/radius;
          float body=(1.-smoothstep(.65,1.,d))*smoothstep(.2,.47,h.x);
          float glint=1.-smoothstep(.08,.44,length(delta/radius-vec2(-.23,.31)));
          return vec2(body,glint*body);
        }
      `+shader.fragmentShader.replace('#include <opaque_fragment>',`
        if(rain>.001 || wetness>.01) {
          vec2 beads=waterBead(paneUV*29.,0.)*wetness;
          vec2 trail=waterBead(paneUV*vec2(13.,9.)+vec2(.12,rainClock*.73),1.)*rain;
          vec2 drop=beads+trail;
          outgoingLight+=vec3(.48,.60,.77)*drop.y;
          diffuseColor.a+=drop.x*.40;
        }
        #include <opaque_fragment>
      `);
    };
    return glass;
  }

  function occupants() {
    const sphere=new T.SphereGeometry(1,12,9);
    const material=new T.MeshLambertMaterial();
    material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*vec3(.37,.32,.27);');
    };
    const sections=[0,1].map(()=>{
      const mesh=new T.InstancedMesh(sphere,material,480);
      mesh.frustumCulled=false;
      mesh.count=0;
      return mesh;
    });
    const seats=new Map(),pose=new T.Object3D();
    const shoes=new T.Color(0x252736),driver={jacket:new T.Color(0x426280),trousers:new T.Color(0x2d3857),
      skin:new T.Color(0xa86f51),hair:new T.Color(0x302a28)};
    function person([section,x,z],style,id,operator=false) {
      const mesh=sections[section],standing=Math.abs(x)<.4;
      const y=standing?1.53:1.08;
      const {jacket,trousers,skin,hair}=style;
      const turn=operator?0:Math.sin(id*43)*.28;
      function oval(color,a,b,c,w,h,d,tilt=0,angle=0) {
        pose.rotation.set(tilt,angle,0,'YXZ');
        pose.position.set(x+a,y+b,z+c);
        pose.scale.set(w,h,d);
        pose.updateMatrix();
        mesh.setMatrixAt(mesh.count,pose.matrix);
        mesh.setColorAt(mesh.count++,color);
      }
      oval(jacket,0,.244,0,.214,.315,.135,.07);
      oval(jacket,0,.435,.018,.235,.115,.126);
      oval(skin,0,.535,.027,.063,.102,.061);
      oval(skin,0,.666,.049,.098,.136,.113,0,turn);
      oval(hair,0,.726,.022,.109,.105,.125,-.24,turn);
      oval(hair,0,.655,-.024,.103,.119,.070);
      if(id%3===1) oval(hair,0,.704,-.111,.077,.073,.077);
      for(const s of [-1,1]) {
        oval(skin,s*.096,.65,.034,.018,.029,.015);
        oval(hair,s*.039+turn*.10,.67,.151-s*turn*.037,.014,.007,.008);
        oval(jacket,s*.21,.305,.045,.061,.182,.064,-.20);
        oval(jacket,s*.20,.175,.195,.052,.061,.155,operator?-.46:.24);
        oval(skin,s*.184,operator?.245:.14,.33,.043,.038,.08);
        if(!standing) oval(trousers,s*.102,.036,.192,.098,.098,.296);
        oval(trousers,s*.102,standing?-.42:-.16,standing?0:.399,.074,standing?.49:.25,.082);
        oval(shoes,s*.102,standing?-.885:-.434,standing?.042:.47,.079,.064,.144);
      }
    }
    function release() {
      for(const mesh of sections) mesh.removeFromParent();
      seats.clear();
    }
    function update(actor) {
      const riders=(actor.riders || []).filter(r=>r.phase==='onboard');
      if(sections[0].parent===actor.body && seats.size===riders.length && riders.every(r=>seats.has(r))) return;
      if(sections[0].parent!==actor.body) {
        release();
        actor.body.add(sections[0]);
        actor.trailer.add(sections[1]);
      }
      for(const person of seats.keys()) if(!riders.includes(person)) seats.delete(person);
      const used=new Set(seats.values());
      for(const rider of riders) if(!seats.has(rider)) {
        const place=places.find(p=>!used.has(p));
        if(place) { seats.set(rider,place); used.add(place); }
      }
      for(const mesh of sections) mesh.count=0;
      person([0,.74,4.03],driver,0,true);
      for(const [rider,place] of seats) person(place,rider.appearance || driver,rider.id);
      for(const mesh of sections) {
        mesh.instanceMatrix.needsUpdate=true;
        if(mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
      }
    }
    return {update,release};
  }
  window.MadisonCoach={views,occupants,passengerGlass,interior};
})();
