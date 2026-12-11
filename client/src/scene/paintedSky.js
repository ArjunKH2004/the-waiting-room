
 // A painted sky in the spirit of Van Gogh's "The Starry Night" (1889, public domain):
// flowing brushstroke currents, spiral swirls, and stars and a moon wrapped in
// rings of light. It runs through the whole day: pale painterly blue by day, ochre
// and orange at dusk, deep ultramarine and gold at night.

import * as THREE from 'three';
import { assetUrl } from '../api.js';

const vertexShader = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
  vec4 p = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  // on the far plane: depth 1, or 0 with a reversed depth buffer
#ifdef USE_REVERSED_DEPTH_BUFFER
  gl_Position = vec4(p.xy, 0.0, p.w);
#else
  gl_Position = p.xyww;
#endif
}`;

const fragmentShader = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform vec3 sunDir;
uniform vec3 moonDir;
uniform float time;
uniform float night;
uniform float dusk;
uniform float daylight;
uniform sampler2D paint;
uniform float hasPaint;
uniform float exposure;
uniform float overcast;
uniform float flash;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1, 0)), u.x),
    mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v;
}

vec2 swirl(vec2 p, vec2 c, float strength, float radius) {
  vec2 d = p - c;
  float r = length(d);
  float a = strength * exp(-r / radius);
  float s = sin(a), co = cos(a);
  return c + mat2(co, -s, s, co) * d;
}

vec3 halo(vec3 dir, vec3 at, float size, vec3 core, vec3 ring, float rings) {
  float d = acos(clamp(dot(dir, at), -1.0, 1.0)) / size;
  float glow = exp(-d * 1.3);
  float bands = pow(0.5 + 0.5 * sin(d * rings - 1.2), 2.0)
    * smoothstep(5.5, 0.9, d) * exp(-d * 0.35);
  vec3 c = core * smoothstep(0.6, 0.25, d) * 2.4;
  vec3 teal = vec3(0.45, 0.75, 0.70);
  return c + ring * glow * 0.9
    + mix(ring, teal, smoothstep(1.5, 4.0, d)) * bands * 0.55;
}

void main() {
  vec3 dir = normalize(vDir);
  float elev = dir.y;
  float az = atan(dir.x, dir.z);
  vec2 p = vec2(az * 2.2, elev * 5.0);

  vec2 q = p;
  q = swirl(q, vec2(1.2, 2.2), 3.2, 0.55);
  q = swirl(q, vec2(-0.8, 1.6), -2.6, 0.45);
  q = swirl(q, vec2(3.4, 2.8), 2.4, 0.5);
  q = swirl(q, vec2(-3.0, 2.4), -2.0, 0.5);

  float t = time * 0.012;
  vec2 w = vec2(
    fbm(q * 0.9 + vec2(t, 0.0)),
    fbm(q * 0.9 + vec2(5.2, 1.3 - t))
  );

  vec2 flow = q + 1.4 * (w - 0.5);

  float stroke = sin(flow.y * 26.0 + fbm(flow * 2.5) * 7.0);
  float dabs = noise(vec2(flow.x * 9.0, flow.y * 30.0));
  float strokeMask = smoothstep(-0.2, 0.9, stroke) * (0.55 + 0.45 * dabs);

  float h = clamp(elev, 0.0, 1.0);

  vec3 nightLow = vec3(0.13, 0.27, 0.48);
  vec3 nightHigh = vec3(0.03, 0.07, 0.24);
  vec3 nightStrokeA = vec3(0.25, 0.45, 0.72);
  vec3 nightStrokeB = vec3(0.55, 0.68, 0.72);

  vec3 dayLow = vec3(0.68, 0.80, 0.88);
  vec3 dayHigh = vec3(0.22, 0.45, 0.78);
  vec3 dayStrokeA = vec3(0.86, 0.91, 0.94);
  vec3 dayStrokeB = vec3(0.45, 0.65, 0.88);

  vec3 duskLow = vec3(0.95, 0.62, 0.30);
  vec3 duskHigh = vec3(0.30, 0.30, 0.55);

  vec3 base = mix(
    mix(dayLow, dayHigh, pow(h, 0.6)),
    mix(nightLow, nightHigh, pow(h, 0.5)),
    night
  );

  base = mix(base, mix(duskLow, duskHigh, pow(h, 0.45)), dusk * 0.85);

  vec3 sA = mix(dayStrokeA, nightStrokeA, night);
  vec3 sB = mix(dayStrokeB, nightStrokeB, night);

  sA = mix(sA, vec3(0.98, 0.78, 0.45), dusk * 0.6);

  float pick = fbm(flow * 1.7 + 3.0);
  vec3 strokeCol = mix(sA, sB, smoothstep(0.35, 0.7, pick));

  float currents = smoothstep(0.02, 0.35, h) * (0.5 + 0.5 * night);
  vec3 col = mix(base, strokeCol, strokeMask * currents * 0.75);

  float cloud = smoothstep(0.55, 0.8, fbm(flow * 0.8 + vec2(t * 3.0, 0.0)))
    * smoothstep(0.02, 0.25, h) * (1.0 - night);

  col = mix(col, vec3(0.97, 0.96, 0.92) * (0.85 + 0.15 * dabs), cloud * 0.8);

  float starVis = smoothstep(0.35, 0.9, night) * (1.0 - dusk * 0.6);
  vec3 stars = vec3(0.0);

  for (int i = 0; i < 11; i++) {
    float fi = float(i);
    float sa = fi * 2.399 + 0.6;
    float se = 0.22 + 0.55 * fract(fi * 0.618 + 0.13);

    vec3 sd = normalize(vec3(
      sin(sa) * cos(se),
      sin(se),
      cos(sa) * cos(se)
    ));

    float size = 0.016 + 0.014 * fract(fi * 0.37);
    float twinkle = 0.85 + 0.15 * sin(time * (0.6 + fi * 0.07) + fi);

    stars += halo(
      dir, sd, size,
      vec3(1.0, 0.98, 0.85),
      vec3(0.98, 0.85, 0.38) * 0.6,
      7.0
    ) * twinkle;
  }

  vec2 sp = vec2(az * 60.0, elev * 60.0);
  float small = step(0.985, hash(floor(sp)))
    * smoothstep(0.35, 0.0, length(fract(sp) - 0.5));

  stars += vec3(1.0, 0.95, 0.75) * small * 1.2 * smoothstep(0.03, 0.2, h);
  col += stars * starVis;

  float md = acos(clamp(dot(dir, moonDir), -1.0, 1.0));

  vec3 moonC = halo(
    dir, moonDir, 0.05,
    vec3(1.0, 0.86, 0.45),
    vec3(1.0, 0.72, 0.25) * 0.8,
    6.0
  );

  vec3 off = normalize(moonDir + vec3(0.028, 0.016, 0.0));
  float bite = smoothstep(0.03, 0.024, acos(clamp(dot(dir, off), -1.0, 1.0)));
  float disc = smoothstep(0.036, 0.028, md);

  col += moonC * starVis * (1.0 - bite * disc * 0.9);

  vec3 sunC = halo(
    dir, sunDir, 0.05,
    vec3(1.0, 0.95, 0.75),
    vec3(1.0, 0.82, 0.45) * 0.45,
    7.0
  );

  col += sunC * (1.0 - night) * smoothstep(-0.1, 0.05, sunDir.y) * 0.7;

  col *= 0.94 + 0.12 * noise(vec2(az * 140.0, elev * 220.0) + flow * 4.0);

  // Painted video sky.
  if (hasPaint > 0.5) {
    float x = az / 3.14159265;
    float u = 1.0 - abs(fract(x * 0.5 + 0.75) * 2.0 - 1.0);
    float v = clamp((elev + 0.06) / 0.86, 0.0, 1.0);

    vec3 vid = texture2D(paint, vec2(u, v)).rgb;

    float l = dot(vid, vec3(0.299, 0.587, 0.114));

    vec3 dayVid = mix(
      vec3(0.62, 0.78, 0.92),
      vec3(0.96, 0.97, 0.98),
      smoothstep(0.35, 0.9, l)
    );

    dayVid = mix(dayVid, vid, 0.18);

    vec3 duskVid = mix(
      vid * vec3(1.15, 0.85, 0.7),
      vec3(0.98, 0.66, 0.36),
      0.35
    );

    vec3 paintCol = mix(dayVid, vid * 1.05, night);
    paintCol = mix(paintCol, duskVid, dusk * 0.7);

    paintCol += halo(
      dir, sunDir, 0.05,
      vec3(1.0, 0.95, 0.75),
      vec3(1.0, 0.82, 0.45) * 0.45,
      7.0
    ) * (1.0 - night) * smoothstep(-0.1, 0.05, sunDir.y) * 0.6;

    vec3 zenith = mix(
      vec3(0.42, 0.62, 0.86),
      vec3(0.06, 0.16, 0.45),
      night
    );

    paintCol = mix(paintCol, zenith, smoothstep(0.72, 0.95, elev));
    col = paintCol;
  }

  col = mix(
    col,
    mix(vec3(0.42, 0.46, 0.45), vec3(0.05, 0.07, 0.12), night),
    smoothstep(0.0, -0.08, elev)
  );

  // Weather: cloud cover greys the sky over; lightning lights it up for a moment.
  // low cloud: grey by day; at night lit faintly from below by the airport
  vec3 wxCloud = mix(vec3(0.58, 0.61, 0.66) * (0.55 + 0.45 * daylight), vec3(0.085, 0.085, 0.1), night);
  wxCloud *= 0.92 + 0.16 * noise(vec2(az * 6.0, elev * 9.0) + time * 0.01); // soft, uneven cloud
  col = mix(col, wxCloud, overcast);
  col += flash * vec3(0.7, 0.75, 0.95);

  gl_FragColor = vec4(col / max(exposure, 0.05), 1.0);
  #include <colorspace_fragment>
}`;

export function createPaintedSky() {
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,

    uniforms: {
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      moonDir: { value: new THREE.Vector3(0, 1, 0) },
      time: { value: 0 },
      night: { value: 0 },
      dusk: { value: 0 },
      daylight: { value: 1 },
      paint: { value: null },
      hasPaint: { value: 0 },
      exposure: { value: 1 },
      overcast: { value: 0 },
      flash: { value: 0 },
    },
  });

  material.toneMapped = false;

  // Looping video sky.
  const video = document.createElement('video');

  const supportsWebM = video.canPlayType('video/webm; codecs="vp9"');
  const videoPath = supportsWebM
    ? '/sky/starry-night-loop.webm'
    : '/sky/starry-night-loop.mp4';

  // IMPORTANT: Resolve the video relative to the current deployment path.
  const src = assetUrl(videoPath);

  Object.assign(video, {
    muted: true,
    loop: true,
    playsInline: true,
    preload: 'auto',
    crossOrigin: 'anonymous',
  });

  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');

  const tex = new THREE.VideoTexture(video);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;

  material.uniforms.paint.value = tex;

  video.addEventListener('playing', () => {
    material.uniforms.hasPaint.value = 1;
  });

  video.addEventListener('error', () => {
    console.error(
      '[PaintedSky] Video failed to load:',
      video.currentSrc,
      video.error
    );
  });

  const tryPlay = () => {
    if (!video.src || !video.paused) return;
    video.play().catch((err) => {
      console.warn('[PaintedSky] Video playback blocked:', err);
    });
  };

  // Autoplay can be blocked until the first interaction.
  const onInput = () => tryPlay();
  for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, onInput);
  video.addEventListener('playing', () => { for (const ev of ['pointerdown', 'keydown']) window.removeEventListener(ev, onInput); }, { once: true });

  // While the opening letter and arrival screen show the same loop full screen, this copy
  // waits: one download and one video decoder at a time. It starts once the opening closes
  // (the file is then usually in the browser cache already).
  const begin = () => { video.src = src; tryPlay(); };
  if (document.body.classList.contains('opening-on')) {
    const mo = new MutationObserver(() => {
      if (!document.body.classList.contains('opening-on')) { mo.disconnect(); begin(); }
    });
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  } else begin();

  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 64, 32),
    material
  );

  mesh.scale.setScalar(20000);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  mesh.name = 'paintedSky';

  return { mesh, uniforms: material.uniforms };
}
