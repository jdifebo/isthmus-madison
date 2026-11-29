(() => {
  'use strict';

  const T=THREE;
  const leafCutoff=.36;
  const profiles=[
    {height:18,radius:6.4,spread:1,shape:.42,leaf:0x789647},
    {height:17,radius:5.3,spread:.89,shape:.44,leaf:0x8caa55},
    {height:21,radius:6.9,spread:1.04,shape:.45,leaf:0x648b46},
    {height:19,radius:4.2,spread:.68,shape:.48,leaf:0x426750},
    {height:10,radius:4.7,spread:.94,shape:.37,leaf:0x739452}
  ];

  function leafMipmaps(canvas) {
    const levels=[canvas];
    const cutoff=Math.ceil(leafCutoff*255);
    const base=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    let opaque=0;
    for(let i=3;i<base.length;i+=4) if(base[i]>=cutoff) opaque++;
    const coverage=opaque/(canvas.width*canvas.height);
    for(let size=canvas.width/2;size>=1;size/=2) {
      const mip=document.createElement('canvas');
      mip.width=mip.height=size;
      const ink=mip.getContext('2d');
      ink.imageSmoothingQuality='high';
      ink.drawImage(canvas,0,0,size,size);
      const image=ink.getImageData(0,0,size,size),pixels=image.data;
      const histogram=new Uint32Array(256);
      for(let i=3;i<pixels.length;i+=4) histogram[pixels[i]]++;
      // Keep the same filled area after minification averages leaf edges with transparent texels.
      const target=Math.max(1,Math.round(coverage*size*size));
      let quantile=255,count=histogram[255];
      while(quantile>0 && count<target) count+=histogram[--quantile];
      const gain=Math.min(2.5,Math.max(1,(cutoff+2)/Math.max(1,quantile)));
      if(gain>1) {
        for(let i=3;i<pixels.length;i+=4) pixels[i]*=gain;
        ink.putImageData(image,0,0);
      }
      levels.push(mip);
    }
    return levels;
  }

  function drawnSpray(random,variant,needles) {
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=256;
    const ink=canvas.getContext('2d');
    const rng=random(29235+variant*431);
    // Layers of leaves curl around several centers, with gaps between the sprays.
    const centers=[[.47,.50,.30],[.28,.43,.17],[.69,.44,.19],[.56,.71,.21],[.51,.24,.17],[.30,.63,.12]];
    for(let layer=0;layer<3;layer++) {
      for(const [cx,cy,spread] of centers) {
        for(let i=0;i<61;i++) {
          const a=rng()*Math.PI*2,r=Math.sqrt(rng())*spread;
          const x=(cx+Math.cos(a)*r)*256,y=(cy+Math.sin(a)*r*.83)*256;
          const length=(8+rng()*12)*(1-layer*.13), width=length*(needles?.10:.26+rng()*.23);
          const brightness=Math.round(113+layer*35+rng()*46);
          ink.save();
          ink.translate(x,y);
          ink.rotate(rng()*Math.PI);
          ink.beginPath();
          ink.moveTo(-length*.65,0);
          ink.quadraticCurveTo(-length*.04,-width,length*.62,0);
          ink.quadraticCurveTo(length*.16,width*.93,-length*.65,0);
          ink.fillStyle='rgb('+brightness+','+Math.min(255,brightness+12)+','+Math.max(0,brightness-25)+')';
          ink.fill();
          if(layer>0) {
            ink.strokeStyle='#fff2a33b';
            ink.lineWidth=.55;
            ink.beginPath();
            ink.moveTo(-length*.42,0);
            ink.lineTo(length*.46,0);
            ink.stroke();
          }
          ink.restore();
        }
      }
    }
    return canvas;
  }

  function leafTexture(random,boughs,variant,needles) {
    let canvas;
    if(boughs && !needles) {
      const image=boughs.image,half=image.width/2;
      canvas=document.createElement('canvas');
      canvas.width=canvas.height=512;
      const ink=canvas.getContext('2d');
      ink.imageSmoothingQuality='high';
      ink.drawImage(image,variant*half,0,half,image.height,0,0,512,512);
    } else {
      canvas=drawnSpray(random,variant,needles);
    }
    const texture=new T.CanvasTexture(canvas);
    texture.mipmaps=leafMipmaps(canvas);
    texture.generateMipmaps=false;
    texture.colorSpace=T.SRGBColorSpace;
    texture.anisotropy=4;
    return texture;
  }

  function windMaterial(options,clock,strength,flutter=0) {
    const material=new T.MeshLambertMaterial(options);
    material.customProgramCacheKey=()=>strength+':'+flutter;
    material.onBeforeCompile=shader=>{
      shader.uniforms.wind=clock;
      shader.vertexShader=shader.vertexShader.replace('#include <common>',`
        #include <common>
        uniform float wind;
      `).replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vec3 planted=instanceMatrix[3].xyz;
        float height=max(0.,position.y);
        float gust=sin(planted.x*.12+planted.z*.10+wind*1.24)*.68
          +sin(planted.z*.30-wind*2.26)*.32;
        transformed.x+=gust*height*height*`+strength+`;
        transformed.z+=gust*height*height*`+(strength*.48)+`;
      `+(flutter?`
        float tremor=sin(wind*5.7+position.x*28.+position.z*18.+planted.z);
        transformed.y+=tremor*height*`+flutter+`;
      `:''));
    };
    return material;
  }

  function treeTemplate(type,random) {
    const profile=profiles[type],rng=random(3531+type*647),pine=type===3;
    const aspect=profile.height/profile.radius;
    const point=(x,y,z)=>new T.Vector3(x,y,z);
    const buffers=()=>({position:[],normal:[],color:[],uv:[],index:[]});
    const wood=buffers(),foliage=buffers();
    function surface(data) {
      const shape=new T.BufferGeometry();
      for(const name of ['position','normal','color','uv']) {
        shape.setAttribute(name,new T.Float32BufferAttribute(data[name],name==='uv'?2:3));
      }
      shape.setIndex(data.index);
      return shape;
    }
    // Join tapered rings through each bend. Work in tree-radius units so tilted limbs stay round.
    function limb(stations,radii,sides) {
      const base=wood.position.length/3;
      const axis=stations.at(-1).clone().sub(stations[0]);
      axis.y*=aspect;
      const across=axis.cross(point(0,0,1)).normalize();
      for(let row=0;row<stations.length;row++) {
        const at=stations[row],tangent=stations[Math.min(row+1,stations.length-1)].clone().sub(stations[Math.max(0,row-1)]);
        tangent.y*=aspect;
        tangent.normalize();
        const around=tangent.clone().cross(across).normalize(),right=around.clone().cross(tangent);
        for(let i=0;i<=sides;i++) {
          const a=i*Math.PI*2/sides;
          const n=right.clone().multiplyScalar(Math.cos(a)).addScaledVector(around,Math.sin(a));
          const r=radii[row];
          wood.position.push(at.x+n.x*r,at.y+n.y*r/aspect,at.z+n.z*r);
          wood.normal.push(n.x,n.y*aspect,n.z);
          const light=.83+.075*Math.sin(a+1.3);
          wood.color.push(.69*light,.59*light,.50*light);
          wood.uv.push(i/sides,at.y);
          if(row && i<sides) {
            const b=base+row*(sides+1)+i,p=b-sides-1;
            wood.index.push(p,p+1,b+1,p,b+1,b);
          }
        }
      }
    }
    // The bottom-center texel is the cut stem. Grow the entire spray out from its parent limb.
    function spray(root,heading,width,rise,reach,roll,tone) {
      const base=foliage.position.length/3;
      const forward=point(Math.cos(heading),0,Math.sin(heading)),right=point(-forward.z,0,forward.x);
      const shade=(y)=>.87+Math.min(.19,Math.max(0,y-.32)*.30);
      for(const [u,v] of [[0,0],[1,0],[1,1],[0,1],[.5,.53]]) {
        const side=u*2-1,arch=(1-side*side)*Math.sin(v*Math.PI);
        const p=root.clone().addScaledVector(right,side*width)
          .addScaledVector(forward,reach*(v+.13*arch));
        p.y+=rise*(v+.15*arch-.10*Math.abs(side))+side*roll;
        foliage.position.push(p.x,p.y,p.z);
        const n=point(p.x*.71,(p.y-.52)*2.05+.90,p.z*.71).normalize();
        foliage.normal.push(n.x,n.y*aspect,n.z);
        const value=tone*shade(p.y);
        foliage.color.push(value,value,value);
        foliage.uv.push(u,v);
      }
      for(let i=0;i<4;i++) foliage.index.push(base+i,base+(i+1)%4,base+4);
    }
    const foot=point(0,-.012,0),fork=point(.024,pine?.22:type===1?.38:.28,-.015);
    const bend=point(-.059,.61,.063),peak=point(.047,pine?1.02:.91,-.027);
    limb([foot,fork,bend,peak],[.071,.047,.030,.005],8);
    if(pine) {
      for(let tier=0;tier<5;tier++) {
        const y=.34+tier*.147,reach=(.98-tier*.19)*profile.spread;
        for(let i=0;i<5;i++) {
          const a=i*2*Math.PI/5+tier*2.4+rng()*.28;
          const tip=point(Math.cos(a)*reach,y-.032,Math.sin(a)*reach);
          limb([point(0,y+.048,0),tip],[.022-tier*.003,.004],4);
          spray(point(0,y+.045,0),a,reach*.77+.10,-.075-tier*.004,reach*1.38,
            (rng()-.5)*.065,.76+tier*.052+rng()*.12);
        }
      }
    } else {
      const count=type===4?8:11;
      for(let i=0;i<count;i++) {
        const t=i/(count-1),a=i*2.399+rng()*.60;
        const reach=profile.spread*(.42+.28*Math.sin((t+.12)*Math.PI)+rng()*.16);
        const y=(type===4?.42:type===1?.49:.45)+t*.28+(rng()-.5)*.075;
        const end=point(Math.cos(a)*reach,y,Math.sin(a)*reach);
        const split=fork.clone().lerp(bend,t*.87);
        const elbow=point(end.x*.36,split.y+(y-split.y)*.61,end.z*.36);
        elbow.x+=Math.sin(a)*.10;
        limb([split,elbow,end],[.036-t*.014,.019-t*.006,.005],5);
        const tip=point(end.x*.73-Math.sin(a)*.19,y+.039,end.z*.73+Math.cos(a)*.19);
        limb([elbow,tip],[.015,.003],3);
        const width=.32+rng()*.18,reachOut=.34+rng()*.19,h=profile.shape*(.34+rng()*.16);
        spray(end,a-.32,width,h,reachOut,(rng()-.5)*.12,.94+rng()*.14);
        spray(tip,a+1.05,width*1.06,h*1.15,reachOut*.91,(rng()-.5)*.14,.89+rng()*.15);
        spray(elbow.clone().lerp(end,.78),a-1.13,width*.94,h*.53,reachOut*1.09,(rng()-.5)*.14,.92+rng()*.14);
      }
      for(let i=0;i<6;i++) {
        const a=i*2.399;
        const root=bend.clone().lerp(peak,.26+i*.104);
        spray(root,a,.40+rng()*.13,profile.shape*(.38+rng()*.13),.43+rng()*.18,(rng()-.5)*.14,.94+rng()*.14);
      }
    }
    return {bark:surface(wood),leaves:surface(foliage)};
  }

  function treeGroves(scene,geo,clock,boughs,green) {
    const {data,ground,inBuilding,onWater,random,clamp}=geo;
    const [west,north,east,south]=data.bounds;
    const rng=random(819408),groves=new Map();
    function plant(x,z,diameter,type) {
      if(x<west || x>east || z<north || z>south || inBuilding(x,z,.80) || onWater(x,z)) return;
      const profile=profiles[type],jitter=rng();
      const maturity=Math.pow(Math.max(2,diameter || 7+rng()*10)/36,.58);
      const height=clamp(profile.height*(.22+maturity*.77)*(.74+rng()*.56),2.65,profile.height*1.39);
      const radius=clamp(profile.radius*(.18+maturity*.75)*(.69+rng()*.66),.78,profile.radius*1.35);
      const key=Math.floor(x/240)+','+Math.floor(z/240)+','+type;
      if(!groves.has(key)) groves.set(key,{type,entries:[]});
      groves.get(key).entries.push([x,ground(x,z),z,height,radius,jitter]);
    }
    for(const [x,z,diameter,type] of data.trees) plant(x,z,diameter,type ?? 0);
    for(const [x,z] of [[-78,30],[-79,-31],[-34,76],[39,72],[78,30],[72,-36],[35,-78],[-32,-76]]) {
      plant(x,z,27+Math.round(rng()*7),rng()<.44?2:0);
    }
    // The state grounds are outside the municipal street-tree inventory. Sample crowns in the survey.
    const grounds=random(81378),centres=[];
    for(let i=0;i<1300 && centres.length<84;i++) {
      const x=grounds()*276-138,z=grounds()*276-138;
      if(Math.abs(x+3.6)+Math.abs(z)>145 || Math.min(Math.abs(x+3.6),Math.abs(z))<14 || !green(x,z)) continue;
      if(inBuilding(x,z,3) || centres.some(([a,b])=>(x-a)**2+(z-b)**2<106)) continue;
      const path=geo.nearestRoad(x,z);
      if(path && path.distance<path.width*.5+2.1) continue;
      centres.push([x,z]);
      plant(x,z,32+grounds()*22,grounds()<.52?2:0);
    }
    // Approximate crown centers from the aerial survey where the street inventory misses the park interior.
    const orton=data.parks.find(([name])=>name==='Orton Park');
    if(orton) {
      const shadeTrees=[
        [1751,-775,28],[1774,-758,22],[1754,-744,47],[1737,-761,31],[1729,-744,39],
        [1690,-736,43],[1709,-727,21],[1733,-722,46],[1749,-725,36],[1766,-718,29],
        [1652,-692,23],[1671,-704,52],[1691,-708,29],[1720,-705,33],[1746,-710,49],
        [1759,-695,18],[1703,-670,47],[1702,-653,31],[1684,-634,38],[1660,-636,42],
        [1659,-659,26],[1726,-671,36],[1724,-688,41],[1644,-655,16],[1670,-678,49],[1696,-632,23]
      ];
      for(const [x,z,diameter] of shadeTrees) {
        if(geo.inPolygon(x,z,orton[1])) plant(x,z,diameter,diameter>30?2:0);
      }
    }

    const bark=new T.MeshLambertMaterial({vertexColors:true,color:0xb4a68c});
    bark.onBeforeCompile=shader=>{
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 barkUV;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\nbarkUV=uv;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec2 barkUV;')
        .replace('#include <color_fragment>',`
          #include <color_fragment>
          float grain=(barkUV.x+.005*sin(barkUV.y*41.)+.008*sin(barkUV.y*16.))*119.38;
          float ridges=sin(grain)+.40*sin(grain*2.)+.17*sin(grain*6.);
          float fissure=smoothstep(.65,1.20,ridges)*(.65+.35*sin(barkUV.y*94.+grain));
          diffuseColor.rgb*=.87+.15*sin(grain*.53)*sin(barkUV.y*12.+grain)-fissure*.37;
        `);
    };
    function canopyMaterial(variant,needles=false) {
      const material=windMaterial({
        vertexColors:true,map:leafTexture(random,boughs,variant,needles),
        alphaTest:leafCutoff,side:T.DoubleSide
      },clock,.035);
      const wind=material.onBeforeCompile;
      material.onBeforeCompile=shader=>{
        wind(shader);
        shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',
          '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
      };
      material.customProgramCacheKey=()=> 'tree foliage';
      return material;
    }
    const broad=canopyMaterial(0),open=canopyMaterial(1),pine=canopyMaterial(0,true);
    const canopies=[broad,open,broad,pine,open];
    const templates=profiles.map((_,type)=>treeTemplate(type,random));
    const transform=new T.Object3D(),tint=new T.Color(),white=new T.Color(0xffffff);
    for(const {type,entries} of groves.values()) {
      const template=templates[type];
      const branches=new T.InstancedMesh(template.bark,bark,entries.length);
      const crown=new T.InstancedMesh(template.leaves,canopies[type],entries.length);
      for(const [i,[x,y,z,h,r,seed]] of entries.entries()) {
        transform.position.set(x,y,z);
        transform.scale.set(r,h,r*(.77+seed*.48));
        transform.rotation.y=seed*Math.PI*2;
        transform.updateMatrix();
        branches.setMatrixAt(i,transform.matrix);
        crown.setMatrixAt(i,transform.matrix);
        tint.set(profiles[type].leaf).offsetHSL((seed-.5)*.038,.018-seed*.048,(seed-.5)*.10);
        crown.setColorAt(i,tint.lerp(white,boughs && type!==3?.64:.14));
      }
      for(const mesh of [branches,crown]) {
        mesh.castShadow=true;
        mesh.receiveShadow=true;
        mesh.userData.range=1520;
        mesh.computeBoundingSphere();
        scene.add(mesh);
      }
    }
  }

  function canopyColor(photos,bounds) {
    if(!photos.available) return ()=>false;
    const canvas=document.createElement('canvas');
    canvas.width=1024;
    canvas.height=650;
    const context=canvas.getContext('2d',{willReadFrequently:true});
    context.drawImage(photos.detail.image,0,0,canvas.width,canvas.height);
    const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;
    const water=document.createElement('canvas');
    water.width=canvas.width;
    water.height=canvas.height;
    const shoreline=water.getContext('2d',{willReadFrequently:true});
    shoreline.drawImage(photos.waterMask.image,0,0,water.width,water.height);
    const waterPixels=shoreline.getImageData(0,0,water.width,water.height).data;
    const [west,north,east,south]=bounds;
    return (x,z)=>{
      const a=Math.floor((x-west)/(east-west)*canvas.width);
      const b=Math.floor((z-north)/(south-north)*canvas.height);
      if(a<0 || a>=canvas.width || b<0 || b>=canvas.height) return false;
      const index=(a+b*canvas.width)*4;
      if(waterPixels[index+3]>70) return false;
      const r=pixels[index],g=pixels[index+1],blue=pixels[index+2];
      return g>53 && g>r*1.035 && g>blue*1.16;
    };
  }

  function grass(scene,geo,green,clock,paved) {
    const {data,nearestRoad,inBuilding,onWater,random,ground,batch,bounds,indexGrid,inPolygon}=geo;
    const parks=indexGrid(52);
    for(const [name,outline] of data.parks) {
      if(!/Orton Park|James Madison Park|Brittingham Park|Olin Park|Law Park|Tenney Park|Reynolds Park/i.test(name)) continue;
      parks.add(bounds(outline[0]),outline);
    }
    const material=windMaterial({vertexColors:true,side:T.DoubleSide},clock,1.1,.019);
    function blades(near,capacity) {
      const sink=batch(),rng=random(68730);
      for(let i=0;i<(near?9:5);i++) {
        const a=i*2.399+rng()*.52,x=Math.cos(a)*rng()*(near?.137:.23),z=Math.sin(a)*rng()*(near?.137:.23);
        const width=(near?.0049:.008)+rng()*(near?.010:.006);
        const height=(near?.052:.080)+rng()*(i<2?.125:.077);
        const dx=Math.cos(a),dz=Math.sin(a),lean=.035+rng()*.077;
        const root=new T.Color().setScalar(.61+rng()*.24),tip=root.clone().multiplyScalar(1.31);
        const point=(t,w)=>[x+dx*w-dz*lean*t*t,height*t,z+dz*w+dx*lean*t*t];
        const u=point(0,-width),v=point(0,width),left=point(.51,-width*.53),right=point(.51,width*.53);
        sink.quad(u,v,right,left,root);
        sink.triangle(left,right,point(1,0),tip);
      }
      const meadow=new T.InstancedMesh(sink.mesh(material).geometry,material,capacity);
      meadow.instanceMatrix.setUsage(T.DynamicDrawUsage);
      meadow.instanceColor=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage);
      meadow.count=0;
      meadow.frustumCulled=false;
      meadow.receiveShadow=true;
      scene.add(meadow);
      return meadow;
    }
    const lawn=blades(true,6800),meadow=blades(false,3700);
    const object=new T.Object3D();
    const tint=new T.Color();
    function grows(x,z) {
      const capitol=Math.abs(x)<99 && Math.abs(z)<92 && Math.abs(x+4)>15 && Math.abs(z)>15;
      const ax=Math.abs(x+3.56),az=Math.abs(z);
      if(ax+az<162 && Math.min(ax,az)<10.5) return false;
      if(!capitol && !green(x,z) && !parks.at(x,z).some(poly=>inPolygon(x,z,poly) && !onWater(x,z))) return false;
      if(paved(x,z) || inBuilding(x,z,.28)) return false;
      const road=nearestRoad(x,z);
      return !road || road.distance>road.width*.5+(road.kind<=2?1.98:.26);
    }
    function layer(mesh,tile,subdivisions,near) {
      const memo=new Map();
      const capacity=mesh.instanceMatrix.count;
      const matrices=new Float32Array(capacity*16),colors=new Float32Array(capacity*3);
      const samples=subdivisions**2;
      function patch(i,j,end) {
        const key=i+','+j;
        let cell=memo.get(key);
        if(cell) memo.delete(key);
        else {
          if(memo.size>=270) memo.delete(memo.keys().next().value);
          cell={entries:[],sample:0,rng:random((i*45991)^(j*98171)^(near?0x493f2:0x240133))};
        }
        memo.set(key,cell);
        const {rng,entries}=cell;
        while(cell.sample<samples) {
          const stop=Math.min(samples,cell.sample+4);
          for(;cell.sample<stop;cell.sample++) {
            const a=Math.floor(cell.sample/subdivisions),b=cell.sample%subdivisions;
            const x=(i+(a+rng())/subdivisions)*tile,z=(j+(b+rng())/subdivisions)*tile;
            if(grows(x,z)) entries.push([x,ground(x,z)+.009,z,rng(),rng()]);
          }
          if(performance.now()>=end) break;
        }
        return cell;
      }
      const offsets=[];
      for(let a=-5;a<=5;a++) for(let b=-5;b<=5;b++) offsets.push([a,b,a*a+b*b]);
      offsets.sort((a,b)=>a[2]-b[2]);
      let shown,pending;
      const distance=(i,j,job)=>Math.hypot(i-job.i,j-job.j)*tile;
      function show(job) {
        const start=shown===job?job.uploaded:0;
        if(job.count>start) {
          for(const [attribute,buffer,stride] of [[mesh.instanceMatrix,matrices,16],[mesh.instanceColor,colors,3]]) {
            const offset=start*stride,length=(job.count-start)*stride;
            attribute.array.set(buffer.subarray(offset,offset+length),offset);
            attribute.addUpdateRange(offset,length);
            attribute.needsUpdate=true;
          }
        }
        mesh.count=job.count;
        mesh.visible=true;
        shown=job;
        job.uploaded=job.count;
        job.uploadTime=performance.now();
      }
      return (x,z,height,reduced,cameraCut)=>{
        if(height>=(near?11:24)) {mesh.visible=false;return;}
        const i=Math.floor(x/tile),j=Math.floor(z/tile);
        const radius=near?(reduced?11:16):(reduced?30:45);
        mesh.visible=Boolean(shown && distance(i,j,shown)<radius);
        if(shown?.complete && i===shown.i && j===shown.j && reduced===shown.reduced) {pending=null;return;}
        if(!pending || pending.reduced!==reduced || distance(i,j,pending)>radius*.55) {
          pending={i,j,reduced,px:(i+.5)*tile,pz:(j+.5)*tile,offset:0,entry:0,count:0,uploaded:0,
            stream:!mesh.visible || !mesh.count,uploadTime:-Infinity,complete:false};
        }
        if(cameraCut) return;
        // Keep nearby grass visible, or stream the closest blades first after a jump.
        const job=pending,margin=radius+tile*.75;
        const end=performance.now()+1.15;
        do {
          const next=offsets[job.offset];
          if(!next || next[2]*tile*tile>margin*margin || job.count>=capacity) {
            job.complete=true;
            show(job);
            pending=null;
            return;
          }
          const [a,b]=next;
          const cell=patch(job.i+a,job.j+b,end);
          for(;job.entry<cell.entries.length && job.count<capacity;job.entry++) {
            const [lx,ly,lz,seed,color]=cell.entries[job.entry];
            const away=(lx-job.px)**2+(lz-job.pz)**2;
            const extent=radius-(near?seed*3:seed*8);
            if(away>extent*extent || !near && away>(reduced?160:490) && seed<.38) continue;
            const clump=Math.sin(lx*1.38+lz*.50)*Math.sin(lz*1.20-lx*.23);
            object.position.set(lx,ly,lz);
            object.rotation.y=seed*6.283;
            object.scale.set(.91+seed*.44,.66+color*.48+clump*.21,.91+seed*.44);
            object.updateMatrix();
            object.matrix.toArray(matrices,job.count*16);
            tint.setHSL(.171+color*.070,.43+seed*.17,.30+color*.08+clump*.026).toArray(colors,job.count*3);
            job.count++;
          }
          if(cell.sample<samples) break;
          job.offset++;
          job.entry=0;
        } while(performance.now()<end);
        if(job.stream && job.count>job.uploaded && performance.now()-job.uploadTime>=75) show(job);
      };
    }
    const close=layer(lawn,4,14,true),distance=layer(meadow,9,10,false);
    return (x,z,height,reduced,cameraCut)=>{
      close(x,z,height,reduced,cameraCut);
      distance(x,z,height,reduced,cameraCut);
    };
  }

  function frontGardens(scene,geo,plantings,clock) {
    const {ground,random,batch}=geo;
    const rng=random(27333), shrub=new T.IcosahedronGeometry(1,1);
    const positions=shrub.getAttribute('position');
    for(let i=0;i<positions.count;i++){
      const x=positions.getX(i),y=positions.getY(i),z=positions.getZ(i);
      const bulge=1+.14*Math.sin(x*13.8+z*6.1)*Math.cos(y*10-z*3.4);
      positions.setXYZ(i,x*bulge,y*bulge,z*bulge);
    }
    const flower=batch(),leaf=new T.Color(0x558447),petal=new T.Color(0xe4c6ac);
    for(let n=0;n<6;n++) {
      const angle=n*2.399,x=Math.sin(angle)*.18,z=Math.cos(angle)*.18,h=.27+rng()*.27;
      flower.triangle([0,0,0],[x,h,z],[x+.019,h-.01,z+.022],leaf);
      const center=[x,h,z];
      for(let k=0;k<5;k++) {
        const a=k*Math.PI*2/5;
        flower.triangle(center,[x+Math.cos(a)*.064,h+.032,z+Math.sin(a)*.064],
          [x+Math.cos(a+.8)*.065,h+.019,z+Math.sin(a+.8)*.065],petal);
      }
    }
    const shrubMaterial=new T.MeshLambertMaterial(),petals=windMaterial({vertexColors:true,side:T.DoubleSide},clock,.14);
    const bloomGeometry=flower.mesh(petals).geometry;
    const groups=new Map();
    for(const detail of plantings) {
      const [x,z,,seed]=detail,kind=seed>.54?'shrubs':'flowers';
      const key=Math.floor(x/140)+','+Math.floor(z/140)+','+kind;
      if(!groups.has(key)) groups.set(key,{kind,items:[]});
      groups.get(key).items.push(detail);
    }
    const dummy=new T.Object3D(), color=new T.Color();
    for(const {kind,items} of groups.values()) {
      const isShrub=kind==='shrubs';
      const mesh=new T.InstancedMesh(isShrub?shrub:bloomGeometry,isShrub?shrubMaterial:petals,items.length);
      for(let i=0;i<items.length;i++) {
        const [x,z,r,seed]=items[i];
        dummy.position.set(x,ground(x,z)+(isShrub?r*.51:.12),z);
        dummy.rotation.y=seed*11.7;
        dummy.scale.set(isShrub?r:1.25,isShrub?r*.68:1.18,isShrub?r*.82:1.29);
        dummy.updateMatrix();
        mesh.setMatrixAt(i,dummy.matrix);
        mesh.setColorAt(i,isShrub?color.set(0x4f7137).offsetHSL((seed-.72)*.22,0,(seed-.72)*.24):
          color.set([0xf5c98f,0xe3a97f,0xddd5f1,0xe1adb7][Math.floor(seed*7)]));
      }
      mesh.computeBoundingSphere();
      mesh.userData.range=310;
      scene.add(mesh);
    }
  }

  function gardenBeds(scene,geo) {
    const {ground,batch,random,box,mergeLandmark}=geo;
    const rng=random(14389);
    const soil=batch(),flowers=batch();
    const locations=[
      [-72,-19,5.2,1.37],[-71,20,5.2,1.46],[-21,-75,1.48,5.3],[18,-75,1.42,5.3],
      [72,-19,4.8,1.38],[71,21,5.3,1.40],[-20,73,1.62,5.5],[19,73,1.53,5.4]
    ];
    for(const [x,z,rx,rz] of locations) {
      const ring=Array.from({length:26},(_,i)=>[x+Math.cos(i*Math.PI/13)*rx,z+Math.sin(i*Math.PI/13)*rz]);
      const middle=[x,ground(x,z)+.076,z];
      for(let i=0;i<ring.length;i++) {
        const p=(index)=>[ring[index][0],ground(...ring[index])+.092,ring[index][1]];
        soil.triangle(middle,p((i+1)%ring.length),p(i),new T.Color(0x3e3129).multiplyScalar(.74+rng()*.39));
      }
      for(let i=0;i<111;i++) {
        const a=rng()*Math.PI*2,r=Math.sqrt(rng())*.93;
        const px=x+Math.cos(a)*r*rx,pz=z+Math.sin(a)*r*rz,py=ground(px,pz)+.06;
        const stem=new T.Color(0x516b38).multiplyScalar(.81+rng()*.42);
        const h=.20+rng()*.55, angle=rng()*Math.PI*2;
        const swayX=Math.cos(angle)*.07,swayZ=Math.sin(angle)*.07;
        flowers.triangle([px-.018,py,pz],[px+.021,py,pz],[px+swayX,py+h,pz+swayZ],stem);
        flowers.triangle([px,py+.09,pz],[px+Math.sin(angle)*.15,py+h*.5,pz+Math.cos(angle)*.14],
          [px+swayX*.6,py+h*.65,pz+swayZ*.62],stem.clone().multiplyScalar(1.18));
        const blossom=new T.Color([0xe5a748,0xc8a2d7,0xe5d4b3,0xb77293,0xf0bd66][Math.floor(rng()*5)]);
        const top=[px+swayX,py+h,pz+swayZ];
        for(let petal=0;petal<5;petal++) {
          const angle=petal*2*Math.PI/5, radius=.026+rng()*.04;
          const center=[top[0]+Math.cos(angle)*radius,top[1]+.021,top[2]+Math.sin(angle)*radius];
          flowers.triangle(top,[center[0]+.027,center[1],center[2]-.016],
            [center[0]-.022,center[1]+.019,center[2]+.023],blossom);
        }
      }
    }
    const groundMesh=soil.mesh(new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}));
    const gardenMesh=flowers.mesh(new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}));
    groundMesh.receiveShadow=gardenMesh.receiveShadow=true;
    scene.add(groundMesh,gardenMesh);
    const furnishings=new T.Group();
    const wood=new T.MeshLambertMaterial({color:0x92684d});
    const iron=new T.MeshLambertMaterial({color:0x45504a});
    for(const [x,z,angle] of [[-81,24,0],[-80,-25,Math.PI],[-25,-80,Math.PI/2],[25,-80,-Math.PI/2],
      [82,26,Math.PI],[-89,47,Math.PI/2],[132,-778,-.7]]) {
      const bench=new T.Group();
      bench.position.set(x,ground(x,z),z);
      bench.rotation.y=angle;
      furnishings.add(bench);
      for(const ix of [-.77,.77]) {
        box(bench,.095,.55,.55,ix,.245,0,iron);
        box(bench,.07,.55,.06,ix,.67,.29,iron);
      }
      for(const slat of [-.19,-.055,.08,.215]) box(bench,1.93,.052,.11,0,.53,slat,wood);
      for(const sy of [.73,.88]) box(bench,1.93,.091,.06,0,sy,.285,wood);
    }
    mergeLandmark(furnishings);
    scene.add(furnishings);
  }

  function create(scene,geo,photos,clock,homes) {
    const green=canopyColor(photos,geo.data.bounds);
    treeGroves(scene,geo,clock,photos.trees,green);
    const updateGrass=grass(scene,geo,green,clock,homes.paved);
    frontGardens(scene,geo,homes.plantings,clock);
    gardenBeds(scene,geo);
    return (player,camera,reduced,cameraCut)=>{
      const [x,z,altitude]=player || [camera.position.x,camera.position.z,camera.position.y];
      const height=altitude?altitude-geo.ground(x,z):0;
      updateGrass(x,z,height,reduced,cameraCut);
    };
  }

  window.MadisonLandscape={create};
})();
