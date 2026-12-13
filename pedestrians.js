(() => {
  'use strict';

  const T=THREE;

  // Individual fabric panels sag between the ribs. Share this geometry
  // across the crowd, including the scalloped hem and darker seams.
  function umbrella(geo) {
    const cloth=geo.batch(),edge=new T.Color(.42,.42,.42),seam=new T.Color(.62,.62,.62);
    for(let panel=0;panel<8;panel++) {
      const color=new T.Color().setScalar(panel%2?.84:1);
      const point=(u,v)=>{
        const a=(panel+u)*Math.PI/4;
        const radius=v*(.598-.041*Math.sin(u*Math.PI));
        return [Math.sin(a)*radius,.245*(1.-v*v)-.033*v*Math.sin(u*Math.PI),Math.cos(a)*radius];
      };
      for(let j=0;j<4;j++) {
        const u=j/4,b=u+.25;
        for(let k=0;k<3;k++) {
          const t=k/3,s=(k+1)/3;
          cloth.quad(point(u,t),point(b,t),point(b,s),point(u,s),color);
          if(!j) cloth.quad(point(0,t),point(.026,t),point(.026,s),point(0,s),seam);
        }
        const left=point(u,1),right=point(b,1);
        cloth.quad(left,right,[right[0],right[1]-.02,right[2]],[left[0],left[1]-.02,left[2]],edge);
      }
    }
    const material=new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true,roughness:.39});
    return cloth.mesh(material);
  }

  function sidewalks(geo,shelters) {
    const road=geo.data.roads.filter(([name,kind])=>name==='State Street' && kind===2)
      .flatMap(([, ,width,,points])=>points.slice(1).map((b,i)=>({a:points[i],b,width})));
    const lanes=[];
    for(const side of [-1,1]) {
      let points=[];
      function finish() {
        if(points.length>16) lanes.push({side,points});
        points=[];
      }
      for(let x=-1000;x<=-194;x+=2) {
        const edge=road.find(({a,b,width})=>width>=7 && x>=Math.min(a[0],b[0]) && x<=Math.max(a[0],b[0]));
        if(!edge) { finish(); continue; }
        const {a,b,width}=edge,t=(x-a[0])/(b[0]-a[0]);
        const center=a[1]+(b[1]-a[1])*t;
        const offsets=[1.10,.80,1.41,.51,1.65];
        const offset=offsets.find(n=>{
          const z=center+side*(width/2+n);
          return !geo.inBuilding(x,z,.27) && !shelters.some(s=>s.blocks(x,z));
        });
        if(offset===undefined) { finish(); continue; }
        points.push([x,center+side*(width/2+offset)]);
      }
      finish();
    }
    return lanes;
  }

  function neighborhoodTracks(geo,layout) {
    const names=new Set(['North Park Street','Langdon Street','Howard Temin Lakeshore Path','West Dayton Street',
      'West Gilman Street','West Mifflin Street','South Carroll Street','East Main Street','East Wilson Street',
      'East Gorham Street','East Washington Avenue','Williamson Street','North Paterson Street','Rutledge Street']);
    const tracks=[],occupied=new Set();
    for(const [name,kind,width,bridge,line,rapid] of geo.data.roads) {
      if(!names.has(name) || kind===4 || bridge || rapid && width<9) continue;
      for(let i=1;i<line.length;i++) {
        const [ax,az]=line[i-1],[bx,bz]=line[i],length=Math.hypot(bx-ax,bz-az);
        if(length<23) continue;
        const dx=(bx-ax)/length,dz=(bz-az)/length;
        for(const side of kind===3?[0]:[1,-1]) {
          const offset=(width*.5+1.06)*side;
          let start=null;
          for(let along=3;along<=length-2;along+=2.5) {
            const x=ax+dx*along-dz*offset,z=az+dz*along+dx*offset;
            const clear=!geo.inBuilding(x,z,.29) && !geo.onWater(x,z) && !layout.stops.some(([,sx,sz])=>Math.hypot(sx-x,sz-z)<9);
            if(clear) start??=along;
            const end=clear?along:along-2.5;
            if((!clear || along+2.5>length-2) && start!==null) {
              const span=end-start;
              const tx=ax+dx*start-dz*offset,tz=az+dz*start+dx*offset;
              const spacing=kind===3?23:rapid?46:35;
              for(let s=7;s<span-5;s+=spacing) {
                const key=Math.floor((tx+dx*s)/9)+','+Math.floor((tz+dz*s)/9);
                if(occupied.has(key) || tracks.length>=162) continue;
                occupied.add(key);
                tracks.push({tx,tz,dx,dz,span,s,path:kind===3});
              }
              start=null;
            }
          }
        }
      }
    }
    return tracks;
  }

  function create(scene,geo,layout,market,city) {
    const shelters=layout.stops.filter(([name])=>name==='State Street').map(([,x,z,dx,dz])=>{
      const position=(px,pz)=>[(px-x)*dx+(pz-z)*dz,(px-x)*dz-(pz-z)*dx];
      return {
        blocks(px,pz) {
          const [along,across]=position(px,pz);
          return along>-6.05 && along<3.0 && Math.abs(across+1)<.37 ||
            Math.abs(along-6.13)<.86 && Math.abs(across+.67)<.34;
        },
        lift(px,pz) {
          const [along,across]=position(px,pz);
          return Math.abs(along)<9.74 && Math.abs(across)<1.50?.329:0;
        }
      };
    });
    const rng=geo.random(70433),walkers=[];
    const jackets=[0x913f38,0x45768b,0x8b8062,0x4c6450,0x4a4965,0xb06b46,0xa5a69d,0x6f3d53];
    const trousers=[0x333b48,0x403e42,0x554942,0x496473,0x6d5b52];
    const skin=[0xbd8560,0xa96848,0xd5a180,0x7e523c,0xe7b594,0xa17760];
    function person(track) {
      walkers.push({...track,height:.85+rng()*.22,phase:rng()*Math.PI*2,pace:1.04+rng()*.41,progress:1,
        jacket:new T.Color(jackets[Math.floor(rng()*jackets.length)]),
        trousers:new T.Color(trousers[Math.floor(rng()*trousers.length)]),
        skin:new T.Color(skin[Math.floor(rng()*skin.length)]),
        hair:new T.Color(rng()<.28?0x776650:0x332c2a),bag:rng()<(track.market ? .60 : .34)});
    }
    for(const {side,points} of sidewalks(geo,shelters)) {
      const distance=points.at(-1)[0]-points[0][0];
      const count=Math.floor(distance/(side>0?35:38));
      for(let i=0;i<count;i++) {
        const offset=(i+.24+rng()*.52)*distance/count;
        const direction=i%2===0?1:-1;
        person({side,points,distance,along:offset,direction,lateral:-.22});
        if(rng()<.31 && offset+1.47<distance) person({side,points,distance,along:offset+1.47,direction,lateral:.39});
      }
    }
    if(market) for(let i=0;i<132;i++) {
      const along=(i+rng()*.62)*market.loop.length/132;
      person({along,market:true,lateral:(rng()-.5)*2.92,pause:rng()*120});
    }
    for(const lane of neighborhoodTracks(geo,layout)) {
      const s=lane.s+rng()*4;
      const signals=layout.signals.flatMap(signal=>{
        const vx=signal.x-lane.tx,vz=signal.z-lane.tz;
        const point=vx*lane.dx+vz*lane.dz;
        if(Math.abs(vx*lane.dz-vz*lane.dx)>19 || point<1 || point>lane.span-1) return [];
        const scores=signal.axes.map(axis=>Math.abs(axis.dx*lane.dx+axis.dz*lane.dz));
        return [{signal,point,axis:Number(scores[1]>scores[0])}];
      });
      person({lane,signals,along:s,direction:rng()<.5?-1:1});
    }
    for(const actor of city?.people || []) {
      person({cityActor:actor});
      const {jacket,trousers,skin,hair}=walkers.at(-1);
      actor.appearance={jacket,trousers,skin,hair};
    }
    if(!walkers.length) return ()=>{};
    const crossings=layout.signals.filter(({x,z})=>x>=-1004&&x<=-191&&Math.abs(z-(.021*x-1.8))<11)
      .map(signal=>({signal,axis:Math.abs(signal.axes[0].dx)>Math.abs(signal.axes[1].dx)?0:1}));
    const matte=new T.MeshLambertMaterial();
    function parts(geometry,count,material=matte) {
      const mesh=new T.InstancedMesh(geometry,material,count);
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.frustumCulled=false;
      mesh.count=0;
      scene.add(mesh);
      return mesh;
    }
    const shirt=new T.LatheGeometry([[0,-.28],[.19,-.27],[.18,-.20],[.165,-.09],
      [.21,.125],[.216,.18],[.185,.208],[.085,.242],[0,.242]].map(p=>new T.Vector2(...p)),14);
    const torso=parts(shirt,walkers.length);
    const hips=parts(new T.SphereGeometry(1,9,6),walkers.length);
    const head=parts(new T.SphereGeometry(.122,10,7),walkers.length);
    const hair=parts(new T.SphereGeometry(.125,9,6,0,Math.PI*2,0,Math.PI*.59),walkers.length);
    const detail=parts(new T.SphereGeometry(1,9,6),walkers.length*10);
    const legs=parts(new T.CapsuleGeometry(.068,.32,3,8),walkers.length*4);
    const arms=parts(new T.CapsuleGeometry(.051,.225,3,8),walkers.length*4);
    const extremities=parts(new T.SphereGeometry(1,8,5),walkers.length*4);
    const bags=parts(new T.CapsuleGeometry(.133,.19,3,8),walkers.length);
    const instruments=parts(new T.SphereGeometry(1,10,7),city?4:0);
    const guitarNecks=parts(new T.BoxGeometry(1,1,1),city?4:0);
    const shadowSize=10,shadowInk=document.createElement('canvas');
    shadowInk.width=shadowInk.height=shadowSize;
    const ink=shadowInk.getContext('2d');
    const soft=ink.createRadialGradient(5,5,.1,5,5,5);
    soft.addColorStop(0,'#2b283382');
    soft.addColorStop(1,'#2b283300');
    ink.fillStyle=soft;
    ink.fillRect(0,0,shadowSize,shadowSize);
    const shade=parts(new T.PlaneGeometry(.95,.66).rotateX(-Math.PI/2),walkers.length,
      new T.MeshBasicMaterial({map:new T.CanvasTexture(shadowInk),transparent:true,depthWrite:false}));
    const motions=[torso,hips,head,hair,legs,arms,extremities,bags,shade,instruments,guitarNecks,detail];
    const fabric=umbrella(geo);
    const covers=parts(fabric.geometry,walkers.length,fabric.material);
    const handles=parts(new T.CylinderGeometry(.009,.012,1.09,7),walkers.length);
    motions.push(covers,handles);
    const colors=[0xf15646,0xebac36,0x30788e,0x454576,0x0e676c,0xc82f5a,0x8bafaa,0x384355].map(c=>new T.Color(c));
    const rain=geo.weather.uniforms.rain;
    const accessories=geo.random(35741);
    for(const walker of walkers) {
      walker.openAt=.06+.51*accessories();
      if(accessories()<.82) walker.umbrella=colors[Math.floor(accessories()*colors.length)];
    }
    for(const mesh of motions) if(mesh!==shade) mesh.receiveShadow=true;
    const step=new T.Object3D();
    const bagColor=new T.Color(0x52564e),shoeColor=new T.Color(0x383838);
    const maple=new T.Color(0xb8773e),fingerboard=new T.Color(0x613f30);
    let lastTime;
    return (seconds,camera,reduced)=>{
      const dt=lastTime===undefined?0:Math.min(.2,Math.max(0,seconds-lastTime));
      lastTime=seconds;
      for(const mesh of motions) mesh.count=0;
      for(const walker of walkers) {
        const {points,height,pace,side}=walker;
        let x,z,dx,dz,lift;
        const actor=walker.cityActor;
        if(actor) {
          if(actor.phase==='idle' || actor.phase==='onboard') continue;
          ({x,z,dx,dz,lift}=actor);
          walker.progress=actor.moving?1:0;
        } else if(walker.market) {
          const moving=(seconds+walker.pause)%29>2.8;
          walker.progress+=(Number(moving)-walker.progress)*Math.min(1,dt*4);
          walker.along=(walker.along+pace*.75*walker.progress*dt)%market.loop.length;
          [x,z]=market.loop.sample(walker.along,walker.lateral);
          const [nextX,nextZ]=market.loop.sample(walker.along+.61,walker.lateral);
          dx=nextX-x; dz=nextZ-z;
          lift=.114;
        } else if(walker.lane) {
          const {tx,tz,dx:ux,dz:uz,span}=walker.lane;
          const next=walker.signals.find(signal=>{
            const approach=(signal.point-walker.along)*walker.direction;
            return approach>4.5 && approach<7.3;
          });
          const moving=!next || MadisonTraffic.signalPhase(next.signal,next.axis,seconds)<MadisonTraffic.green;
          walker.progress+=(Number(moving)-walker.progress)*Math.min(1,dt*6);
          walker.along+=pace*walker.direction*walker.progress*dt;
          if(walker.along<=0 || walker.along>=span) {
            walker.along=geo.clamp(walker.along,0,span);
            walker.direction*=-1;
          }
          x=tx+ux*walker.along;z=tz+uz*walker.along;
          dx=ux*walker.direction;dz=uz*walker.direction;
          lift=.105;
        } else {
          const px=points[0][0]+walker.along;
          const cross=crossings.find(({signal})=>{
            const distance=(signal.x-px)*walker.direction;
            return distance>=6.4 && distance<8.2;
          });
          const walking=!cross || MadisonTraffic.signalPhase(cross.signal,cross.axis,seconds)<MadisonTraffic.green;
          walker.progress+=(Number(walking)-walker.progress)*Math.min(1,dt*8);
          walker.along+=walker.direction*pace*walker.progress*dt;
          if(walker.along<=0 || walker.along>=walker.distance) {
            walker.along=geo.clamp(walker.along,0,walker.distance);
            walker.direction*=-1;
          }
          const index=Math.min(points.length-2,Math.floor(walker.along/2)),t=(walker.along-index*2)*.5;
          const [x0,z0]=points[index],[x1,z1]=points[index+1];
          x=x0+(x1-x0)*t;
          const middle=z0+(z1-z0)*t;
          z=middle+walker.lateral*side;
          if(geo.inBuilding(x,z,.23) || shelters.some(s=>s.blocks(x,z))) z=middle;
          lift=.095+Math.max(0,...shelters.map(s=>s.lift(x,z)));
          dx=walker.direction; dz=(z1-z0)*dx*.5;
        }
        walker.phase+=pace*dt*7.0*walker.progress;
        if(Math.hypot(x-camera.position.x,z-camera.position.z)>(reduced?220:360) || camera.position.y>geo.ground(x,z)+320) continue;
        const y=geo.ground(x,z)+lift,yaw=Math.atan2(dx,dz);
        const swing=Math.sin(walker.phase)*walker.progress;
        const bob=-swing*swing*.042;
        function place(mesh,across,up,along,rx,sx,sy,sz,color) {
          step.position.set(x+height*(across*Math.cos(yaw)+along*Math.sin(yaw)),y+up*height,
            z+height*(-across*Math.sin(yaw)+along*Math.cos(yaw)));
          step.rotation.set(rx,yaw,0,'YXZ');
          step.scale.set(sx*height,sy*height,sz*height);
          step.updateMatrix();
          const pick=mesh.count++;
          mesh.setMatrixAt(pick,step.matrix);
          if(color) mesh.setColorAt(pick,color);
        }
        place(torso,0,1.23+bob,0,.055,1.02,1.01,.67,walker.jacket);
        place(hips,0,.954+bob,0,0,.179,.109,.110,walker.trousers);
        place(detail,0,1.49+bob,.014,0,.068,.104,.067,walker.skin);
        place(head,0,1.624+bob,.03,0,.805,1.065,.89,walker.skin);
        place(hair,0,1.65+bob,.008,-.33,.881,.89,1.0,walker.hair);
        if(Math.abs(camera.position.x-x)+Math.abs(camera.position.z-z)<28) {
          place(detail,0,1.60+bob,.133,.18,.016,.025,.015,walker.skin);
          place(detail,0,1.562+bob,.125,0,.023,.004,.004,walker.hair);
          for(const side of [-1,1]) {
            place(detail,.094*side,1.607+bob,.017,0,.016,.026,.013,walker.skin);
            place(detail,.038*side,1.623+bob,.13,0,.012,.007,.006,walker.hair);
            place(detail,.038*side,1.644+bob,.129,0,.021,.005,.005,walker.hair);
          }
        }
        const performing=actor?.phase==='perform';
        const music=performing && (actor.feature==='library'||actor.feature==='state');
        const cover=performing || actor?.phase==='boarding' || !walker.umbrella?0:
          T.MathUtils.smoothstep(rain.value,walker.openAt,walker.openAt+.25);
        if(cover>0) {
          place(covers,.224,1.856+bob,.159,-.093,cover,1,cover,walker.umbrella);
          place(handles,.224,1.596+bob,.183,-.093,1,1,1,shoeColor);
        }
        if(music) {
          place(instruments,-.107,1.085,.208,.09,.158,.198,.057,maple);
          place(guitarNecks,.106,1.135,.22,.035,.295,.049,.035,fingerboard);
        } else if(walker.bag) place(bags,0,1.21+bob,-.177,.04,1,.84,.53,bagColor);
        for(const side of [-1,1]) {
          // The trailing heel lifts during swing, while the stance leg stays extended.
          const stride=side*swing*.34;
          const passing=Math.max(0.,side*Math.cos(walker.phase))*walker.progress;
          const thigh=stride+.04+passing*.31,calf=stride-.04-passing*.56;
          const kneeY=.922+bob-.41*Math.cos(thigh),kneeZ=.41*Math.sin(thigh);
          const ankleY=kneeY-.416*Math.cos(calf),ankleZ=kneeZ+.416*Math.sin(calf);
          place(legs,side*.093,.922+bob-.205*Math.cos(thigh),kneeZ*.5,-thigh,1.13,1.14,1.2,walker.trousers);
          place(legs,side*.093,(kneeY+ankleY)*.5,(kneeZ+ankleZ)*.5,-calf,.89,1.12,.94,walker.trousers);
          place(extremities,side*.093,ankleY-.036,ankleZ+.058,passing*.43,.066,.055,.139,shoeColor);
          const gesture=performing?Math.sin(seconds*3.7+side*.56)*.22:0;
          const holding=side>0?cover:0;
          const upper=performing?-.32+gesture:T.MathUtils.lerp(stride+.11,.11,holding);
          const lower=performing?-1.67+gesture:T.MathUtils.lerp(stride-.24,-1.94,holding);
          const shoulderY=1.398+bob,elbowY=shoulderY-.274*Math.cos(upper),elbowZ=-.274*Math.sin(upper);
          const handY=elbowY-.27*Math.cos(lower),handZ=elbowZ-.27*Math.sin(lower);
          const reach=side*(performing?.174:.224);
          place(arms,reach,(shoulderY+elbowY)*.5,elbowZ*.5,upper,1.2,1.17,1.25,walker.jacket);
          place(arms,reach,(elbowY+handY)*.5,(elbowZ+handZ)*.5,lower,.96,1.10,1,walker.jacket);
          place(extremities,reach,handY,handZ,lower,.036,.072,.044,walker.skin);
        }
        place(shade,0,.012,0,0,1,1,1);
      }
      for(const mesh of motions) {
        if(!mesh.count) continue;
        mesh.instanceMatrix.needsUpdate=true;
        if(mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
      }
    };
  }

  window.MadisonPedestrians={create};
})();
