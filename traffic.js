(() => {
  'use strict';

  const T=THREE;
  const avenue='East Washington Avenue';
  const cycle=44, green=18.5, yellow=21;
  const checkInSeconds=20;
  const turnCommitMargin=.25;
  const signalPhase=(signal,axis,time)=>signal.cityHold?cycle-1:(time+signal.phase+axis*cycle/2)%cycle;

  function corridor(roads,direction) {
    const edges=roads.filter(([name,kind,width,,line])=>name===avenue && kind<=1 && width>=7.5 &&
      (line.at(-1)[0]-line[0][0])*direction>.12 && Math.min(line[0][0],line.at(-1)[0])>=162);
    return longestChain(edges);
  }

  function longestChain(edges) {
    const key=point=>point.join(',');
    const starts=new Map(), tails=new Set();
    for(const edge of edges) {
      starts.set(key(edge[4][0]),edge);
      tails.add(key(edge[4].at(-1)));
    }
    let longest=[],length=0;
    for(const edge of edges) {
      if(tails.has(key(edge[4][0]))) continue;
      const chain=[];
      let part=edge, distance=0;
      while(part && !chain.includes(part)) {
        chain.push(part);
        const line=part[4];
        for(let i=1;i<line.length;i++) distance+=Math.hypot(line[i][0]-line[i-1][0],line[i][1]-line[i-1][1]);
        part=starts.get(key(line.at(-1)));
      }
      if(distance>length) { longest=chain; length=distance; }
    }
    return longest;
  }

  function path(points) {
    const segments=[];
    let length=0;
    for(let i=1;i<points.length;i++) {
      const [a,b]=[points[i-1],points[i]],dx=b[0]-a[0],dz=b[1]-a[1];
      const span=Math.hypot(dx,dz);
      if(span<.025) continue;
      segments.push({a,b,dx:dx/span,dz:dz/span,span,start:length});
      length+=span;
    }
    function sample(s) {
      const at=Math.min(length,Math.max(0,s));
      let low=0,high=segments.length-1;
      while(low<high) {
        const mid=(low+high)>>1;
        if(segments[mid].start+segments[mid].span<at) low=mid+1;
        else high=mid;
      }
      const {a,dx,dz,start}=segments[low],t=at-start;
      return [a[0]+dx*t,a[1]+dz*t,dx,dz];
    }
    function project(x,z) {
      let nearest;
      for(const {a,start,dx,dz,span} of segments) {
        const along=Math.min(span,Math.max(0,(x-a[0])*dx+(z-a[1])*dz));
        const distance=Math.hypot(x-a[0]-dx*along,z-a[1]-dz*along);
        if(!nearest || distance<nearest.distance) nearest={s:start+along,distance,dx,dz};
      }
      return nearest;
    }
    function remaining(s) {
      return [sample(s).slice(0,2),...segments.filter(part=>part.start+part.span>s+.05).map(part=>part.b)];
    }
    return {sample,project,length,points,remaining};
  }

  function runningLane(chain,kind,stops) {
    const controls=[];
    for(const [, ,width,,line] of chain) {
      const bus=width/2-1.81;
      const offset=kind==='bus'?bus:kind==='outer'?1.83-width/2:kind==='local'?-Math.min(1.67,width*.19):Math.min(0,1.83-width/2+3.31);
      for(let i=1;i<line.length;i++) {
        const [a,b]=[line[i-1],line[i]],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
        if(len<.025) continue;
        const last=controls.at(-1);
        if(last) { last[2]=(last[2]+offset)*.5; }
        else controls.push([...a,offset]);
        controls.push([...b,offset]);
      }
    }
    const points=controls.map(([x,z,off],i)=>{
      const a=controls[Math.max(0,i-1)],b=controls[Math.min(i+1,controls.length-1)];
      const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      return [x+(b[1]-a[1])*off/length,z-(b[0]-a[0])*off/length];
    });
    if(kind!=='bus') return path(points);
    const original=path(points);
    // Keep the body clear of the platform, including places where the lane narrows at an intersection.
    const platforms=stops.map(([name,x,z])=>({name,x,z,...original.project(x,z)})).filter(stop=>stop.distance<10);
    const aligned=[];
    const steps=Math.ceil(original.length/4);
    for(let i=0;i<=steps;i++) {
      const s=i*original.length/steps;
      const [x,z,dx,dz]=original.sample(s);
      let nudge=0;
      for(const stop of platforms) {
        if(Math.abs(s-stop.s)>33) continue;
        const side=(x-stop.x)*(-dz)+(z-stop.z)*dx;
        const end=Math.min(1,(33-Math.abs(s-stop.s))/15);
        nudge=(3.61-side)*end*end*(3-2*end);
      }
      aligned.push([x-dz*nudge,z+dx*nudge]);
    }
    return path(aligned);
  }

  function extendBusLane(highway,guide,direction,market) {
    if(!guide?.length) return {line:highway,downtown:0};
    const center=path(guide),pieces=Math.ceil(center.length/2.6),points=[];
    const joint=highway.sample(direction>0?0:highway.length);
    for(let i=0;i<=pieces;i++) {
      const s=i*center.length/pieces;
      const [x,z]=center.sample(s);
      const [ax,az]=center.sample(s-3.7),[bx,bz]=center.sample(s+3.7);
      const dx=bx-ax,dz=bz-az,span=Math.hypot(dx,dz);
      const onLoop=market && x>-305 && (Math.abs(z)>118 || x>170);
      const offset=onLoop?3.20:x<-640 && z>22?3.34:2.08;
      points.push([x-dz*offset/span,z+dx*offset/span]);
    }
    const join=direction>0?points.at(-1):points[0];
    const delta=[joint[0]-join[0],joint[1]-join[1]];
    for(let step=0;step<Math.min(11,points.length);step++) {
      const point=points[direction>0?points.length-step-1:step],weight=(1-step/11)**2;
      point[0]+=delta[0]*weight;
      point[1]+=delta[1]*weight;
    }
    let routePoints=direction>0?[...points,...highway.points]:[...highway.points,...points];
    if(market) {
      // Give the articulated coaches room at Webster's turn around the East Washington median.
      const [turnX,turnZ]=direction>0?guide.at(-1):guide[0];
      routePoints=routePoints.map(([x,z])=>{
        const t=Math.max(0,1-Math.hypot(x-turnX,z-turnZ)/17),inset=2*t*t*(3-2*t);
        return [x-inset,z+inset];
      });
    }
    const line=path(routePoints);
    return {line,downtown:line.length-highway.length};
  }

  function crossStreetRoutes(roads,layout) {
    return layout.stops.flatMap(([station,,,,,{signal}={}])=>{
      if(!signal) return [];
      const name=station+' Street',streetNames=['North '+name,'South '+name];
      const edges=roads.filter(([street,kind,,bridge])=>!bridge && kind<2 && streetNames.includes(street));
      return [1,-1].flatMap(direction=>{
        const oriented=edges.flatMap(road=>{
          const [,,,,points,,,oneWay]=road;
          const travel=(points.at(-1)[1]-points[0][1])*direction;
          if(travel>0) return [road];
          if(travel===0 || oneWay) return [];
          return [[...road.slice(0,4),points.slice().reverse()]];
        });
        const chain=longestChain(oriented);
        if(!chain.length) return [];
        const line=runningLane(chain,'local',[]);
        const signals=signalsAlong(line,layout);
        if(!signals.some(stop=>stop.signal===signal)) return [];
        return [{kind:'local',name,streetNames,direction,line,downtown:0,signals,stations:[],vehicles:[]}];
      });
    });
  }

  function tripPlan(lanes,junctions,first,last,layout) {
    const points=[],turns=[],stops=[];
    const section=(line,from,to)=>{
      for(let s=from;s<to;s+=4) points.push(line.sample(s).slice(0,2));
      points.push(line.sample(to).slice(0,2));
    };
    let from=first;
    for(const [i,junction] of junctions.entries()) {
      const inbound=lanes[i].line,outbound=lanes[i+1].line;
      const {x,z,signal,street}=junction;
      const stop=signal && lanes[i].signals.find(light=>light.signal===signal);
      if(signal && !stop) return null;
      const near=inbound.project(x,z).s,far=outbound.project(x,z).s;
      const enter=stop?Math.max(near-16,stop.s+1.6):near-8;
      const leave=far+(stop?22:9);
      if(enter<=from || leave>=outbound.length) return null;
      const [ax,az,adx,adz]=inbound.sample(enter),[bx,bz,bdx,bdz]=outbound.sample(leave);
      if(adx*bdz-adz*bdx<.5) return null;
      const reach=Math.hypot(bx-ax,bz-az)*.48;
      const curve=new T.CubicBezierCurve(
        new T.Vector2(ax,az),new T.Vector2(ax+adx*reach,az+adz*reach),
        new T.Vector2(bx-bdx*reach,bz-bdz*reach),new T.Vector2(bx,bz)
      );
      section(inbound,from,enter);
      points.push(...curve.getPoints(16).slice(1).map(point=>[point.x,point.y]));
      turns.push({street,entry:[ax,az],exit:[bx,bz]});
      stops.push({signal,axis:stop?.axis,at:inbound.sample(stop?.s ?? enter-2).slice(0,2)});
      from=leave;
    }
    if(last<=from) return null;
    section(lanes.at(-1).line,from,last);
    const line=path(points);
    const markers=turns.map(({entry,exit,street})=>({street,start:line.project(...entry).s,end:line.project(...exit).s}));
    const signals=signalsAlong(line,layout).filter(light=>!stops.some(stop=>stop.signal===light.signal));
    for(const {signal,axis,at} of stops) signals.push({signal,axis,s:line.project(...at).s});
    signals.sort((a,b)=>a.s-b.s);
    return {line,signals,turns:markers,lanes};
  }

  function patersonDetour(roads,routes,layout,approach,first,goal) {
    const exit=routes.find(route=>route.name==='Paterson Street' && route.direction===1);
    if(!exit) return null;
    const local=(name,east)=>{
      const edges=roads.filter(([street,kind])=>street===name && kind<2);
      const oriented=edges.filter(edge=>!edge[7] || (edge[4].at(-1)[0]>edge[4][0][0])===east).map(edge=>{
        const points=edge[4];
        return (points.at(-1)[0]>points[0][0])===east?edge:[...edge.slice(0,4),points.slice().reverse()];
      });
      const chain=longestChain(oriented);
      return chain.length?{line:runningLane(chain,'local',[]),signals:[],vehicles:[]}:null;
    };
    const livingston='North Livingston Street',mifflin='East Mifflin Street',paterson='North Paterson Street';
    const north=local(livingston,false),east=local(mifflin,true);
    const signal=layout.signals.find(light=>Math.hypot(light.x-729.2,light.z+707.6)<6);
    if(!signal || !north || !east) return null;
    // These mapped junctions on Mifflin have stop control on the detour's approaches.
    const junctions=[{x:signal.x,z:signal.z,signal,street:livingston},
      {x:637.7,z:-800.9,street:mifflin},{x:783.9,z:-939.6,street:paterson}];
    const last=exit.line.project(goal.x,goal.z).s;
    return tripPlan([approach,north,east,exit],junctions,first,last,layout);
  }

  function pilotTrips(roads,routes,layout) {
    const sites=[
      {name:'Blair',direction:1,street:'South Blair Street',destination:'South Blair near East Wilson',end:145},
      {name:'Paterson',direction:-1,street:'North Paterson Street',destination:'Breese Stevens Field block',end:57}
    ];
    return sites.flatMap(site=>{
      const {name,direction,street,destination,end}=site;
      const signal=layout.stops.find(stop=>stop[0]===name)?.[5]?.signal;
      const approach=routes.find(route=>route.kind==='outer' && route.direction===direction);
      const exit=routes.find(route=>route.name===name+' Street' && route.direction===direction);
      const stop=approach?.signals.find(light=>light.signal===signal);
      if(!stop || !exit) return [];
      const inbound=approach.line,outbound=exit.line;
      const crossing=inbound.project(signal.x,signal.z).s;
      const turnFrom=Math.max(crossing-16,stop.s+1.6);
      const turnTo=outbound.project(signal.x,signal.z).s+22;
      const first=Math.max(10,turnFrom-220),last=Math.min(outbound.length-12,turnTo+end);
      const direct=tripPlan([approach,exit],[{x:signal.x,z:signal.z,signal,street}],first,last,layout);
      if(!direct) return [];
      const [x,z]=direct.line.sample(direct.line.length);
      const goal={x,z},id=name.toLowerCase();
      const detour=id==='paterson'?patersonDetour(roads,routes,layout,approach,first,goal):null;
      const entry=direct.signals.find(light=>light.signal===signal);
      if(detour) {
        const position=direct.line.sample(entry.s).slice(0,2);
        const stop={...entry,s:detour.line.project(...position).s};
        detour.signals=detour.signals.filter(light=>light.signal!==signal).concat(stop).sort((a,b)=>a.s-b.s);
      }
      const trip={id,name:name+' car',destination,goal,direct,detour,
        start:Math.max(8,entry.s-45)};
      return [{kind:'trip',direction,line:direct.line,downtown:0,stations:[],vehicles:[],signals:direct.signals,plan:direct,trip}];
    });
  }

  function network(data,layout,market=false) {
    const routes=[],curbs=[];
    const detour=market && Boolean(data.rapidMarket?.length);
    const approaches=detour?data.rapidMarket:data.rapidDowntown;
    for(const direction of [1,-1]) {
      const chain=corridor(data.roads,direction);
      if(!chain.length) continue;
      for(const kind of ['bus','center','outer']) {
        const bus=kind==='bus';
        const highway=runningLane(chain,kind,layout.stops);
        const guide=bus && (approaches || []).find(part=>part[0]===direction)?.[1];
        const {line,downtown}=extendBusLane(highway,guide,direction,detour);
        const stations=bus?layout.stops.flatMap(([name,x,z,dx,dz,info])=>{
          const stop=line.project(x,z);
          if(stop.distance>7 || stop.s<22 || stop.s>line.length-15) return [];
          return [{id:name.toLowerCase(),name,x,z,dx,dz,signal:info?.signal,s:stop.s+7.4}];
        }):[];
        if(guide) for(const [id,name,side,location] of data.brtCurbStops || []) {
          if(side!==direction) continue;
          const temporary=detour && name==='Capitol Square';
          const center=temporary?(direction>0?[127,194]:[-125,-205]):location;
          const projection=line.project(...center);
          const [x,z,dx,dz]=line.sample(projection.s);
          const a=x-dz*3.02,b=z+dx*3.02;
          curbs.push([name,a,b,dx,dz,{id,direction,curb:true,detour:temporary}]);
          stations.push({id,name,x:a,z:b,dx,dz,s:projection.s+7.4,curb:true});
        }
        stations.sort((a,b)=>a.s-b.s);
        routes.push({kind,direction,line,downtown,signals:signalsAlong(line,layout),stations,vehicles:[]});
      }
    }
    const more=['West Johnson Street','East Johnson Street','West Gorham Street','East Gorham Street',
      'West Washington Avenue','West Dayton Street','North Bassett Street','Williamson Street','East Wilson Street'];
    for(const name of more) {
      const edges=data.roads.filter(road=>road[0]===name && road[1]<2 && !road[3]);
      const chain=longestChain(edges);
      if(!chain.length) continue;
      const line=runningLane(chain,'local',[]);
      if(line.length<210) continue;
      routes.push({kind:'local',name,direction:1,line,downtown:0,signals:signalsAlong(line,layout),stations:[],vehicles:[]});
    }
    routes.push(...crossStreetRoutes(data.roads,layout));
    routes.push(...pilotTrips(data.roads,routes,layout));
    return {routes,curbs};
  }

  function signalsAlong(line,layout) {
    const stops=[];
    for(const signal of layout.signals) {
      const {s,distance,dx,dz}=line.project(signal.x,signal.z);
      if(distance>17 || s<17 || s>line.length-16) continue;
      const scores=signal.axes.map(road=>Math.abs(road.dx*dx+road.dz*dz));
      const axis=scores[0]>=scores[1]?0:1;
      if(scores[axis]>=.80) stops.push({s:s-signal.axes[1-axis].extent-3.8,signal,axis});
    }
    return stops.sort((a,b)=>a.s-b.s);
  }

  function updateRoute(route,dt,time,obstacles,city,simTime,holdAt) {
    const {vehicles,line,stations,signals,trip,plan}=route;
    vehicles.sort((a,b)=>b.s-a.s);
    for(let index=0;index<vehicles.length;index++) {
      const car=vehicles[index],leader=vehicles[index-1];
      if(car.dwell>0) {
        car.dwell=Math.max(0,car.dwell-dt);
        car.braking=true;
        if(car.dwell===0) car.stop++;
        continue;
      }
      if(car.s>=line.length-.01) {
        if(car.arrival) { car.finished=true;continue; }
        if(trip) {
          car.departAt ??= time+12;
          if(time<car.departAt || obstacles.some(item=>item.distance<2 && item.s<car.length+12)) continue;
          car.departAt=null;
          car.s=car.length;
          car.speed=0;
          car.stopAt=null;
          car.stopSince=null;
          car.routeChange=null;
          continue;
        }
        const queue=vehicles.at(-1);
        if(queue!==car && queue.s<car.length+16) continue;
        car.s=car.length;
        car.speed=car.cruise*.63;
        car.stop=0;
        car.braking=false;
        continue;
      }
      const station=stations[car.stop];
      let barrier=trip?line.length:station?.s ?? Infinity;
      let reason='Approaching destination';
      if(car.arrival && !car.checkedIn) {
        const at=car.arrival.checkIn;
        if(car.s>=at-.08 && car.speed<.18) car.checkInUntil ??= simTime+checkInSeconds;
        if(car.checkInUntil!=null && simTime>=car.checkInUntil) car.checkedIn=true;
        else barrier=Math.min(barrier,at);
      }
      const upcoming=signals.find(light=>light.s>=car.s-.04 && light!==car.stopAt);
      if(upcoming) {
        const gap=upcoming.s-car.s;
        if(!upcoming.signal) {
          if(gap<=.09 && car.speed<.18) car.stopSince ??= time;
          if(car.stopSince!=null && time-car.stopSince>=1.2) {
            car.stopAt=upcoming;
            car.stopSince=null;
          } else {
            barrier=upcoming.s;
            reason='Stopping at the stop sign';
          }
        } else {
          const phase=signalPhase(upcoming.signal,upcoming.axis,time);
          if((phase>=yellow || phase>=green && gap>=car.speed*car.speed/8.4) && upcoming.s<barrier) {
            barrier=upcoming.s;
            reason=upcoming.signal.cityHold?'Waiting for a walk signal':'Waiting at the light';
          }
        }
      }
      if(holdAt!=null && holdAt>=car.s-.04 && holdAt<=barrier) {
        barrier=holdAt;
        reason='Waiting for room beyond the intersection';
      }
      if(leader) barrier=Math.min(barrier,leader.s-leader.length-2.4);
      for(const obstacle of obstacles) {
        if(obstacle.distance<1.95 && obstacle.s>car.s && obstacle.s-car.s<84 && obstacle.s-3.7<barrier) {
          barrier=obstacle.s-3.7;
          reason='Yielding to traffic';
        }
      }
      const space=Math.max(0,barrier-car.s);
      let limit=car.cruise;
      if(plan?.turns.some(turn=>car.s>turn.start-10 && car.s<turn.end+3)) limit=Math.min(limit,5);
      if(route.downtown && (route.direction>0?car.s<route.downtown+10:car.s>line.length-route.downtown-27)) {
        const [,,dx,dz]=line.sample(car.s-8),[,,ex,ez]=line.sample(car.s+15);
        limit=Math.min(8.8,4.25+5.1*Math.max(0,dx*ex+dz*ez));
      }
      const goal=Math.min(limit,Math.sqrt(space*(car.bus?4.1:5.6)));
      const previous=car.speed;
      const acceleration=goal<previous?(car.bus?4.0:5.6):(car.bus?1.32:2.37);
      car.speed=previous+Math.sign(goal-previous)*Math.min(Math.abs(goal-previous),dt*acceleration);
      const advance=car.speed*dt;
      car.s=Math.min(line.length,car.s+Math.min(advance,space));
      if(advance>=space) car.speed=0;
      car.braking=car.speed<previous-.015 || car.speed<.22 && space<1.2;
      if(trip) car.status=car.speed<.75 || car.braking && space<18?reason:'Driving';
      if(station && station.s-car.s<.12 && station.s<=barrier+.01) {
        car.s=station.s;
        car.speed=0;
        car.dwellTime=car.baseDwell+(city?.serve(car,route,car.stop) || 0);
        car.dwell=car.dwellTime;
      }
    }
  }

  function signTexture(label,background,color) {
    const canvas=document.createElement('canvas');
    canvas.width=512;
    canvas.height=96;
    const ink=canvas.getContext('2d');
    if(background) {
      ink.fillStyle=background;
      ink.fillRect(0,0,512,96);
    }
    ink.font='800 57px sans-serif';
    ink.textAlign='center';
    ink.textBaseline='middle';
    ink.fillStyle=color;
    ink.fillText(label,256,49,482);
    const map=new T.CanvasTexture(canvas);
    map.colorSpace=T.SRGBColorSpace;
    return new T.MeshBasicMaterial({map,alphaTest:.28});
  }

  function shell(sections,material) {
    const vertices=[],indices=[];
    for(const [z,width,bottom,top] of sections) {
      const round=Math.min((top-bottom)*.33,.17);
      vertices.push(-width*.82,bottom,z, -width,bottom+round,z,-width,top-round,z,-width*.83,top,z,
        width*.83,top,z,width,top-round,z,width,bottom+round,z,width*.82,bottom,z);
    }
    for(let row=0;row<sections.length-1;row++) for(let column=0;column<8;column++) {
      const a=row*8+column,b=row*8+(column+1)%8;
      indices.push(a,b,b+8,a,b+8,a+8);
    }
    const last=vertices.length/3-8;
    for(let i=1;i<7;i++) indices.push(0,i+1,i,last,last+i,last+i+1);
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return new T.Mesh(geometry,material);
  }

  function vehicleModels(scene,geo) {
    const {box,cylinder,mergeLandmark}=geo;
    const coat=color=>new T.MeshLambertMaterial({color,side:T.DoubleSide});
    const tire=coat(0x242726),hub=coat(0xb7c2c2),dark=coat(0x25343a);
    const glass=new T.MeshStandardMaterial({color:0x4f6a78,metalness:.55,roughness:.14,side:T.DoubleSide});
    const busGlass=glass.clone();
    const clearGlass=MadisonCoach.passengerGlass(geo.weather);
    const white=coat(0xe3e8de),navy=coat(0x15334f),blue=coat(0x328fc0),lightBlue=coat(0x81cfe2);
    const interior=coat(0x545b61),pole=coat(0xdaba63);
    const seatCloth=coat(0x366075),seatBack=coat(0x33464e),ceiling=coat(0xc7cdca),wallLiner=coat(0xa1a6a4);
    const cabinLight=new T.MeshBasicMaterial({color:0xe4edd8});
    const liners=new Map();
    const whiteLamp=new T.MeshBasicMaterial({color:0xffe9bf});
    const redLamp=new T.MeshBasicMaterial({color:0xcf493b});
    const amberLamp=new T.MeshBasicMaterial({color:0xf0a143});
    const brakeLamp=new T.MeshBasicMaterial({color:0xff381c,toneMapped:false});
    const signs=new Map();
    function textSign(label,width,height,background,color) {
      if(!signs.has(label)) signs.set(label,signTexture(label,background,color));
      return new T.Mesh(new T.PlaneGeometry(width,height),signs.get(label));
    }

    function wheel(group,x,z,bus) {
      const radius=bus?.49:.325, width=bus?.25:.20;
      cylinder(group,radius,radius,width,x,radius,z,tire,bus?16:12).rotation.z=Math.PI/2;
      cylinder(group,radius*.54,radius*.54,width+.017,x,radius,z,hub,12).rotation.z=Math.PI/2;
    }

    const finishes=[0xa5493e,0xc8b6a1,0x5c7688,0xa9bdb8,0x373f4d,0xd2c5ac,0x6e846f,0xa77950]
      .map(color=>new T.MeshStandardMaterial({color,metalness:.31,roughness:.32,side:T.DoubleSide}));
    const sedans=finishes.map((finish,index)=>{
      const group=new T.Group(),utility=index%3===2;
      const length=utility?4.79:4.46,nose=length/2;
      group.add(shell([[-nose,.77,.36,.72],[-nose+.22,.90,.32,.86],[-1.27,.94,.35,.89],
        [.77,.94,.35,.87],[nose-.25,.88,.34,.78],[nose,.77,.38,.69]],finish));
      const top=utility?1.69:1.43;
      group.add(shell([[-1.31,.85,.78,.90],[utility?-1.19:-.72,.74,.87,top-.10],
        [utility?-.95:-.46,.72,.93,top],[.43,.71,.93,top],[.96,.79,.86,.95]],glass));
      group.add(shell([[utility?-1.13:-.63,.69,top-.11,top-.08],[utility?-.95:-.46,.70,top-.03,top+.025],
        [.43,.69,top-.03,top+.022],[.56,.64,top-.09,top-.06]],finish));
      box(group,1.39,.097,.074,0,.48,-nose+.007,tire);
      box(group,.35,.134,.036,0,.622,-nose-.026,white);
      box(group,.92,.126,.054,0,.629,nose+.013,dark);
      for(const bar of [-.032,.022]) box(group,.86,.014,.009,0,.63+bar,nose+.040,hub);
      for(const sign of [-1,1]) {
        wheel(group,sign*.86,-1.34,false);
        wheel(group,sign*.86,1.29,false);
        box(group,.32,.09,.049,sign*.60,.687,nose-.014,whiteLamp);
        box(group,.35,.096,.049,sign*.58,.705,-nose+.014,redLamp);
        box(group,.16,.105,.26,sign*.86,1.03,.48,finish);
        box(group,.12,.37,.07,sign*.73,1.17,-.20,dark);
        box(group,.019,.071,.23,sign*.943,.789,-.23,dark);
      }
      mergeLandmark(group);
      return {group,length};
    });

    function car(index) {
      const {group,length}=sedans[index%sedans.length];
      const body=group.clone();
      const brakeLights=new T.Group();
      for(const side of [-1,1]) box(brakeLights,.32,.064,.058,side*.58,.704,-length/2+.003,brakeLamp);
      body.add(brakeLights);
      scene.add(body);
      return {body,brakeLights,length};
    }

    function bus(direction) {
      const doors=[],cabins=[],panes=[];
      let nextSign;

      function cabin(front) {
        const detail=new T.Group(),back=front?-5.14:-3.65,nose=front?4.83:3.07;
        const length=nose-back,center=(back+nose)/2;
        box(detail,2.42,.042,length,0,.565,center,interior);
        box(detail,.52,.014,length,0,.591,center,seatBack);
        box(detail,2.37,.087,length,0,2.72,center,ceiling);
        for(const side of [-1,1]) {
          box(detail,.067,.055,length-.36,side*.65,2.646,center,cabinLight);
          box(detail,.038,.035,length-.52,side*.80,2.425,center,pole);
          const rows=front?(side<0?[-4.37,-1.61,-.05,1.36]:[-4.17,-1.54,-.08,1.32]):
            (side<0?[-3.16,.11,1.32]:[-3.16,-1.95,-.51,.99,2.22]);
          for(const z of rows) {
            box(detail,.083,.53,.31,side*.77,.83,z,hub);
            box(detail,.70,.104,.495,side*.84,1.014,z,seatCloth);
            const backrest=box(detail,.70,.534,.11,side*.84,1.245,z-.22,seatBack);
            backrest.rotation.x=-.083;
            box(detail,.62,.337,.059,side*.84,1.263,z-.144,seatCloth).rotation.x=-.083;
            box(detail,.119,.071,.08,side*.47,1.365,z-.235,pole);
          }
          for(const z of front?[-3.39,-.86,1.14,2.9]:[-2.48,-.54,1.69]) {
            const entrance=front && z>2;
            cylinder(detail,.018,.018,2.09,side*(entrance?.96:.44),1.635,z,pole,10);
            if(entrance) continue;
            const loop=box(detail,.036,.23,.043,side*.80,2.30,z+.36,dark);
            loop.rotation.z=side*.12;
            box(detail,.117,.033,.058,side*.80,2.194,z+.36,pole);
          }
          const panels=front?[[-5.0,-3.36],[-1.94,2.99],[4.31,4.81]]:
            side<0?[[-3.64,-1.83],[-.52,3.05]]:[[-3.64,3.05]];
          for(const [a,b] of panels) box(detail,.052,.375,b-a,side*1.149,.763,(a+b)/2,wallLiner);
        }
        if(front) {
          box(detail,1.81,.265,.43,0,1.115,4.59,dark);
          box(detail,.60,.66,.55,.82,.838,4.35,interior);
          box(detail,.46,.137,.46,.74,1.13,4.07,seatCloth);
          box(detail,.435,.48,.10,.74,1.34,3.87,seatBack);
          const wheel=new T.Mesh(new T.TorusGeometry(.157,.022,8,20),dark);
          wheel.rotation.x=-.65;
          wheel.position.set(.74,1.40,4.56);
          detail.add(wheel);
          box(detail,.16,.52,.16,-.68,1.095,4.04,dark);
          box(detail,.14,.076,.055,-.68,1.34,3.958,blue);
          box(detail,1.51,.29,.071,-.07,2.36,3.40,dark);
        }
        mergeLandmark(detail);
        for(const mesh of detail.children) {
          mesh.castShadow=mesh.receiveShadow=false;
          const m=mesh.material;
          if(m===cabinLight) continue;
          if(!liners.has(m)) liners.set(m,MadisonCoach.interior(m,m===seatCloth || m===seatBack));
          mesh.material=liners.get(m);
        }
        if(front) {
          nextSign=textSign('ROUTE A',1.32,.24,'#162124','#ffcd74');
          nextSign.rotation.y=Math.PI;
          nextSign.position.set(-.07,2.36,3.348);
          detail.add(nextSign);
        }
        detail.visible=false;
        cabins.push(detail);
        return detail;
      }

      function section(front) {
        const group=new T.Group(),frame=new T.Group();
        group.add(frame);
        const back=front?-5.17:-3.74, nose=front?5.02:3.12;
        box(frame,2.42,.12,nose-back,0,.48,(nose+back)/2,interior);
        frame.add(shell([[back,.99,2.66,3.01],[back+.16,1.265,2.54,3.15],
          [nose-.20,1.265,2.54,3.15],[nose,1.065,2.66,3.01]],white));
        box(frame,1.76,.33,front?3.69:2.14,0,3.237,front?-1.2:-.54,navy);
        for(let i=0;i<6;i++) box(frame,.076,.045,front?3.48:1.9,-.52+i*.208,3.423,front?-1.2:-.54,hub);
        for(const side of [-1,1]) {
          const platform=side>0;
          const openings=platform?(front?[-2.65,3.67]:[]):(front?[-2.80,3.70]:[-1.17]);
          let start=back+.08;
          const z0=front?4.74:3.08;
          box(frame,.145,.13,z0-start,side*1.195,2.615,(z0+start)/2,navy);
          const strip=(begin,end)=>{
            if(end-begin<.04) return;
            const center=(begin+end)/2,length=end-begin;
            box(frame,.099,.60,length,side*1.218,.780,center,white);
            box(frame,.107,.19,length,side*1.219,1.149,center,lightBlue);
            box(frame,.103,.19,length,side*1.22,1.34,center,navy);
            box(frame,.092,1.032,length,side*1.218,1.941,center,busGlass);
            box(frame,.102,.18,length,side*1.22,2.54,center,navy);
            const bays=Math.ceil(length/1.54);
            for(let window=0;window<=bays;window++) box(frame,.145,1.04,.074,side*1.21,1.94,begin+length*window/bays,dark);
            box(frame,.059,.045,length,side*1.27,2.36,center,lightBlue);
          };
          for(const opening of openings) {
            strip(start,opening-.62);
            start=opening+.62;
            box(frame,.39,.074,1.24,side*1.06,.49,opening,hub);
            box(frame,.12,.14,1.26,side*1.23,2.55,opening,navy);
            cylinder(frame,.022,.022,1.86,side*.93,1.43,opening-.50,pole,6);
            for(const slide of [-1,1]) {
              const leaf=new T.Group();
              const position=opening+slide*.302;
              leaf.position.set(side*1.233,0,position);
              box(leaf,.083,.51,.589,0,.776,0,dark);
              box(leaf,.083,.12,.589,0,2.438,0,dark);
              for(const stile of [-1,1]) box(leaf,.083,1.43,.078,0,1.724,stile*.25,dark);
              box(leaf,.089,1.45,.43,side*.012,1.73,0,busGlass);
              box(leaf,.092,.05,.39,side*.017,1.12,0,lightBlue);
              mergeLandmark(leaf);
              doors.push({leaf,position,slide,platform});
              group.add(leaf);
            }
          }
          strip(start,z0);
          const mid=front?.15:1.34;
          box(frame,.106,.27,front?3.95:2.80,side*1.22,.995,mid,blue);
          for(const axle of front?[-3.73,2.16]:[-2.16]) {
            box(frame,.094,.109,1.13,side*1.231,.949,axle,navy);
            wheel(frame,side*1.218,axle,true);
          }
          box(frame,.08,.091,.16,side*1.273,.80,nose-.44,amberLamp);
          if(front) {
            box(frame,.49,.082,.082,side*1.21,2.24,4.98,navy);
            box(frame,.189,.39,.28,side*1.43,2.11,4.99,navy);
          }
        }
        if(front) {
          box(frame,2.33,.826,.235,0,.938,4.90,blue);
          box(frame,2.24,1.27,.17,0,1.94,4.98,busGlass);
          box(frame,2.26,.367,.15,0,2.685,4.925,navy);
          for(const side of [-1,1]) {
            box(frame,.102,1.38,.13,side*1.103,1.91,5.015,navy);
            box(frame,.40,.12,.10,side*.81,.78,5.054,whiteLamp);
            box(frame,.31,.121,.055,side*.86,.598,5.062,amberLamp);
          }
        } else {
          box(frame,2.43,2.13,.14,0,1.546,-3.68,navy);
          box(frame,1.78,.93,.085,0,1.88,-3.782,busGlass);
          box(frame,1.93,.47,.10,0,.783,-3.784,blue);
          for(const side of [-1,1]) box(frame,.19,.48,.075,side*1.01,.87,-3.823,redLamp);
        }
        mergeLandmark(frame);
        for(const side of [-1,1]) {
          const sign=textSign(front?'METRO RAPID':'ELECTRIC',front?3.69:2.36,.34,null,'#f8fbf8');
          sign.position.set(side*1.283,1.00,front?.15:1.37);
          sign.rotation.y=side*Math.PI/2;
          group.add(sign);
        }
        const name=direction>0?'A  SUN PRAIRIE':'A  JUNCTION';
        const display=textSign(front?name:'A',front?1.92:.64,.28,'#171e23','#ffc765');
        display.position.set(0,front?2.70:2.50,front?5.009:-3.79);
        if(!front) display.rotation.y=Math.PI;
        group.add(display);
        group.add(cabin(front));
        group.traverse(mesh=>{ if(mesh.material===busGlass) panes.push(mesh); });
        scene.add(group);
        return group;
      }
      const body=section(true),trailer=section(false);
      const bellows=new T.Group();
      box(bellows,2.24,.18,1.13,0,2.92,0,dark);
      box(bellows,2.24,.12,1.13,0,.60,0,dark);
      for(const side of [-1,1]) box(bellows,.23,2.40,1.13,side*1.023,1.80,0,dark);
      for(let rib=0;rib<8;rib++) {
        const z=-.54+rib*.154;
        box(bellows,2.31,.126,.043,0,3.00,z,tire);
        for(const side of [-1,1]) box(bellows,.152,2.45,.043,side*1.103,1.80,z,tire);
      }
      mergeLandmark(bellows);
      scene.add(bellows);
      const brakeLights=new T.Group();
      for(const side of [-1,1]) box(brakeLights,.158,.40,.077,side*1.01,.87,-3.83,brakeLamp);
      trailer.add(brakeLights);
      const passengerView=enabled=>{
        for(const pane of panes) pane.material=enabled?clearGlass:busGlass;
        for(const detail of cabins) detail.visible=enabled;
      };
      const display=message=>{
        if(!signs.has(message)) signs.set(message,signTexture(message,'#162124','#ffcd74'));
        nextSign.material=signs.get(message);
      };
      return {body,trailer,bellows,doors,brakeLights,passengerView,display,length:18.30};
    }

    function parked(slots) {
      const orient=new T.Object3D();
      for(let i=0;i<sedans.length;i++) {
        const parts=sedans[i].group.children;
        const groups=new Map();
        for(const slot of slots) {
          if(slot.style!==i) continue;
          const key=Math.floor(slot.x/360)+','+Math.floor(slot.z/360);
          if(!groups.has(key)) groups.set(key,[]);
          groups.get(key).push(slot);
        }
        for(const group of groups.values()) for(const part of parts) {
          const mesh=new T.InstancedMesh(part.geometry,part.material,group.length);
          for(const [n,slot] of group.entries()) {
            orient.position.set(slot.x,slot.y+.244,slot.z);
            orient.rotation.y=Math.atan2(slot.dx,slot.dz);
            orient.updateMatrix();
            mesh.setMatrixAt(n,orient.matrix);
          }
          mesh.computeBoundingSphere();
          mesh.userData.range=480;
          scene.add(mesh);
        }
      }
    }
    return {bus,car,parked};
  }

  function create(scene,geo,layout,routes,parking,city) {
    const models=vehicleModels(scene,geo);
    const occupants=MadisonCoach.occupants();
    if(parking) models.parked(parking.parked);
    const rng=geo.random(421433);
    let model=0,lastTime,passenger=null;
    for(const route of routes) {
      const bus=route.kind==='bus';
      const paterson=route.stations.find(stop=>stop.name==='Paterson');
      const stateStreet=route.stations.find(stop=>stop.name==='State Street');
      const locals=Math.max(2,Math.min(10,Math.floor(route.line.length/135)));
      const offsets=route.trip?[route.trip.start/route.line.length]:
        route.kind==='local'?Array.from({length:locals},(_,i)=>(i+.25+rng()*.44)/locals):
        bus?(route.direction>0?[.08,.28,.46,.70,.86,.94]:[.08,.24,.37,.57,.77,.91]):
        route.kind==='outer'?[.07,.20,.31,.43,.55,.65,.77,.87,.94]:[.11,.262,.38,.49,.58,.73,.80,.96];
      for(let slot=0;slot<offsets.length;slot++) {
        const actor=bus?models.bus(route.direction):models.car(model++);
        const startingStop=bus && (slot===3 && route.direction>0?paterson:slot===(route.direction>0?1:4)?stateStreet:null);
        const docked=Boolean(startingStop);
        const target=startingStop?startingStop.s:route.line.length*offsets[slot];
        const stop=route.stations.findIndex(marker=>marker.s>=target-.015);
        const cruise=route.kind==='local'?7.6+rng()*2.5:bus?11.7+rng()*2.5:12.2+rng()*3.7;
        const dwellTime=docked?10.4:6.3+rng()*2.7;
        const vehicle={...actor,bus,s:target,stop:stop<0?route.stations.length:stop,cruise,baseDwell:dwellTime,
          speed:docked?0:cruise*(.59+rng()*.29),dwell:docked?dwellTime:0,dwellTime,braking:Boolean(docked)};
        if(docked && city) vehicle.dwell=vehicle.dwellTime=dwellTime+city.serve(vehicle,route,stop);
        route.vehicles.push(vehicle);
      }
    }
    const trips=routes.filter(route=>route.trip);
    const paterson=trips.find(route=>route.trip.detour);
    const arrivals=paterson && (() => {
      const {direct,goal}=paterson.trip;
      const lane=direct.lanes.at(-1),entry=direct.turns[0];
      const clearAt=lane.line.project(...direct.line.sample(entry.end).slice(0,2)).s;
      const checkIn=lane.line.project(goal.x,goal.z).s+9;
      const junction=layout.stops.find(stop=>stop[0]==='Paterson')?.[5]?.signal;
      const signal=lane.signals.find(control=>control.signal===junction);
      if(!signal) return null;
      const cars=Array.from({length:9},()=>({...models.car(model++),arrival:null}));
      for(const car of cars) car.body.visible=false;
      return {lane,cars,checkIn,clearAt,signal,source:signal.s-64,waiting:0,nextSpawn:0,
        queue:[],delay:0,estimates:null,sampleAt:0,preferDetour:false,betterSince:null};
    })();
    const canvas=document.createElement('canvas');
    canvas.width=64; canvas.height=64;
    const ink=canvas.getContext('2d');
    const fade=ink.createRadialGradient(32,32,0,32,32,32);
    fade.addColorStop(0,'#191b20b5');
    fade.addColorStop(.68,'#191b2077');
    fade.addColorStop(1,'#191b2000');
    ink.fillStyle=fade;
    ink.fillRect(0,0,64,64);
    const map=new T.CanvasTexture(canvas);
    const shadows=new T.InstancedMesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),
      new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}),
      Math.max(1,routes.reduce((sum,route)=>sum+route.vehicles.length*(route.kind==='bus'?2:1),0)+(arrivals?.cars.length || 0)));
    shadows.frustumCulled=false;
    shadows.count=0;
    scene.add(shadows);
    const shadow=new T.Object3D(),blockers=[],buses=[];
    const work=paterson && (() => {
      const {direct}=paterson.trip,{start,end}=direct.turns[0];
      const [px,pz,dx,dz]=direct.line.sample(start+(end-start)*.48);
      const x=px-dz*4.25,z=pz+dx*4.25;
      const gate=new T.Group();
      const orange=new T.MeshLambertMaterial({color:0xe58b31}),white=new T.MeshLambertMaterial({color:0xece2b7});
      const face=signTexture('RIGHT TURN CLOSED','#e58b31','#1d2425');
      const {box}=geo;
      box(gate,2.26,.14,.15,0,.66,0,white);
      for(const side of [-1,1]) {
        box(gate,.10,.8,.12,side*.88,.4,0,orange);
        box(gate,.45,.07,.44,side*.88,.05,0,white);
      }
      const sign=new T.Mesh(new T.PlaneGeometry(2.3,.48),face);
      sign.position.set(0,1,.10);
      gate.add(sign);
      gate.position.set(x,geo.ground(x,z)+.22,z);
      gate.rotation.y=Math.atan2(-dx,-dz);
      gate.visible=false;
      scene.add(gate);
      const pole=new T.MeshLambertMaterial({color:0x657477});
      const red=new T.MeshBasicMaterial({color:0xb53732});
      const stopFace=signTexture('STOP','#b53732','#fffbe2');
      for(const stop of paterson.trip.detour.signals.filter(control=>!control.signal)) {
        const [sx,sz,ux,uz]=paterson.trip.detour.line.sample(stop.s);
        const signpost=new T.Group();
        const rx=sx-uz*3.7,rz=sz+ux*3.7;
        const head=new T.Mesh(new T.CircleGeometry(.38,8,Math.PI/8),red);
        const label=new T.Mesh(new T.PlaneGeometry(.51,.14),stopFace);
        box(signpost,.065,2.05,.065,0,1.03,0,pole);
        head.position.set(0,2.23,.04);
        label.position.set(0,2.23,.05);
        signpost.add(head,label);
        signpost.position.set(rx,geo.ground(rx,rz)+.12,rz);
        signpost.rotation.y=Math.atan2(-ux,-uz);
        scene.add(signpost);
      }
      return {x,z,gate,requested:false,closed:false};
    })();
    const marker=new T.Mesh(new T.SphereGeometry(.23,10,6),new T.MeshBasicMaterial({color:0xd8bdff}));
    marker.visible=false;
    scene.add(marker);
    let trackedTrip=null,crossLanes=new WeakMap(),simulatedTime=0;

    function advanceArrivals() {
      if(!arrivals) return;
      const {lane,cars,source,checkIn}=arrivals;
      for(const car of cars) if(car.finished && car.arrival) {
        lane.vehicles.splice(lane.vehicles.indexOf(car),1);
        car.arrival=null;
        car.body.visible=false;
      }
      if(!arrivals.waiting || simulatedTime<arrivals.nextSpawn) return;
      const car=cars.find(actor=>!actor.arrival);
      if(!car || lane.vehicles.some(actor=>Math.abs(actor.s-source)<car.length+7)) return;
      Object.assign(car,{arrival:arrivals,finished:false,checkedIn:false,checkInUntil:null,
        stop:0,dwell:0,braking:false,cruise:9.8,s:source,speed:7});
      lane.vehicles.push(car);
      arrivals.waiting--;
      arrivals.nextSpawn=simulatedTime+1.1;
    }

    function sampleCongestion() {
      if(!arrivals || simulatedTime<arrivals.sampleAt) return;
      const {lane,checkIn,clearAt,signal}=arrivals;
      const queued=lane.vehicles.filter(car=>car.s>=clearAt-8 && car.s<=checkIn+.1 && car.speed<2.2);
      const checkingIn=queued.filter(car=>car.arrival && !car.checkedIn);
      // The field serves one car at a time. Cars already approaching its queue also need a turn.
      const remainingService=cars=>cars.reduce((seconds,car)=>seconds+
        (car.checkInUntil==null?checkInSeconds:Math.max(0,car.checkInUntil-simulatedTime)),0);
      const queuedService=remainingService(checkingIn);
      const approaching=lane.vehicles.filter(car=>car.arrival && !car.checkedIn && car.s>=signal.s-12 && car.s<=checkIn+.1);
      arrivals.queue=queued.map(car=>lane.line.sample(car.s-car.length/2).slice(0,2));
      arrivals.delay=Math.ceil(queuedService);
      arrivals.sampleAt=simulatedTime+1;
      const {plan,trip,vehicles:[car]}=paterson;
      const here=plan.line.sample(car.s);
      const {direct,detour}=trip;
      const onApproach=direct.line.project(here[0],here[1]);
      const restarting=car.departAt!=null;
      const onDirect=restarting?car.length:onApproach.s;
      const onDetour=restarting?car.length:detour.line.project(here[0],here[1]).s;
      const estimate=(route,s)=>{
        const cruise=Math.min(12,car.cruise);
        const turns=route.turns.filter(turn=>turn.start>s);
        const controls=route.signals.filter(control=>control.s>s);
        return (route.line.length-s)/cruise+turns.length*3+
          controls.reduce((seconds,control)=>seconds+(control.signal?5:2.5),0);
      };
      const base=estimate(direct,onDirect);
      const delay=Math.max(0,(checkingIn.length?remainingService(approaching):0)-base);
      const out=estimate(detour,onDetour);
      const directEta=Math.ceil(base+delay),detourEta=Math.ceil(out);
      const canChoose=restarting || onApproach.s<direct.turns[0].start-turnCommitMargin &&
        onApproach.distance<.6 && onApproach.dx*here[2]+onApproach.dz*here[3]>.98;
      arrivals.estimates=canChoose?{direct:directEta,detour:detourEta}:null;
      const gain=directEta-detourEta;
      if(!canChoose || (arrivals.preferDetour?gain>=-12:gain<=8 || approaching.length<3)) {
        arrivals.betterSince=null;
        return;
      }
      // Let a sustained advantage change the plan without bouncing between routes.
      arrivals.betterSince ??= simulatedTime;
      if(simulatedTime-arrivals.betterSince>=4) {
        arrivals.preferDetour=!arrivals.preferDetour;
        arrivals.betterSince=null;
      }
    }

    function refreshPatersonRoute(time) {
      if(!work) return;
      const {trip,plan,vehicles:[car]}=paterson;
      const {direct,detour}=trip,turn=direct.turns[0];
      const committed=plan===direct && car.s>=turn.start-turnCommitMargin && car.s<turn.end+4;
      if(!work.requested || !committed) work.closed=work.requested;
      work.gate.visible=work.closed;
      const replacement=work.closed || arrivals?.preferDetour?detour:direct;
      if(plan===replacement) return;
      const restarting=car.departAt!=null && time>=car.departAt;
      const here=plan.line.sample(car.s),onApproach=direct.line.project(here[0],here[1]);
      if(!restarting && (onApproach.s>=turn.start-turnCommitMargin || onApproach.distance>.6 ||
        onApproach.dx*here[2]+onApproach.dz*here[3]<.98)) return;
      const gain=arrivals?.estimates?arrivals.estimates.direct-arrivals.estimates.detour:0;
      const savings=gain>0?' · about '+(Math.round(gain/5)*5)+'s faster':'';
      const reason=work.closed?'Rerouted for roadwork at Paterson':
        replacement===detour?'Rerouted around the North Paterson queue'+savings:
        car.detourCause==='roadwork'?'Paterson right turn reopened':'North Paterson queue eased';
      if(!restarting) car.routeChange={reason,previous:plan.line.remaining(car.s-car.length/2),expires:simulatedTime+22};
      car.detourReason=replacement===detour?reason:null;
      car.detourCause=replacement===detour?(work.closed?'roadwork':'queue'):null;
      Object.assign(paterson,{plan:replacement,line:replacement.line,signals:replacement.signals});
      car.s=restarting?replacement.line.length:replacement.line.project(here[0],here[1]).s;
      car.stopAt=car.stopSince=null;
      crossLanes=new WeakMap();
    }

    function pose(line,s) {
      const [x,z,dx,dz]=line.sample(s);
      const [ax,az]=line.sample(s-2.4),[bx,bz]=line.sample(s+2.4);
      const slope=Math.atan2(geo.ground(bx,bz)-geo.ground(ax,az),Math.hypot(bx-ax,bz-az));
      const ux=bx-ax,uz=bz-az,d=Math.hypot(ux,uz);
      return {x,y:geo.ground(x,z),z,dx:d>0?ux/d:dx,dz:d>0?uz/d:dz,slope};
    }

    function place(group,line,s,width,length,shadowCount) {
      const {x,y,z,dx,dz,slope}=pose(line,s);
      const yaw=Math.atan2(dx,dz);
      group.position.set(x,y+.246,z);
      group.rotation.set(-slope,yaw,0,'YXZ');
      blockers.push([x,z,dx,dz,width/2,length/2]);
      shadow.position.set(x,y+.293,z);
      shadow.rotation.set(-slope,yaw,0,'YXZ');
      shadow.scale.set(width*1.56,1,length*1.20);
      shadow.updateMatrix();
      shadows.setMatrixAt(shadowCount,shadow.matrix);
    }

    function advance(time,player) {
      const elapsed=lastTime===undefined?0:Math.min(.25,Math.max(0,time-lastTime));
      lastTime=time;
      simulatedTime+=elapsed;
      const steps=Math.ceil(elapsed*30);
      advanceArrivals();
      sampleCongestion();
      refreshPatersonRoute(time);
      buses.length=0;
      const onPlatform=player && platformAt(player[0],player[1]);
      const backedUp=arrivals?.lane.vehicles.some(car=>car.speed<2.2 &&
        car.s>=arrivals.clearAt-3 && car.s-car.length<arrivals.clearAt+6);
      for(const route of routes) {
        const {line,vehicles}=route;
        const obstacles=[];
        if(player && !(onPlatform && route.kind==='bus')) obstacles.push(line.project(player[0],player[1]));
        const neighbors=route.plan?route.plan.lanes:trips.filter(pilot=>pilot.plan.lanes.includes(route));
        for(const neighbor of neighbors) for(const actor of neighbor.vehicles) {
          if(actor.departAt) continue;
          const [x,z]=neighbor.line.sample(actor.s-actor.length/2);
          obstacles.push(line.project(x,z));
        }
        const holdAt=backedUp && (route===arrivals.lane?arrivals.signal.s:
          route.plan===paterson.trip.direct?route.signals.find(control=>control.signal===arrivals.signal.signal)?.s:null);
        for(let step=0;step<steps;step++) {
          const remainder=elapsed*(1-(step+1)/steps);
          updateRoute(route,elapsed/steps,time-remainder,obstacles,city,simulatedTime-remainder,holdAt || null);
        }
        if(route.kind!=='bus') continue;
        for(const actor of vehicles) {
          const [x,z,dx,dz]=line.sample(actor.s-8);
          buses.push([x,z,dx,dz,actor.dwell>0]);
        }
      }
    }

    function doorsOpen(actor) {
      return geo.clamp(Math.min(actor.dwell/1.05,(actor.dwellTime-actor.dwell)/.96),0,1);
    }

    function render(camera) {
      blockers.length=0;
      marker.visible=false;
      let shadowCount=0;
      for(const {line,vehicles,stations,kind,trip} of routes) {
        for(const actor of vehicles) {
          const [x,z]=line.sample(actor.s-(actor.bus?8:0));
          const within=!actor.departAt && Math.hypot(x-camera.position.x,z-camera.position.z)<(actor.bus?680:kind==='local'?295:490);
          actor.body.visible=within;
          if(actor.bus) actor.trailer.visible=actor.bellows.visible=within;
          if(!within) continue;
          actor.brakeLights.visible=actor.braking;
          if(actor.bus) {
            place(actor.body,line,actor.s-5.02,2.63,10.15,shadowCount++);
            place(actor.trailer,line,actor.s-14.40,2.63,6.88,shadowCount++);
            const [jx,jz,jdx,jdz]=line.sample(actor.s-10.71);
            actor.bellows.position.set(jx,geo.ground(jx,jz)+.248,jz);
            actor.bellows.rotation.y=Math.atan2(jdx,jdz);
            const open=doorsOpen(actor);
            const median=!stations[actor.stop]?.curb;
            for(const {leaf,platform,position,slide} of actor.doors) {
              leaf.position.z=position+(platform===median?slide*.58*open:0);
            }
          } else {
            place(actor.body,line,actor.s-actor.length*.5,1.88,actor.length,shadowCount++);
            if(trip?.id===trackedTrip) {
              marker.position.copy(actor.body.position);
              marker.position.y+=2.25;
              marker.visible=true;
            }
          }
        }
      }
      shadows.count=shadowCount;
      shadows.instanceMatrix.needsUpdate=true;
    }

    function tripSnapshots(id) {
      return trips.map(({line,trip,plan,vehicles:[car]})=>{
        const arrived=car.s>=line.length-.01;
        const [x,z,dx,dz]=line.sample(arrived?line.length:car.s-car.length/2);
        const nextTurn=plan.turns.findIndex(turn=>car.s<turn.end);
        const completed=nextTurn<0?plan.turns.at(-1):plan.turns[nextTurn-1];
        return {id:trip.id,name:trip.name,destination:trip.destination,
          status:arrived?'Arrived':car.status || 'Driving',arrived,x,z,yaw:Math.atan2(dx,-dz),
          next:!arrived && nextTurn>=0?'Right onto '+plan.turns[nextTurn].street:null,
          street:completed?.street || avenue,goal:trip.goal,detour:plan===trip.detour,
          reason:car.routeChange?.reason || car.detourReason || (plan===trip.detour?'Detour for roadwork at Paterson':null),
          previous:trip.id===id && car.routeChange?.expires>simulatedTime?car.routeChange.previous:null,
          route:trip.id===id && !arrived?line.remaining(car.s-car.length/2):null};
      });
    }

    function roadwork() {
      return work?{x:work.x,z:work.z,requested:work.requested,closed:work.closed}:null;
    }

    function setRoadwork(closed) {
      if(!work) return;
      work.requested=closed;
      refreshPatersonRoute(lastTime ?? 0);
    }

    function congestion() {
      if(!arrivals) return null;
      const {queue,delay,estimates,waiting,cars}=arrivals;
      return {queue,delay,estimates,waiting,checkingIn:cars.some(car=>car.arrival && !car.checkedIn)};
    }

    function toggleArrivals() {
      if(!arrivals) return;
      if(arrivals.waiting) arrivals.waiting=0;
      else if(!arrivals.cars.some(car=>car.arrival && !car.checkedIn)) {
        arrivals.waiting=arrivals.cars.length;
        arrivals.nextSpawn=simulatedTime;
      }
    }

    function blocked(x,z,radius) {
      for(const [px,pz,dx,dz,w,l] of blockers) {
        const vx=x-px,vz=z-pz;
        if(Math.abs(vx)>l+radius+1 || Math.abs(vz)>l+radius+1) continue;
        const side=Math.max(0,Math.abs(vx*dz-vz*dx)-w),along=Math.max(0,Math.abs(vx*dx+vz*dz)-l);
        if(side*side+along*along<radius*radius) return true;
      }
      return false;
    }

    function platformAt(x,z) {
      for(const [name,sx,sz,dx,dz,info] of layout.stops) {
        const px=x-sx,pz=z-sz,along=Math.abs(px*dx+pz*dz),across=Math.abs(-px*dz+pz*dx);
        const curb=info?.curb,limit=curb?11.2:14.3;
        if(across<=(curb?1.5:2.16) && along<=limit) return {name,id:info?.id || name.toLowerCase(),
          height:.44*geo.clamp((limit-along)/(curb?1.6:3.7),0,1)};
      }
      return null;
    }

    function platformPosition(station,direction,offset=5.75,towardBus=true) {
      const {x,z,dx,dz,name,id,curb}=station;
      const along=curb?1:direction,side=curb?-1:direction;
      const rx=-dz*side,rz=dx*side,across=curb?.25:1.54;
      return {name,id,x:x+along*dx*offset+rx*across,z:z+along*dz*offset+rz*across,
        yaw:Math.atan2(rx,-rz)+(towardBus?(curb?.62:0):Math.PI)};
    }

    function platformStart(id) {
      const stop=layout.stops.find(([name,,,,,info])=>(info?.id || name.toLowerCase())===id);
      if(!stop) return null;
      const [name,x,z,dx,dz,info]=stop;
      return platformPosition({name,id,x,z,dx,dz,curb:info?.curb},1,info?.curb?2.40:5.75);
    }

    function boardingAt(x,z) {
      const platform=platformAt(x,z);
      if(!platform) return null;
      let nearest=null,best=4.35;
      for(const route of routes) {
        if(route.kind!=='bus') continue;
        for(const actor of route.vehicles) {
          const station=route.stations[actor.stop];
          if(doorsOpen(actor)<.74 || station?.id!==platform.id || !route.stations[actor.stop+1]) continue;
          const head=pose(route.line,actor.s-5.02);
          const across=station.curb?-1.26:1.26;
          for(const door of [-2.65,3.67]) {
            const sx=head.x+head.dx*door+head.dz*across,sz=head.z+head.dz*door-head.dx*across;
            const distance=Math.hypot(sx-x,sz-z);
            if(distance>=best) continue;
            nearest={actor,route,station:platform.name};
            best=distance;
          }
        }
      }
      return nearest;
    }

    function board(x,z) {
      if(passenger) return null;
      const offer=boardingAt(x,z);
      if(!offer) return null;
      passenger=offer;
      offer.actor.passengerView(true);
      return offer.station;
    }

    function services(id) {
      return routes.filter(route=>route.kind==='bus').flatMap(route=>{
        const index=route.stations.findIndex(station=>station.id===id);
        if(index<0 || index===route.stations.length-1) return [];
        return [{direction:route.direction,end:route.stations.at(-1).name,stops:route.stations.slice(index+1)}];
      });
    }

    function dock(actor,route,index) {
      const stop=route.stations[index];
      const alreadyHere=actor.stop===index && actor.dwell>0;
      actor.stop=index;
      actor.s=stop.s;
      if(alreadyHere) {
        actor.dwellTime=Math.max(actor.dwellTime,actor.dwell+1.2);
        actor.dwell=Math.max(1.7,actor.dwell);
      } else {
        const extra=city?.serve(actor,route,index) || 0;
        actor.dwellTime=12+extra;
        actor.dwell=10+extra;
      }
      actor.speed=0;
      actor.braking=true;
    }

    function summon(id,direction) {
      if(passenger) return null;
      const route=routes.find(r=>r.kind==='bus' && r.direction===direction);
      const index=route?.stations.findIndex(station=>station.id===id) ?? -1;
      if(index<0 || index>=route.stations.length-1) return null;
      const station=route.stations[index];
      const sorted=route.vehicles.slice().sort((a,b)=>Math.abs(a.s-station.s)-Math.abs(b.s-station.s));
      const outside=sorted.filter(a=>Math.abs(a.s-station.s)>=28);
      const empty=outside.filter(a=>!a.riders?.length).at(-1);
      const actor=sorted[0] && Math.abs(sorted[0].s-station.s)<28?sorted[0]:empty || sorted.at(-1);
      if(!actor) return null;
      dock(actor,route,index);
      passenger={actor,route,station:station.name};
      actor.passengerView(true);
      return station.name;
    }

    function destinations() {
      if(!passenger) return [];
      const {actor,route}=passenger;
      return route.stations.slice(actor.stop+Number(actor.dwell>0));
    }

    function express(id) {
      if(!passenger || !destinations().some(stop=>stop.id===id)) return null;
      const {actor,route}=passenger;
      // A coach already at the arrival platform can remain there. The passenger
      // still disembarks on its correct side without overlapping another coach.
      const index=route.stations.findIndex(stop=>stop.id===id);
      const stop=route.stations[index];
      const occupied=route.vehicles.some(other=>other!==actor && Math.abs(other.s-stop.s)<20);
      if(!occupied) dock(actor,route,index);
      const point=platformPosition(stop,route.direction,5.75,false);
      release();
      return point;
    }

    function release() {
      if(!passenger) return;
      passenger.actor.passengerView(false);
      occupants.release();
      passenger=null;
    }

    function ride(viewIndex=0) {
      if(!passenger) return null;
      const {actor,route}=passenger;
      const current=route.stations[actor.stop] || route.stations.at(-1);
      const stopped=actor.dwell>0;
      const next=stopped?route.stations[actor.stop+1]:current;
      const open=doorsOpen(actor)>=.74;
      const final=stopped&&!next;
      const cabin=pose(route.line,actor.s-5.02);
      const view=MadisonCoach.views[viewIndex];
      const {along:seatAlong,across:seatAcross}=view;
      occupants.update(actor);
      actor.display(stopped?current.name.toUpperCase():('NEXT  '+(next?.name || current.name).toUpperCase()));
      return {view,x:cabin.x+cabin.dx*seatAlong+cabin.dz*seatAcross,
        y:cabin.y+(view.standing?2.19:1.94)+Math.sin(cabin.slope)*seatAlong,
        z:cabin.z+cabin.dz*seatAlong-cabin.dx*seatAcross,yaw:Math.atan2(cabin.dx,-cabin.dz),
        direction:route.direction>0?'Eastbound':'Westbound',station:stopped?current.name:null,next:next?.name,
        final,open,speed:actor.speed,riders:actor.riders?.length || 0};
    }

    function exit() {
      if(!passenger || doorsOpen(passenger.actor)<.74) return null;
      const {actor,route}=passenger;
      const stop=route.stations[actor.stop];
      if(!stop) return null;
      const point=platformPosition(stop,route.direction,5.75,false);
      release();
      return point;
    }

    function stationStatus(x,z) {
      const platform=platformAt(x,z);
      if(!platform) return null;
      const offer=boardingAt(x,z);
      const info=layout.stops.find(stop=>stop[5]?.id===platform.id)?.[5];
      const direction=offer?.route.direction || info?.direction;
      return {name:platform.name,boarding:Boolean(offer),direction:direction?direction>0?'Eastbound':'Westbound':null,
        waiting:city?.status(platform.id) || 0};
    }

    function crossingClear(a,b,playerCar) {
      const occupied=(x,z,range)=>geo.segmentDistance(x,z,a.x,a.z,b.x,b.z)<range*range;
      if(playerCar && occupied(playerCar[0],playerCar[1],3.65)) return false;
      if(!crossLanes.has(a)) {
        const x=(a.x+b.x)*.5,z=(a.z+b.z)*.5,radius=Math.hypot(b.x-a.x,b.z-a.z)*.53+3;
        crossLanes.set(a,routes.flatMap(route=>{
          const hit=route.line.project(x,z);
          return hit.distance<radius?[{route,at:hit.s,radius}]:[];
        }));
      }
      for(const {route,at,radius} of crossLanes.get(a)) for(const actor of route.vehicles) {
        if(actor.departAt) continue;
        const front=actor.s+(actor.bus?0:actor.length*.5),back=front-actor.length;
        if(back>at+radius || front<at-radius) continue;
        const probes=actor.bus?8:3;
        for(let i=0;i<=probes;i++) {
          const [x,z]=route.line.sample(back+actor.length*i/probes);
          if(occupied(x,z,actor.bus?1.88:1.55)) return false;
        }
      }
      return true;
    }

    return {advance,render,blocked,buses,crossingClear,tripSnapshots,roadwork,setRoadwork,
      congestion,toggleArrivals,trackTrip(id){trackedTrip=id;},transit:{platformAt,platformStart,stationStatus,board,ride,exit,release,
      services,summon,destinations,express}};
  }

  window.MadisonTraffic={cycle,green,yellow,signalPhase,network,create};
})();
