import * as THREE from 'three';

export class SplashParticles {
  constructor(scene, sprite) {
    this.max = 180;
    this.count = 0;
    this.pos = new Float32Array(this.max * 3);
    this.vel = new Float32Array(this.max * 3);
    this.life = new Float32Array(this.max);
    this.maxLife = new Float32Array(this.max);
    this.baseSize = new Float32Array(this.max);
    this.alpha = new Float32Array(this.max);
    this.sizeAttr = new Float32Array(this.max);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizeAttr, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);

    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: sprite } },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (300.0 / max(0.1, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying float vAlpha;
        void main() {
          vec4 t = texture2D(uMap, gl_PointCoord);
          if (t.a < 0.02) discard;
          gl_FragColor = vec4(vec3(0.93, 0.98, 0.96), t.a * vAlpha * 0.9);
        }
      `,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.geometry = geo;
    scene.add(this.points);
  }

  spawn(x, y, z, power = 1, count = 26) {
    for (let n = 0; n < count; n++) {
      let i = this.count;
      if (i >= this.max) {
        // recycle oldest-ish slot
        i = (this.recycle = ((this.recycle ?? 0) + 1) % this.max);
      } else {
        this.count++;
      }
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.7 * power;
      const up = (0.9 + Math.random() * 2.3) * power;
      this.pos[i * 3] = x + Math.cos(a) * 0.18 * power;
      this.pos[i * 3 + 1] = y + 0.02;
      this.pos[i * 3 + 2] = z + Math.sin(a) * 0.18 * power;
      this.vel[i * 3] = Math.cos(a) * r;
      this.vel[i * 3 + 1] = up;
      this.vel[i * 3 + 2] = Math.sin(a) * r;
      this.maxLife[i] = 0.45 + Math.random() * 0.75;
      this.life[i] = this.maxLife[i];
      this.baseSize[i] = 0.022 + Math.random() * 0.05;
    }
  }

  update(dt) {
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        this.sizeAttr[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const t = Math.max(this.life[i], 0) / this.maxLife[i];
      this.vel[i * 3 + 1] -= 9.2 * dt;
      const drag = 1 - dt * 0.8;
      this.vel[i * 3] *= drag;
      this.vel[i * 3 + 2] *= drag;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.alpha[i] = Math.min(1, t * 1.9) * 0.85;
      this.sizeAttr[i] = this.baseSize[i] * (0.6 + 0.6 * t);
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
    this.geometry.setDrawRange(0, this.count);
  }
}
