import React, { useEffect, useRef, useState } from 'react';
import { Renderer, Program, Mesh, Triangle, Vec3 } from 'ogl';
import VoiceOrb from './VoiceOrb';
import EqualizerRing from './EqualizerRing';

/**
 * A WebGL "living plasma" orb (OGL + GLSL) used as a calling-agent avatar.
 *
 * - Animated by default (no microphone needed) — the plasma swirls and glows.
 * - Optional mic reactivity (`enableVoiceControl`) for places with real browser
 *   audio (e.g. the in-browser Demo). Off for avatars: phone-call audio lives on
 *   the phone, not the browser, so there's nothing to react to there.
 * - Pauses its render loop when off-screen or the tab is hidden, so many cards
 *   stay cheap. Falls back to the CSS <VoiceOrb> if WebGL is unavailable.
 */
interface OrbGLProps {
  size?: number;
  hue?: number;
  className?: string;
  enableVoiceControl?: boolean;
  voiceSensitivity?: number;
  hoverIntensity?: number;
  /** Spin the orb while hovered (like the original Orb). */
  rotateOnHover?: boolean;
  /** Show the decorative equalizer ring around the orb. */
  ring?: boolean;
}

const vert = /* glsl */ `
  precision highp float;
  attribute vec2 position;
  attribute vec2 uv;
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position, 0.0, 1.0); }
`;

const frag = /* glsl */ `
  precision highp float;
  uniform float iTime;
  uniform vec3 iResolution;
  uniform float hue;
  uniform float hover;
  uniform float rot;
  uniform float hoverIntensity;
  varying vec2 vUv;

  vec3 rgb2yiq(vec3 c){ float y=dot(c,vec3(0.299,0.587,0.114)); float i=dot(c,vec3(0.596,-0.274,-0.322)); float q=dot(c,vec3(0.211,-0.523,0.312)); return vec3(y,i,q); }
  vec3 yiq2rgb(vec3 c){ float r=c.x+0.956*c.y+0.621*c.z; float g=c.x-0.272*c.y-0.647*c.z; float b=c.x-1.106*c.y+1.703*c.z; return vec3(r,g,b); }
  vec3 adjustHue(vec3 color,float hueDeg){ float h=hueDeg*3.14159265/180.0; vec3 yiq=rgb2yiq(color); float cosA=cos(h); float sinA=sin(h); float i=yiq.y*cosA-yiq.z*sinA; float q=yiq.y*sinA+yiq.z*cosA; yiq.y=i; yiq.z=q; return yiq2rgb(yiq); }
  vec3 hash33(vec3 p3){ p3=fract(p3*vec3(0.1031,0.11369,0.13787)); p3+=dot(p3,p3.yxz+19.19); return -1.0+2.0*fract(vec3(p3.x+p3.y,p3.x+p3.z,p3.y+p3.z)*p3.zyx); }
  float snoise3(vec3 p){
    const float K1=0.333333333; const float K2=0.166666667;
    vec3 i=floor(p+(p.x+p.y+p.z)*K1);
    vec3 d0=p-(i-(i.x+i.y+i.z)*K2);
    vec3 e=step(vec3(0.0),d0-d0.yzx);
    vec3 i1=e*(1.0-e.zxy); vec3 i2=1.0-e.zxy*(1.0-e);
    vec3 d1=d0-(i1-K2); vec3 d2=d0-(i2-K1); vec3 d3=d0-0.5;
    vec4 h=max(0.6-vec4(dot(d0,d0),dot(d1,d1),dot(d2,d2),dot(d3,d3)),0.0);
    vec4 n=h*h*h*h*vec4(dot(d0,hash33(i)),dot(d1,hash33(i+i1)),dot(d2,hash33(i+i2)),dot(d3,hash33(i+1.0)));
    return dot(vec4(31.316),n);
  }
  vec4 extractAlpha(vec3 c){ float a=max(max(c.r,c.g),c.b); return vec4(c.rgb/(a+1e-5),a); }

  const vec3 baseColor1=vec3(0.611765,0.262745,0.996078);
  const vec3 baseColor2=vec3(0.298039,0.760784,0.913725);
  const vec3 baseColor3=vec3(0.062745,0.078431,0.600000);
  const float innerRadius=0.6;
  const float noiseScale=0.65;

  float light1(float i,float a,float d){ return i/(1.0+d*a); }
  float light2(float i,float a,float d){ return i/(1.0+d*d*a); }

  vec4 draw(vec2 uv){
    vec3 color1=adjustHue(baseColor1,hue);
    vec3 color2=adjustHue(baseColor2,hue);
    vec3 color3=adjustHue(baseColor3,hue);
    float ang=atan(uv.y,uv.x);
    float len=length(uv);
    float invLen=len>0.0?1.0/len:0.0;
    float n0=snoise3(vec3(uv*noiseScale,iTime*0.5))*0.5+0.5;
    float r0=mix(mix(innerRadius,1.0,0.4),mix(innerRadius,1.0,0.6),n0);
    float d0=distance(uv,(r0*invLen)*uv);
    float v0=light1(1.0,10.0,d0);
    v0*=smoothstep(r0*1.05,r0,len);
    float cl=cos(ang+iTime*2.0)*0.5+0.5;
    float a=iTime*-1.0;
    vec2 pos=vec2(cos(a),sin(a))*r0;
    float d=distance(uv,pos);
    float v1=light2(1.5,5.0,d);
    v1*=light1(1.0,50.0,d0);
    float v2=smoothstep(1.0,mix(innerRadius,1.0,n0*0.5),len);
    float v3=smoothstep(innerRadius,mix(innerRadius,1.0,0.5),len);
    vec3 col=mix(color1,color2,cl);
    col=mix(color3,col,v0);
    col=(col+v1)*v2*v3;
    col=clamp(col,0.0,1.0);
    return extractAlpha(col);
  }
  vec4 mainImage(vec2 fragCoord){
    vec2 center=iResolution.xy*0.5;
    float size=min(iResolution.x,iResolution.y);
    vec2 uv=(fragCoord-center)/size*2.0;
    float s=sin(rot); float c=cos(rot);
    uv=vec2(c*uv.x-s*uv.y,s*uv.x+c*uv.y);
    uv.x+=hover*hoverIntensity*0.1*sin(uv.y*10.0+iTime);
    uv.y+=hover*hoverIntensity*0.1*sin(uv.x*10.0+iTime);
    return draw(uv);
  }
  void main(){ vec2 fragCoord=vUv*iResolution.xy; vec4 col=mainImage(fragCoord); gl_FragColor=vec4(col.rgb*col.a,col.a); }
`;

const OrbGL: React.FC<OrbGLProps> = ({
  size = 56,
  hue = 0,
  className = '',
  enableVoiceControl = false,
  voiceSensitivity = 1.5,
  hoverIntensity = 0.6,
  rotateOnHover = true,
  ring = false,
}) => {
  const ctn = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const container = ctn.current;
    if (!container) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: Renderer | null = null;
    let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
    let program: Program | null = null;
    let rafId = 0;
    let visible = true;

    // Mic state (only when enableVoiceControl).
    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let micStream: MediaStream | null = null;
    let data: Uint8Array | null = null;

    const stopMic = () => {
      try {
        micStream?.getTracks().forEach((t) => t.stop());
        analyser?.disconnect();
        if (audioCtx && audioCtx.state !== 'closed') audioCtx.close();
      } catch {
        /* noop */
      }
      micStream = null;
      analyser = null;
      audioCtx = null;
      data = null;
    };

    const initMic = async () => {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
        if (audioCtx.state === 'suspended') await audioCtx.resume();
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.3;
        const src = audioCtx.createMediaStreamSource(micStream);
        src.connect(analyser);
        data = new Uint8Array(analyser.frequencyBinCount);
      } catch {
        /* mic denied — orb still animates */
      }
    };

    const level = () => {
      if (!analyser || !data) return 0;
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = data[i] / 255;
        sum += v * v;
      }
      return Math.min(Math.sqrt(sum / data.length) * voiceSensitivity * 3.0, 1);
    };

    try {
      renderer = new Renderer({ alpha: true, premultipliedAlpha: false, antialias: true, dpr: Math.min(window.devicePixelRatio || 1, 2) });
      gl = renderer.gl;
      gl.clearColor(0, 0, 0, 0);
      while (container.firstChild) container.removeChild(container.firstChild);
      container.appendChild(gl.canvas);
      gl.canvas.style.width = '100%';
      gl.canvas.style.height = '100%';

      // If the browser drops this WebGL context (too many on a page, or a
      // device-pixel-ratio change on zoom/phone), don't show a broken black
      // canvas — fall back to the lightweight CSS orb.
      gl.canvas.addEventListener(
        'webglcontextlost',
        (e) => {
          e.preventDefault();
          setFailed(true);
        },
        { once: true },
      );

      const geometry = new Triangle(gl);
      program = new Program(gl, {
        vertex: vert,
        fragment: frag,
        uniforms: {
          iTime: { value: 0 },
          iResolution: { value: new Vec3(1, 1, 1) },
          hue: { value: hue },
          hover: { value: 0 },
          rot: { value: 0 },
          hoverIntensity: { value: hoverIntensity },
        },
      });
      const mesh = new Mesh(gl, { geometry, program });

      const resize = () => {
        if (!renderer || !gl || !program) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = container.clientWidth || size;
        const h = container.clientHeight || size;
        // ogl multiplies by renderer.dpr itself; passing device pixels here
        // drew the orb too big on high-DPI screens.
        renderer.dpr = dpr;
        renderer.setSize(w, h);
        program.uniforms.iResolution.value.set(gl.canvas.width, gl.canvas.height, gl.canvas.width / gl.canvas.height);
      };
      resize();
      window.addEventListener('resize', resize);
      // ResizeObserver catches layout/zoom reflows that don't fire window resize
      // (browser zoom changes devicePixelRatio + the container's pixel box).
      const ro = new ResizeObserver(resize);
      ro.observe(container);

      if (enableVoiceControl) initMic();

      // Mouse reactivity, exactly like the original Orb: plasma always swirls
      // (via iTime); hovering the orb intensifies it and spins it.
      let targetHover = 0;
      const onMove = (e: PointerEvent) => {
        const rect = container.getBoundingClientRect();
        const w = rect.width;
        const h = rect.height;
        const sz = Math.min(w, h);
        const x = ((e.clientX - rect.left) - w / 2) / sz * 2;
        const y = ((e.clientY - rect.top) - h / 2) / sz * 2;
        targetHover = Math.hypot(x, y) < 0.8 ? 1 : 0;
      };
      const onLeave = () => {
        targetHover = 0;
      };
      container.addEventListener('pointermove', onMove);
      container.addEventListener('pointerleave', onLeave);

      let rot = 0;
      let last = 0;
      const loop = (t: number) => {
        rafId = requestAnimationFrame(loop);
        if (!program || !renderer || !gl || !visible) return;
        const dt = (t - last) * 0.001;
        last = t;
        program.uniforms.iTime.value = t * 0.001;
        program.uniforms.hoverIntensity.value = hoverIntensity;
        let effectiveHover = targetHover;
        if (enableVoiceControl && analyser) {
          const lv = level();
          effectiveHover = Math.min(lv * 2.0, 1.0);
          if (lv > 0.05) rot += dt * (0.3 + lv * 2.4);
        } else if (rotateOnHover && targetHover > 0.5) {
          rot += dt * 0.3;
        }
        program.uniforms.hover.value += (effectiveHover - program.uniforms.hover.value) * 0.1;
        program.uniforms.rot.value = rot;
        renderer.render({ scene: mesh });
      };
      if (!reduce) {
        rafId = requestAnimationFrame(loop);
      } else {
        // One static frame for reduced-motion users.
        program.uniforms.iTime.value = 1.5;
        renderer.render({ scene: mesh });
      }

      // Pause work when off-screen.
      const io = new IntersectionObserver(([e]) => {
        visible = e.isIntersecting;
      });
      io.observe(container);
      const onVis = () => {
        if (document.hidden) visible = false;
      };
      document.addEventListener('visibilitychange', onVis);

      return () => {
        cancelAnimationFrame(rafId);
        window.removeEventListener('resize', resize);
        ro.disconnect();
        document.removeEventListener('visibilitychange', onVis);
        container.removeEventListener('pointermove', onMove);
        container.removeEventListener('pointerleave', onLeave);
        io.disconnect();
        stopMic();
        try {
          if (gl && container.contains(gl.canvas)) container.removeChild(gl.canvas);
          gl?.getExtension('WEBGL_lose_context')?.loseContext();
        } catch {
          /* noop */
        }
      };
    } catch {
      setFailed(true);
      return () => stopMic();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hue, enableVoiceControl, voiceSensitivity, hoverIntensity, size]);

  if (failed)
    return (
      <div className={`relative flex-shrink-0 ${className}`} style={{ width: size, height: size }}>
        <VoiceOrb size={size} />
        {ring && <EqualizerRing size={size} />}
      </div>
    );

  return (
    <div
      className={`relative flex-shrink-0 ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {/* Soft glow behind the canvas so the orb's centre reads as lit (tints with hue). */}
      <div
        className="absolute rounded-full"
        style={{
          inset: '18%',
          background: `radial-gradient(circle at 50% 45%, hsla(${(265 + hue) % 360},85%,72%,0.85), hsla(${(245 + hue) % 360},80%,60%,0.4) 46%, transparent 72%)`,
          filter: 'blur(6px)',
        }}
      />
      <div ref={ctn} className="absolute inset-0" />
      {ring && <EqualizerRing size={size} hue={hue} />}
    </div>
  );
};

export default OrbGL;
