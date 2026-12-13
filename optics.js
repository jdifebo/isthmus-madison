(() => {
  'use strict';

  const T=THREE;
  const vertexShader=`
    varying vec2 coord;
    void main() {
      coord=uv;
      gl_Position=vec4(position.xy,0.,1.);
    }
  `;
  const common=`
    varying vec2 coord;
    uniform sampler2D frame, depths;
    uniform vec2 pixel, sunUV;
    uniform float sunset, dusk, sunVisible, overcast;
    float luma(vec3 c) { return dot(c,vec3(.24,.66,.10)); }
    float noise() {
      return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    }
  `;

  // Gather bright areas and estimate sky visibility along the line to the
  // sun. Doing this at quarter scale keeps the depth reads off the main pass.
  const glare=common+`
    void main() {
      vec3 glow=vec3(0.);
      for(int i=0;i<4;i++) {
        vec2 offset=vec2(mod(float(i),2.),float(i/2))*2.-1.;
        vec3 c=texture2D(frame,coord+pixel*offset).rgb;
        glow+=min(c,vec3(6.))*smoothstep(.36,1.36,luma(c));
      }
      vec2 delta=sunUV-coord;
      float radius=length(delta*vec2(pixel.y/pixel.x,1.));
      float shaft=0.;
      if(sunVisible>.0 && radius<.92) {
        float jitter=noise();
        for(int i=0;i<24;i++) {
          float t=(float(i)+jitter)/24.;
          float depth=texture2D(depths,coord+delta*t).r;
          shaft+=step(.9999999,depth)*(1.-t);
        }
        shaft*=sunVisible*(1.-smoothstep(.0,.92,radius))/12.;
      }
      gl_FragColor=vec4(glow*.25,shaft);
    }
  `;
  const blur=`
    varying vec2 coord;
    uniform sampler2D source;
    uniform vec2 stepUV;
    void main() {
      vec4 light=texture2D(source,coord)*.20;
      for(int i=1;i<=4;i++) {
        vec2 d=stepUV*(float(i)*2.-.6);
        float w=i==1?.206:i==2?.124:i==3?.052:.018;
        light+=(texture2D(source,coord+d)+texture2D(source,coord-d))*w;
      }
      gl_FragColor=light;
    }
  `;
  const finish=common+`
    uniform sampler2D radiance, soft;
    uniform vec2 clipRange;
    uniform float focal, quality;
    uniform mat3 toWorld;
    uniform vec3 lightDir, haze;
    uniform float eyeHeight;

    float distanceAt(vec2 p) {
      float z=texture2D(depths,p).r;
      return clipRange.x/(1.-z*(1.-clipRange.x/clipRange.y));
    }

    // Opposing horizon samples cancel the contribution of a sloping plane.
    // Limit the support in metres to avoid dark halos around the skyline.
    float occlusion(float z,float grain) {
      float worldPixel=z/focal;
      float radius=clamp(1.45/worldPixel,5.,32.);
      float reach=clamp(worldPixel*radius*1.7,1.8,14.);
      vec2 dir=vec2(cos(grain*3.14),sin(grain*3.14));
      float sum=0.;
      for(int i=0;i<6;i++) {
        float t=(float(i)+.5)/6.;
        vec2 d=floor(dir*(1.35+t*t*radius)+.5);
        vec2 offset=d*pixel;
        vec2 dz=z-vec2(distanceAt(coord+offset),distanceAt(coord-offset));
        vec2 slope=dz*inversesqrt(dz*dz+vec2(dot(d,d)*worldPixel*worldPixel));
        float curvature=max(0.,slope.x+slope.y-.105);
        vec2 attenuation=1.-smoothstep(vec2(reach*.32),vec2(reach),abs(dz));
        sum+=curvature*min(attenuation.x,attenuation.y);
        dir=mat2(-.737,.676,-.676,-.737)*dir;
      }
      return 1.-min(.53,sum*.157)*(1.-smoothstep(210.,610.,z));
    }

    vec3 resolveEdges() {
      vec3 c=texture2D(frame,coord).rgb;
      vec3 n=texture2D(frame,coord+vec2(0.,pixel.y)).rgb;
      vec3 s=texture2D(frame,coord-vec2(0.,pixel.y)).rgb;
      vec3 e=texture2D(frame,coord+vec2(pixel.x,0.)).rgb;
      vec3 w=texture2D(frame,coord-vec2(pixel.x,0.)).rgb;
      vec2 edge=abs(vec2(luma(n-s),luma(e-w)));
      float contrast=max(edge.x,edge.y)/(.075+luma(c));
      vec3 along=edge.x>edge.y?e+w:n+s;
      return mix(c,(along*2.+n+s+e+w)*.125,.44*smoothstep(.19,.85,contrast));
    }

    // The pavement shader encodes reflectivity in the otherwise unused
    // opacity channel. Trace in view space, falling back to the material's
    // sky probe where the reflected view leaves the frame.
    vec3 streetReflection(vec3 base,float z,float wet,float jitter) {
      vec3 v=vec3((coord-.5)/(pixel*focal),-1.);
      vec3 up=vec3(0.,1.,0.)*toWorld;
      vec3 direction=reflect(v,up);
      float grazing=dot(direction,up);
      if(grazing<.015 || direction.z>-.05) return base;
      vec3 p=v*z;
      float start=.18+z*.035;
      float t=start*(1.+.07*jitter);
      for(int i=0;i<18;i++) {
        vec3 q=p+direction*t;
        vec2 uv=.5-q.xy/q.z*pixel*focal;
        vec2 border=min(uv,1.-uv);
        float edge=min(border.x,border.y);
        if(edge<=.0) break;
        float hit=-q.z-distanceAt(uv);
        if(hit>0.) {
          // Refine the intersection before reading narrow reflected features.
          float lo=t/1.37,hi=t;
          for(int j=0;j<3;j++) {
            float mid=(lo+hi)*.5;
            q=p+direction*mid;
            uv=.5-q.xy/q.z*pixel*focal;
            if(-q.z>distanceAt(uv)) hi=mid;
            else lo=mid;
          }
          q=p+direction*hi;
          uv=.5-q.xy/q.z*pixel*focal;
          float confidence=1.-smoothstep(.08,.3,(-q.z-distanceAt(uv))/hi);
          float weight=confidence*smoothstep(0.,.05,edge)*wet*(1.-smoothstep(.1,.85,grazing));
          vec2 width=pixel*vec2(1.5,3.5)*min(t*.38,1.);
          vec3 reflection=(texture2D(frame,uv+width).rgb+texture2D(frame,uv-width).rgb
            +texture2D(frame,uv).rgb*2.)*.25;
          return mix(base,min(reflection,vec3(1.7)),weight);
        }
        t*=1.37;
      }
      return base;
    }

    void main() {
      float z=distanceAt(coord);
      float grain=noise();
      vec3 color=resolveEdges();
      vec3 ray=toWorld*vec3((coord-.5)/(pixel*focal),-1.);
      float alignment=max(0.,dot(normalize(ray),lightDir));
      if(z<clipRange.y*.98) {
        float wet=1.-texture2D(frame,coord).a;
        if(wet>.01 && z<66.) color=streetReflection(color,z,wet,grain);
        if(quality>.5 && z<610.) color*=occlusion(z,grain);
        float height=eyeHeight+ray.y*z;
        float layer=exp(-max(0.,height-9.)*.012);
        float depth=1.-exp(-max(0.,z-18.)*(.00019+.00019*sunset+.00015*dusk));
        vec3 aerial=haze*(.38+.30*layer);
        aerial+=vec3(1.,.43,.13)*pow(alignment,6.)*sunset*.34*(1.-overcast);
        color=mix(color,aerial,depth*(.35+.65*layer)*(1.-smoothstep(720.,2050.,z)));
      }
      vec4 wide=texture2D(soft,coord);
      vec4 local=texture2D(radiance,coord);
      color+=(wide.rgb*.14+local.rgb*.055)*(.72+dusk*.91);
      float scatter=mix(local.a,wide.a,.43);
      color+=vec3(1.,.49,.17)*scatter*(.038+.22*sunset)*pow(alignment,4.);
      vec2 p=coord-.5;
      color*=1.04-.47*dot(p,p);
      gl_FragColor=vec4(color,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      vec3 c=gl_FragColor.rgb;
      float value=luma(c);
      c=mix(vec3(value),c,1.08);
      c=(c-.42)*1.085+.42;
      c+=vec3(-.012,.014,.025)*(1.-smoothstep(.06,.55,value));
      gl_FragColor.rgb=c+(grain-.5)*.012;
    }
  `;

  function create(renderer,scene,camera) {
    if(!renderer.capabilities.isWebGL2 || !renderer.extensions.has('EXT_color_buffer_float')) {
      return {render:()=>renderer.render(scene,camera),compile:()=>renderer.compileAsync(scene,camera)};
    }

    const hdr=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthTexture:new T.DepthTexture(1,1)});
    const small=()=>new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false});
    const bright=small(),temp=small(),soft=small();
    const screen=new T.OrthographicCamera(-1,1,1,-1,0,1);
    const uniforms={
      frame:{value:hdr.texture},depths:{value:hdr.depthTexture},pixel:{value:new T.Vector2()},
      radiance:{value:bright.texture},soft:{value:soft.texture},clipRange:{value:new T.Vector2()},
      sunUV:{value:new T.Vector2()},sunVisible:{value:0},lightDir:{value:null},haze:{value:scene.fog.color},
      toWorld:{value:new T.Matrix3()},eyeHeight:{value:0},focal:{value:0},
      sunset:{value:0},dusk:{value:0},quality:{value:1},overcast:{value:0}
    };
    const pass=(fragmentShader,params=uniforms)=>new T.Mesh(new T.PlaneGeometry(2,2),
      new T.ShaderMaterial({vertexShader,fragmentShader,uniforms:params,depthTest:false,depthWrite:false}));
    const gather=pass(glare),compose=pass(finish);
    const filter=source=>pass(blur,{source:{value:source.texture},stepUV:{value:new T.Vector2()}});
    const horizontal=filter(bright),vertical=filter(temp);
    const sun=new T.Vector3(),size=new T.Vector2();

    function draw(target,mesh) {
      renderer.setRenderTarget(target);
      renderer.render(mesh,screen);
    }
    return {
      async compile() {
        renderer.setRenderTarget(hdr);
        try { await renderer.compileAsync(scene,camera); }
        finally { renderer.setRenderTarget(null); }
      },
      render(mood,overcast,economy) {
        const {x:w,y:h}=renderer.getDrawingBufferSize(size);
        hdr.setSize(w,h);
        const sw=Math.ceil(w/4),sh=Math.ceil(h/4);
        for(const target of [bright,temp,soft]) target.setSize(sw,sh);
        horizontal.material.uniforms.stepUV.value.set(1/sw,0);
        vertical.material.uniforms.stepUV.value.set(0,1/sh);
        renderer.setRenderTarget(hdr);
        renderer.render(scene,camera);

        sun.copy(mood.sunDirection).transformDirection(camera.matrixWorldInverse);
        const ahead=sun.z<-.1;
        if(ahead) sun.applyMatrix4(camera.projectionMatrix);
        uniforms.sunUV.value.set(sun.x*.5+.5,sun.y*.5+.5);
        const margin=Math.max(Math.abs(sun.x),Math.abs(sun.y));
        uniforms.sunVisible.value=ahead?(1-T.MathUtils.smoothstep(margin,.94,1.24))*(1-overcast):0;
        uniforms.sunset.value=mood.index===1?1:0;
        uniforms.dusk.value=mood.index===2?1:0;
        uniforms.overcast.value=overcast;
        uniforms.pixel.value.set(1/w,1/h);
        uniforms.clipRange.value.set(camera.near,camera.far);
        uniforms.focal.value=camera.projectionMatrix.elements[5]*h*.5;
        uniforms.lightDir.value=mood.sunDirection;
        uniforms.toWorld.value.setFromMatrix4(camera.matrixWorld);
        uniforms.eyeHeight.value=camera.position.y;
        uniforms.quality.value=economy?0:1;
        draw(bright,gather);
        draw(temp,horizontal);
        draw(soft,vertical);
        draw(null,compose);
      }
    };
  }

  window.MadisonOptics={create};
})();
