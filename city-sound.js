(() => {
  'use strict';

  const melody=[52,59,64,55,57,64,67,59,55,62,67,62,50,57,62,57];
  const rate=.285;
  const hz=n=>440*2**((n-69)/12);

  // All sound is synthesized locally. Loop independent stereo noise channels
  // for the continuous layers, with short transients for steps and raindrops.
  function environment(audio,output) {
    const rate=audio.sampleRate;
    const noise=audio.createBuffer(2,rate*5,rate);
    const rain=audio.createBuffer(2,rate*7,rate);
    for(let side=0;side<2;side++) {
      const samples=noise.getChannelData(side);
      for(let i=0;i<samples.length;i++) samples[i]=Math.random()*2-1;
      const drops=rain.getChannelData(side);
      for(let n=0;n<2700;n++) {
        const start=Math.floor(Math.random()*drops.length);
        const amplitude=.04+.25*Math.random()**4;
        const frequency=550+Math.random()*4350;
        for(let i=0;i<rate*.034;i++) {
          const t=i/rate;
          drops[(start+i)%drops.length]+=amplitude*Math.exp(-182*t)*
            (Math.sin(2*Math.PI*frequency*t*(1.+t*8))+.72*samples[i+n]);
        }
      }
    }

    function layer(buffer,type,frequency) {
      const src=audio.createBufferSource(),eq=audio.createBiquadFilter(),amp=audio.createGain();
      src.buffer=buffer;
      src.loop=true;
      eq.type=type;
      eq.frequency.value=frequency;
      eq.Q.value=.54;
      amp.gain.value=0;
      src.connect(eq).connect(amp).connect(output);
      src.start(0,Math.random()*4);
      return (level,hz=frequency)=>{
        amp.gain.setTargetAtTime(level,audio.currentTime,.14);
        eq.frequency.setTargetAtTime(hz,audio.currentTime,.17);
      };
    }
    const air=layer(noise,'lowpass',215);
    const wash=layer(noise,'bandpass',2300);
    const patter=layer(rain,'lowpass',6800);
    const tires=layer(noise,'bandpass',860);
    const engine=audio.createOscillator(),motor=audio.createGain();
    engine.setPeriodicWave(audio.createPeriodicWave(new Float32Array(7),new Float32Array([0,.75,.38,.13,.21,.08,.042])));
    motor.gain.value=0;
    engine.connect(motor).connect(output);
    engine.start();
    let previousStep=-1;
    function step(wet) {
      const source=audio.createBufferSource(),filter=audio.createBiquadFilter(),level=audio.createGain();
      const now=audio.currentTime;
      source.buffer=noise;
      filter.type='lowpass';
      filter.frequency.setValueAtTime(860+wet*2800,now);
      filter.frequency.exponentialRampToValueAtTime(140,now+.095);
      level.gain.setValueAtTime(.0001,now);
      level.gain.linearRampToValueAtTime(.19,now+.009);
      level.gain.exponentialRampToValueAtTime(.0001,now+.14);
      source.connect(filter).connect(level).connect(output);
      source.start(now,Math.random()*4,.15);
      source.onended=()=>{source.disconnect();filter.disconnect();level.disconnect();};
    }
    return (player,conditions)=>{
      const {rain,wetness,shelter}=conditions;
      const {mode,speed,stride}=player;
      const pace=Math.abs(speed);
      const drive=mode==='drive',cabin=mode==='ride';
      const enclosure=drive?.45:shelter;
      const breeze=.83+.17*Math.sin(audio.currentTime*.94);
      air((.067+.13*rain+.0016*pace)*breeze,player.flying?410:185);
      wash(.092*rain*breeze,2700-2250*enclosure);
      patter(rain*(.43+enclosure*.20),7300-5640*enclosure);
      tires((drive || cabin)?Math.min(1,pace/18)*(.04+.086*wetness):0,640+wetness*1020);
      motor.gain.setTargetAtTime(drive?.046:cabin?.021:0,audio.currentTime,.12);
      engine.frequency.setTargetAtTime(drive?43+pace*3.6:69+pace*1.9,audio.currentTime,.09);
      if(mode==='walk' && stride!==previousStep && previousStep>=0) step(wetness);
      previousStep=mode==='walk'?stride:-1;
    };
  }

  function create() {
    let context,volume,ambient,active=false,beat=-1,beep=-1,lastCoach=0;
    const fade=playing=>{
      if(volume) volume.gain.setTargetAtTime(active && playing?.52:0,context.currentTime,.06);
    };
    async function toggle() {
      try {
        if(active) {
          active=false;
          fade(false);
          return false;
        }
        if(!context) {
          const Audio=window.AudioContext || window.webkitAudioContext;
          if(!Audio) return false;
          context=new Audio();
          volume=context.createGain();
          volume.gain.value=0;
          volume.connect(context.destination);
          ambient=environment(context,volume);
        }
        await context.resume();
        active=context.state==='running';
        fade(true);
      } catch { active=false; }
      return active;
    }

    function note(frequency,duration,gain,pan,type='sine') {
      const now=context.currentTime,oscillator=context.createOscillator(),pulse=context.createGain();
      oscillator.type=type;
      oscillator.frequency.value=frequency;
      pulse.gain.setValueAtTime(.0001,now);
      pulse.gain.exponentialRampToValueAtTime(Math.max(.0002,gain),now+.017);
      pulse.gain.exponentialRampToValueAtTime(.0001,now+duration);
      if(context.createStereoPanner) {
        const position=context.createStereoPanner();
        position.pan.value=pan;
        pulse.connect(position);
        position.connect(volume);
        oscillator.onended=()=>{pulse.disconnect();position.disconnect();};
      } else {
        pulse.connect(volume);
        oscillator.onended=()=>pulse.disconnect();
      }
      oscillator.connect(pulse);
      oscillator.start(now);
      oscillator.stop(now+duration+.025);
    }

    function update(snapshot,player,buses,age,conditions) {
      if(!active || context.state!=='running') return;
      ambient(player,conditions);
      if(!snapshot || player.flying) return;
      const {x,z,yaw}=player;
      const distance=row=>Math.hypot(row.x-x,row.z-z);
      const panning=row=>Math.max(-.87,Math.min(.87,((row.x-x)*Math.cos(yaw)+(row.z-z)*Math.sin(yaw))/Math.max(7,distance(row))));
      const nearby=snapshot.activities.filter(row=>row.active && (row.id==='library'||row.id==='state'))
        .reduce((best,row)=>!best || distance(row)<distance(best)?row:best,null);
      const step=Math.floor(age/rate);
      if(step!==beat) {
        beat=step;
        if(nearby && distance(nearby)<100) {
          const power=1-distance(nearby)/100,pan=panning(nearby),offset=nearby.id==='library'?3:0;
          const pitch=melody[(step+offset)%melody.length],gain=.16*power*power;
          note(hz(pitch),.42,gain,pan,'triangle');
          if(step%4===0) note(hz(pitch-12),.53,gain*.49,pan);
        }
      }
      const tick=Math.floor(age*.8);
      if(tick!==beep) {
        beep=tick;
        const sign=snapshot.crosswalks.find(row=>row.active && distance(row)<34);
        if(sign) note(650,.15,.075*(1-distance(sign)/34),panning(sign));
      }
      if(age-lastCoach>4) {
        const doors=buses.find(([bx,bz,,,open])=>open && Math.hypot(bx-x,bz-z)<26);
        if(doors) {
          const bus={x:doors[0],z:doors[1]};
          note(315,.36,.071*(1-distance(bus)/26),panning(bus),'triangle');
          lastCoach=age;
        }
      }
    }

    return {update,toggle,fade};
  }

  window.MadisonCitySound={create};
})();
