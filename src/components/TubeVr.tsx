import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Crosshair, Glasses, Pause, Play, X } from 'lucide-react';

/**
 * VR mode for a video.
 *
 * Two ways of showing it, each either split in two for a headset you put the phone in (one picture for each eye)
 * or whole, to look around by dragging:
 *  - Cinema: any video, as a screen hanging in a dark room. It stays where it is while you turn your head.
 *  - 360°: for videos filmed all the way round (YouTube stores them as one stretched picture of the whole
 *    sphere). The part you are facing is drawn, and turning shows the rest. Drawing it needs the page to be
 *    allowed to read the video's picture, which is asked for when this is chosen.
 * Where you are facing comes from the phone's motion sensors, or from a drag.
 */
type Quat = [number, number, number, number];
const qmul = (a: Quat, b: Quat): Quat => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
/** Which way the back of the phone points, from what its sensors say: [turn to the right, tilt up], in radians. */
function facing(alpha: number, beta: number, gamma: number, screen: number): [number, number] {
  const r = Math.PI / 180;
  const [x, y, z] = [(beta * r) / 2, (alpha * r) / 2, (-gamma * r) / 2];
  const [c1, c2, c3, s1, s2, s3] = [Math.cos(x), Math.cos(y), Math.cos(z), Math.sin(x), Math.sin(y), Math.sin(z)];
  let q: Quat = [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 - s1 * s2 * c3, c1 * c2 * c3 + s1 * s2 * s3];
  q = qmul(q, [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
  q = qmul(q, [0, 0, -Math.sin((screen * r) / 2), Math.cos((screen * r) / 2)]);
  // The direction (0, 0, −1) turned by q.
  const fx = -2 * (q[0] * q[2] + q[3] * q[1]);
  const fy = -2 * (q[1] * q[2] - q[3] * q[0]);
  const fz = -(1 - 2 * (q[0] * q[0] + q[1] * q[1]));
  return [Math.atan2(fx, -fz), Math.asin(Math.max(-1, Math.min(1, fy)))];
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

const VERT = 'attribute vec2 p; varying vec2 v; void main() { v = p; gl_Position = vec4(p, 0.0, 1.0); }';
const FRAG = `precision highp float;
varying vec2 v; uniform sampler2D t; uniform float yaw, pitch, aspect;
void main() {
  vec3 r = normalize(vec3(v.x * 0.78 * aspect, v.y * 0.78, -1.0));
  float cp = cos(pitch), sp = sin(pitch), cy = cos(yaw), sy = sin(yaw);
  r = vec3(r.x, r.y * cp - r.z * sp, r.y * sp + r.z * cp);
  r = vec3(r.x * cy - r.z * sy, r.y, r.x * sy + r.z * cy);
  gl_FragColor = texture2D(t, vec2(atan(r.x, -r.z) / 6.2831853 + 0.5, 0.5 - asin(clamp(r.y, -1.0, 1.0)) / 3.1415927));
}`;

export type VrMode = 'cinema' | '360';
export default function TubeVr({ video, mode, readable, onMode, onExit }: { video: HTMLVideoElement; mode: VrMode; /** The page may read the video's picture (needed for 360°). */ readable: boolean; onMode: (m: VrMode) => void; onExit: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const look = useRef({ yaw: 0, pitch: 0, base: null as [number, number] | null, sensed: null as [number, number] | null, drag: [0, 0] });
  const [split, setSplit] = useState(() => window.matchMedia('(pointer: coarse)').matches);
  const [paused, setPaused] = useState(video.paused);
  const [sensor, setSensor] = useState(false);
  const [note, setNote] = useState('');

  // The whole screen, turned on its side, where the browser allows it.
  useEffect(() => {
    const el = root.current;
    void el?.requestFullscreen?.().then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.('landscape').catch(() => {})).catch(() => {});
    const left = () => !document.fullscreenElement && el?.dataset.was === '1' && onExit();
    const entered = () => document.fullscreenElement === el && el && (el.dataset.was = '1');
    document.addEventListener('fullscreenchange', left);
    document.addEventListener('fullscreenchange', entered);
    return () => {
      document.removeEventListener('fullscreenchange', left);
      document.removeEventListener('fullscreenchange', entered);
      if (document.fullscreenElement === el) void document.exitFullscreen().catch(() => {});
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The motion sensors. iPhones ask first, and only when asked from a tap (the button that opened this).
  useEffect(() => {
    const on = (e: DeviceOrientationEvent) => {
      if (e.alpha === null || e.beta === null || e.gamma === null) return;
      const f = facing(e.alpha, e.beta, e.gamma, screen.orientation?.angle || 0);
      look.current.sensed = f;
      look.current.base ??= f;
      setSensor(true);
    };
    const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
    let alive = true;
    void (ask ? ask().catch(() => 'denied') : Promise.resolve('granted')).then((r) => alive && r === 'granted' && window.addEventListener('deviceorientation', on));
    return () => {
      alive = false;
      window.removeEventListener('deviceorientation', on);
    };
  }, []);
  useEffect(() => {
    const sync = () => setPaused(video.paused);
    video.addEventListener('play', sync);
    video.addEventListener('pause', sync);
    return () => {
      video.removeEventListener('play', sync);
      video.removeEventListener('pause', sync);
    };
  }, [video]);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    setNote('');
    let raf = 0;
    const size = () => {
      const k = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(cv.clientWidth * k);
      const h = Math.round(cv.clientHeight * k);
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
      }
    };
    const where = () => {
      const l = look.current;
      const s = l.sensed && l.base ? [wrap(l.sensed[0] - l.base[0]), l.sensed[1] - l.base[1]] : [0, 0];
      l.yaw = wrap(s[0] + l.drag[0]);
      l.pitch = Math.max(-1.45, Math.min(1.45, s[1] + l.drag[1]));
    };

    if (mode === 'cinema') {
      const c = cv.getContext('2d');
      if (!c) return;
      const draw = () => {
        raf = requestAnimationFrame(draw);
        size();
        where();
        const { width: W, height: H } = cv;
        c.fillStyle = '#050506';
        c.fillRect(0, 0, W, H);
        const eyes = split ? 2 : 1;
        const ew = W / eyes;
        const ratio = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9;
        for (let e = 0; e < eyes; e++) {
          c.save();
          c.beginPath();
          c.rect(e * ew, 0, ew, H);
          c.clip();
          // The screen fills three quarters of what an eye sees, and slides against the way the head turns.
          const sw = Math.min(ew * 0.78, H * 0.78 * ratio);
          const sh = sw / ratio;
          const yaw = Math.max(-1.1, Math.min(1.1, look.current.yaw));
          // (Each eye sees it a little to one side, which is what puts it at a distance.)
          const cx = e * ew + ew / 2 - (yaw / 1.5) * ew + (eyes === 2 ? (e === 0 ? 1 : -1) * ew * 0.012 : 0);
          const cy = H / 2 + (look.current.pitch / 1.1) * H;
          const glow = c.createRadialGradient(cx, cy, sh * 0.3, cx, cy, sw * 0.95);
          glow.addColorStop(0, 'rgba(120,130,170,0.2)');
          glow.addColorStop(1, 'rgba(0,0,0,0)');
          c.fillStyle = glow;
          c.fillRect(e * ew, 0, ew, H);
          c.fillStyle = '#000';
          c.fillRect(cx - sw / 2, cy - sh / 2, sw, sh);
          if (video.readyState >= 2) c.drawImage(video, cx - sw / 2, cy - sh / 2, sw, sh);
          c.restore();
        }
        if (eyes === 2) {
          c.fillStyle = 'rgba(255,255,255,0.14)';
          c.fillRect(W / 2 - 1, H * 0.2, 2, H * 0.6);
        }
      };
      raf = requestAnimationFrame(draw);
      return () => cancelAnimationFrame(raf);
    }

    // 360°: the stretched picture of the whole sphere, and a shader that draws the part being faced.
    if (!readable) return;
    const gl = cv.getContext('webgl', { antialias: false });
    if (!gl) return void setNote('This browser has no WebGL, which 360° needs.');
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, val] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    let failed = false;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (failed) return;
      size();
      where();
      if (video.readyState >= 2) {
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
        } catch {
          failed = true;
          return setNote('The server this video comes from doesn’t let a page read its picture, so 360° can’t be drawn. Cinema still works.');
        }
      }
      const eyes = split ? 2 : 1;
      const ew = cv.width / eyes;
      gl.uniform1f(u('yaw'), look.current.yaw);
      gl.uniform1f(u('pitch'), look.current.pitch);
      gl.uniform1f(u('aspect'), ew / cv.height);
      for (let e = 0; e < eyes; e++) {
        gl.viewport(e * ew, 0, ew, cv.height);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [mode, split, readable, video]);

  const recenter = () => {
    look.current.base = look.current.sensed;
    look.current.drag = [0, 0];
  };
  const down = useRef<[number, number] | null>(null);
  const btn = 'flex h-10 items-center gap-1.5 rounded-full bg-white/15 px-3.5 text-[13px] font-bold text-white backdrop-blur transition hover:bg-white/25';
  return createPortal(
    <div ref={root} className="tube-vr" role="dialog" aria-label="VR mode" data-mode={mode} data-split={split}>
      {/* One canvas for each way of drawing: a canvas can't change from one to the other. */}
      <canvas
        key={mode}
        ref={canvas}
        aria-label={mode === '360' ? 'The video, all the way round: drag to look about' : 'The video, on a screen in a dark room'}
        onPointerDown={(e) => {
          down.current = [e.clientX, e.clientY];
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!down.current) return;
          // The picture follows the finger, so the view turns the other way.
          look.current.drag = [look.current.drag[0] - (e.clientX - down.current[0]) * 0.004, Math.max(-1.4, Math.min(1.4, look.current.drag[1] + (e.clientY - down.current[1]) * 0.004))];
          down.current = [e.clientX, e.clientY];
        }}
        onPointerUp={() => (down.current = null)}
        onPointerCancel={() => (down.current = null)}
      />
      <div className="tube-vr-bar">
        <button onClick={() => (video.paused ? void video.play().catch(() => {}) : video.pause())} aria-label={paused ? 'Play' : 'Pause'} className={btn}>
          {paused ? <Play className="h-4 w-4" fill="currentColor" strokeWidth={0} /> : <Pause className="h-4 w-4" fill="currentColor" strokeWidth={0} />}
        </button>
        <span className="flex rounded-full bg-white/15 p-1 backdrop-blur" role="radiogroup" aria-label="How the video is shown">
          {(['cinema', '360'] as const).map((m) => (
            <button key={m} role="radio" aria-checked={mode === m} onClick={() => onMode(m)} className={`h-8 rounded-full px-3 text-[13px] font-bold ${mode === m ? 'bg-white text-black' : 'text-white'}`}>
              {m === 'cinema' ? 'Cinema' : '360°'}
            </button>
          ))}
        </span>
        <button onClick={() => setSplit((x) => !x)} aria-pressed={split} className={`${btn} ${split ? '!bg-white !text-black' : ''}`} title="One picture for each eye, for a headset you put the phone in">
          <Glasses className="h-4 w-4" /> Headset
        </button>
        <button onClick={recenter} className={btn} title="Put the middle where you are facing now">
          <Crosshair className="h-4 w-4" /> Centre
        </button>
        <button onClick={onExit} aria-label="Leave VR mode" className={btn}>
          <X className="h-4 w-4" />
        </button>
      </div>
      <p className="tube-vr-note" role="status">
        {note || (mode === '360' && !readable ? 'Getting the picture ready for 360°…' : sensor ? 'Turn your head to look around.' : 'Drag to look around. On a phone, its motion sensors do it.')}
      </p>
    </div>,
    document.body,
  );
}
