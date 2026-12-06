import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { buildWorld, WATER_LEVEL } from './world.js';
import { SoftBloomPass } from './bloom.js';
import { PoolWater } from './water.js';
import { SplashParticles } from './particles.js';
import { Soundscape } from './audio.js';

/* ------------------------------------------------------------------ */
/* Renderer / scene                                                  */
/* ------------------------------------------------------------------ */

const params = new URLSearchParams(window.location.search);
const noLock = params.get('nolock') === '1';
const usePost = params.get('nopost') !== '1';
const noBloom = params.get('nobloom') === '1';

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
  stencil: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const fogColor = new THREE.Color(0xdfe5d7);
scene.background = fogColor;
scene.fog = new THREE.FogExp2(fogColor, 0.0065);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.06, 200);
camera.rotation.order = 'YXZ';
camera.position.set(0, 1.64, 17.4);

const world = buildWorld(scene, renderer);
const water = new PoolWater({
  scene,
  renderer,
  camera,
  normalMap: world.textures.waterNormal,
  regions: world.waterRegions,
  level: WATER_LEVEL,
  size: [132, 104],
  center: [0, -17],
  sunPatches: world.sunPatches,
});
water.setSize(window.innerWidth * renderer.getPixelRatio(), window.innerHeight * renderer.getPixelRatio());

const splash = new SplashParticles(scene, world.textures.glow);
const audio = new Soundscape();

/* ------------------------------------------------------------------ */
/* Post processing                                                   */
/* ------------------------------------------------------------------ */

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uExposure: { value: 0.92 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uExposure;
    varying vec2 vUv;

    vec3 aces(vec3 x) {
      return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }

    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      c *= uExposure;
      c = aces(c);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.13);

      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 1.06);
      // cool the shadows, warm the light
      c = mix(c, c * vec3(0.93, 1.015, 1.02), (1.0 - l) * 0.35);
      c = mix(c, c * vec3(1.045, 1.012, 0.945), l * 0.32);
      c *= 1.0 + (l - 0.5) * 0.035;

      vec2 q = vUv - 0.5;
      float vig = 1.0 - smoothstep(0.24, 0.82, length(q) * 1.12);
      c *= mix(0.78, 1.0, vig);

      float n = fract(sin(dot(vUv * vec2(912.3, 457.7) + fract(uTime) * 37.0, vec2(12.9898, 78.233))) * 43758.5453);
      c += (n - 0.5) * 0.016;

      c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
      gl_FragColor = vec4(c, 1.0);
    }
  `,
};

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new SoftBloomPass({
  resolution: new THREE.Vector2(
    window.innerWidth * renderer.getPixelRatio(),
    window.innerHeight * renderer.getPixelRatio()
  ),
  strength: 0.42,
  threshold: 1.02,
  thresholdWidth: 0.55,
});
if (!noBloom) composer.addPass(bloom);
const grade = new ShaderPass(GradeShader);
grade.renderToScreen = true;
composer.addPass(grade);

/* ------------------------------------------------------------------ */
/* Player                                                            */
/* ------------------------------------------------------------------ */

const player = {
  x: 0,
  z: 17.4,
  floorY: 0,
  vx: 0,
  vz: 0,
  camY: 1.64,
  depth: 0,
  bob: 0,
  stepDist: 0,
  wasInWater: false,
  touchX: 0,
  touchY: 0,
  touching: false,
  rippleClock: 0,
};

const keys = new Set();

let started = false;
let paused = false;
let yaw = 0.015;
let pitch = -0.035;
let roll = 0;
let dragging = false;
let elapsed = 0;
let frameCount = 0;
const raycaster = new THREE.Raycaster();
const DOWN = new THREE.Vector3(0, -1, 0);

function floorHitAt(x, z) {
  raycaster.near = 0;
  raycaster.far = 40;
  const origin = new THREE.Vector3(x, 18, z);
  raycaster.set(origin, DOWN);
  const hits = raycaster.intersectObjects(world.walkables, false);
  return hits.length ? hits[0].point.y : null;
}

function floorAt(x, z) {
  const y = floorHitAt(x, z);
  return y === null ? 0 : y;
}

function waterDepthAt(x, z) {
  for (const region of world.waterRegions) {
    if (x > region.minX - 0.15 && x < region.maxX + 0.15 && z > region.minZ - 0.15 && z < region.maxZ + 0.15) {
      const depth = WATER_LEVEL - player.floorY;
      return Math.max(0, Math.min(region.depth, depth));
    }
  }
  return 0;
}

function blockedAt(x, z) {
  const r = 0.3;
  for (const c of world.colliders) {
    const cx = Math.max(c.minX, Math.min(x, c.maxX));
    const cz = Math.max(c.minZ, Math.min(z, c.maxZ));
    const dx = x - cx;
    const dz = z - cz;
    if (dx * dx + dz * dz < r * r) return true;
  }
  for (const c of world.circles) {
    const dx = x - c.x;
    const dz = z - c.z;
    const rr = r + c.r;
    if (dx * dx + dz * dz < rr * rr) return true;
  }
  return false;
}

function canStandAt(x, z, fromFloor) {
  if (blockedAt(x, z)) return false;
  const f = floorAt(x, z);
  if (fromFloor - f > 0.92) return false; // don't fall into the deep basin
  if (f - fromFloor > 0.84) return false; // don't climb sheer tile
  return true;
}

function enterWater() {
  const d = player.depth;
  if (d > 0.05) {
    water.addRipple(player.x, player.z, 1.0);
    splash.spawn(player.x, WATER_LEVEL, player.z, Math.min(1.35, 0.8 + d), 30);
    audio.splash(Math.min(1.2, 0.6 + d));
    player.wasInWater = true;
  }
}

function exitWater() {
  if (player.wasInWater) {
    splash.spawn(player.x, WATER_LEVEL, player.z, 0.55, 14);
    audio.splash(0.45);
    water.addRipple(player.x, player.z, 0.7);
    player.wasInWater = false;
  }
}

function updatePlayer(dt) {
  const forward = new THREE.Vector2(-Math.sin(yaw), -Math.cos(yaw));
  const right = new THREE.Vector2(Math.cos(yaw), -Math.sin(yaw));

  let ix = 0;
  let iz = 0;
  if (started && !paused) {
    if (keys.has('KeyW') || keys.has('ArrowUp')) iz += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) iz -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
    if (player.touching) {
      ix += player.touchX;
      iz += -player.touchY;
    }
  }

  const inputLen = Math.hypot(ix, iz);
  if (inputLen > 1) {
    ix /= inputLen;
    iz /= inputLen;
  }

  const sprinting = started && (keys.has('ShiftLeft') || keys.has('ShiftRight') || (player.touching && inputLen > 1.6));
  const depthFactor = 1 - Math.min(0.45, player.depth * 0.36);
  const speed = (sprinting ? 5.5 : 3.05) * depthFactor;
  const desiredX = (forward.x * iz + right.x * ix) * speed;
  const desiredZ = (forward.y * iz + right.y * ix) * speed;
  const accel = 1 - Math.exp(-dt * (player.depth > 0.1 ? 4.8 : 9.5));
  player.vx += (desiredX - player.vx) * accel;
  player.vz += (desiredZ - player.vz) * accel;

  const moveX = player.vx * dt;
  const moveZ = player.vz * dt;

  if (Math.abs(moveX) > 1e-5) {
    const nx = player.x + moveX;
    if (canStandAt(nx, player.z, player.floorY)) player.x = nx;
    else player.vx *= 0.1;
  }
  if (Math.abs(moveZ) > 1e-5) {
    const nz = player.z + moveZ;
    if (canStandAt(player.x, nz, player.floorY)) player.z = nz;
    else player.vz *= 0.1;
  }

  // clip to overall bounds
  player.x = Math.max(-56.2, Math.min(56.2, player.x));
  player.z = Math.max(-54.2, Math.min(20.2, player.z));

  const newFloor = floorAt(player.x, player.z);
  player.floorY = newFloor;

  const depth = waterDepthAt(player.x, player.z);
  const wasDry = player.depth < 0.03;
  player.depth += (depth - player.depth) * (1 - Math.exp(-dt * 12));
  if (wasDry && depth > 0.06 && started) enterWater();
  if (!wasDry && depth < 0.02 && started) exitWater();

  const moving = Math.hypot(player.vx, player.vz) > 0.28;
  const speedNow = Math.hypot(player.vx, player.vz);

  // footsteps, ripples
  if (moving && started) {
    player.stepDist += speedNow * dt;
    const stride = player.depth > 0.1 ? 0.72 : 0.9;
    if (player.stepDist > stride) {
      player.stepDist = 0;
      if (player.depth > 0.06) {
        const force = 0.45 + speedNow * 0.1;
        water.addRipple(player.x, player.z, force);
        splash.spawn(player.x, WATER_LEVEL, player.z, 0.28 + speedNow * 0.07, 8);
        audio.footstep(true, 0.8 + speedNow * 0.1);
      } else {
        audio.footstep(false, 0.8);
      }
    }
  } else {
    player.stepDist = Math.max(0, player.stepDist - dt * 0.5);
  }

  // idle shimmer around the player while standing in water
  if (started && player.depth > 0.1) {
    player.rippleClock += dt;
    if (player.rippleClock > 1.6) {
      player.rippleClock = 0;
      water.addRipple(player.x, player.z, 0.16);
    }
  }

  // camera body
  const eye = 1.64;
  const wade = Math.min(0.2, player.depth * 0.12);
  let targetY = player.floorY + eye - wade;
  // In the deep basin, float the head above the waterline instead of
  // letting the camera sink below the surface.
  if (player.depth > 0.9) targetY = Math.max(targetY, WATER_LEVEL + 0.52);
  player.camY += (targetY - player.camY) * (1 - Math.exp(-dt * 11));

  const bobFreq = player.depth > 0.1 ? 8.2 : 7.0;
  const bobAmp = moving ? Math.min(0.042, speedNow * 0.011) : 0;
  player.bob += dt * bobFreq * (moving ? 1 : 0);
  const bobY = Math.sin(player.bob * 2) * bobAmp;
  const bobX = Math.cos(player.bob) * bobAmp * 0.45;
  const breath = Math.sin(elapsed * 1.15) * 0.0055;

  const strafe = ix;
  const targetRoll = -strafe * 0.008 + Math.sin(player.bob) * 0.0022;
  roll += (targetRoll - roll) * (1 - Math.exp(-dt * 5));

  const bobSide = bobX * Math.cos(yaw);
  camera.position.set(player.x + bobSide, player.camY + bobY + breath, player.z - bobSide * 0.2);
  camera.rotation.set(pitch, yaw, roll);

  // subtle FOV response
  const targetFov = sprinting && moving ? 65 : 62;
  if (Math.abs(camera.fov - targetFov) > 0.01) {
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-dt * 4));
    camera.updateProjectionMatrix();
  }
}

/* ------------------------------------------------------------------ */
/* Ambient ripple life                                               */
/* ------------------------------------------------------------------ */

let ambientRippleTimer = 1.2;
function updateAmbientRipples(dt) {
  ambientRippleTimer -= dt;
  if (ambientRippleTimer <= 0) {
    ambientRippleTimer = 1.5 + Math.random() * 3.4;
    const regions = world.waterRegions;
    const r = regions[Math.floor(Math.random() * regions.length)];
    const x = THREE.MathUtils.lerp(r.minX + 0.6, r.maxX - 0.6, Math.random());
    const z = THREE.MathUtils.lerp(r.minZ + 0.6, r.maxZ - 0.6, Math.random());
    water.addRipple(x, z, 0.07 + Math.random() * 0.12);
  }
}

/* ------------------------------------------------------------------ */
/* UI / input                                                        */
/* ------------------------------------------------------------------ */

const intro = document.getElementById('intro');
const startBtn = document.getElementById('startBtn');
const loading = document.getElementById('loading');
const hint = document.getElementById('hint');
const locationEl = document.getElementById('location');
const locationName = locationEl?.querySelector('.loc-name');
const resume = document.getElementById('resume');
const resumeBtn = document.getElementById('resumeBtn');

function setPaused(value) {
  paused = Boolean(value);
  if (resume) resume.hidden = !paused;
  if (paused) {
    keys.clear();
    player.vx = 0;
    player.vz = 0;
    player.touching = false;
    player.touchX = 0;
    player.touchY = 0;
  }
}

function requestLock() {
  if (noLock) {
    document.body.classList.add('no-lock');
    return;
  }
  if (!canvas.requestPointerLock) {
    document.body.classList.add('no-lock');
    return;
  }
  try {
    const p = canvas.requestPointerLock();
    if (p && typeof p.catch === 'function') p.catch(() => document.body.classList.add('no-lock'));
  } catch {
    document.body.classList.add('no-lock');
  }
}

function startGame() {
  if (started) return;
  started = true;
  intro.classList.add('hidden');
  document.body.classList.add('started');
  setPaused(false);
  if (!isTouch) requestLock();
  audio.start().catch(() => {});
  setTimeout(() => {
    if (hint) hint.style.opacity = '0';
  }, 9000);
  setTimeout(() => {
    if (locationName) locationName.style.opacity = '0.55';
  }, 14000);
}

startBtn?.addEventListener('click', startGame);

resume?.addEventListener('click', (e) => {
  if (!started) return;
  e.preventDefault();
  setPaused(false);
  if (!isTouch) requestLock();
});

canvas.addEventListener('click', () => {
  if (!started || isTouch || paused) return;
  if (document.pointerLockElement !== canvas) requestLock();
});

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (locked) {
    document.body.classList.add('locked');
    document.body.classList.remove('no-lock');
    setPaused(false);
  } else if (started) {
    document.body.classList.remove('locked');
    document.body.classList.add('no-lock');
    setPaused(!noLock && !isTouch);
    if (!paused && hint) {
      hint.style.opacity = '1';
      setTimeout(() => { hint.style.opacity = '0'; }, 4200);
    }
  }
});

document.addEventListener('pointerlockerror', () => {
  document.body.classList.add('no-lock');
  document.body.classList.remove('locked');
  setPaused(false);
});

document.addEventListener('mousemove', (e) => {
  if (!started) return;
  const locked = document.pointerLockElement === canvas;
  if (!locked && !dragging) return;
  const sensitivity = 0.0021;
  yaw -= e.movementX * sensitivity;
  pitch -= e.movementY * sensitivity;
  pitch = Math.max(-1.42, Math.min(1.42, pitch));
});

window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyH') document.body.classList.toggle('hud-hidden');
  if (e.code === 'Escape' && document.pointerLockElement === canvas) document.exitPointerLock();
});

window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

/* touch look + virtual stick */

const isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) {
  document.body.classList.add('touch');
  const stick = document.getElementById('stick');
  const knob = stick?.querySelector('.stick-knob');
  let stickId = null;
  let stickCenter = { x: 0, y: 0 };

  const setStick = (dx, dy) => {
    const max = 42;
    const len = Math.hypot(dx, dy);
    const k = len > max ? max / len : 1;
    const px = dx * k;
    const py = dy * k;
    if (knob) knob.style.transform = `translate(${px}px, ${py}px)`;
    player.touchX = THREE.MathUtils.clamp(px / max, -1, 1);
    player.touchY = THREE.MathUtils.clamp(py / max, -1, 1);
    player.touching = Math.hypot(player.touchX, player.touchY) > 0.08;
  };

  stick?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stickId = e.pointerId;
    const rect = stick.getBoundingClientRect();
    stickCenter = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    try { stick.setPointerCapture(e.pointerId); } catch { /* synthetic or old pointer */ }
    setStick(e.clientX - stickCenter.x, e.clientY - stickCenter.y);
  });
  stick?.addEventListener('pointermove', (e) => {
    if (stickId !== e.pointerId) return;
    setStick(e.clientX - stickCenter.x, e.clientY - stickCenter.y);
  });
  const endStick = (e) => {
    if (stickId !== e.pointerId) return;
    stickId = null;
    player.touchX = 0;
    player.touchY = 0;
    player.touching = false;
    if (knob) knob.style.transform = 'translate(0px, 0px)';
  };
  stick?.addEventListener('pointerup', endStick);
  stick?.addEventListener('pointercancel', endStick);

  let lookId = null;
  let lastTouch = { x: 0, y: 0 };
  canvas.addEventListener('pointerdown', (e) => {
    if (!started || e.pointerType === 'mouse') return;
    if (e.target.closest('#stick')) return;
    lookId = e.pointerId;
    lastTouch = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (lookId !== e.pointerId || e.pointerType === 'mouse') return;
    const dx = e.clientX - lastTouch.x;
    const dy = e.clientY - lastTouch.y;
    lastTouch = { x: e.clientX, y: e.clientY };
    yaw -= dx * 0.0042;
    pitch -= dy * 0.0042;
    pitch = Math.max(-1.42, Math.min(1.42, pitch));
  });
  canvas.addEventListener('pointerup', (e) => {
    if (lookId === e.pointerId) lookId = null;
  });
} else {
  // desktop drag fallback when pointer lock is unavailable
  canvas.addEventListener('pointerdown', (e) => {
    if (!started || e.button !== 0) return;
    if (document.pointerLockElement === canvas) return;
    dragging = true;
    document.body.classList.add('dragging');
  });
  window.addEventListener('pointerup', () => {
    dragging = false;
    document.body.classList.remove('dragging');
  });
}

/* ------------------------------------------------------------------ */
/* Resize                                                             */
/* ------------------------------------------------------------------ */

function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
  renderer.setSize(w, h);
  composer.setSize(w, h);
  water.setSize(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
}
window.addEventListener('resize', onResize);

/* ------------------------------------------------------------------ */
/* Loop                                                              */
/* ------------------------------------------------------------------ */

player.floorY = floorAt(player.x, player.z);
player.camY = player.floorY + 1.64;

let lastZone = '';
let zoneCheck = 0;
let lastFrameTime = performance.now();

function animate(now = performance.now()) {
  requestAnimationFrame(animate);
  const dt = Math.min(Math.max((now - lastFrameTime) / 1000, 0), 0.05);
  lastFrameTime = now;
  elapsed += dt;
  frameCount++;

  updatePlayer(dt);
  updateAmbientRipples(dt);
  world.update(elapsed);
  water.update(elapsed, camera, world.sunDir);
  water.updateReflection();
  splash.update(dt);

  grade.uniforms.uTime.value = elapsed;
  if (usePost) composer.render();
  else renderer.render(scene, camera);

  // zone label
  zoneCheck += dt;
  if (zoneCheck > 0.4) {
    zoneCheck = 0;
    const zone = world.zoneAt(player.x, player.z);
    if (zone !== lastZone) {
      lastZone = zone;
      if (locationName) locationName.textContent = zone;
    }
  }

  if (frameCount === 2) {
    renderer.shadowMap.autoUpdate = false;
    loading?.classList.add('gone');
  }

}

animate();

// expose a few bits for debugging / screenshot checks
window.__poolrooms = {
  scene, camera, renderer, world, water, player, composer, bloom, grade, usePost,
  floorAt, floorHitAt, waterDepthAt, blockedAt,
  start: startGame,
  get yaw() { return yaw; },
  get pitch() { return pitch; },
  setView(y, p) { yaw = y; pitch = p; },
};
