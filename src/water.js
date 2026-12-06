import * as THREE from 'three';

/**
 * Planar water for a single shared water level.
 * - half-resolution mirrored scene render for real reflections
 * - procedural normal detail + caustics + fake refraction in one shader
 * - up to 8 interactive ripple rings driven from JS
 */
export class PoolWater {
  constructor({ scene, renderer, camera, normalMap, regions, level, size = [70, 46], center = [0, -8], sunPatches = [] }) {
    this.scene = scene;
    this.renderer = renderer;
    this.camera = camera;
    this.level = level;
    this.time = 0;
    this.frame = 0;
    this.cursor = 0;
    this.regions = regions;

    this.ripples = Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -100, 0));

    const regionUniform = regions.map((r) => new THREE.Vector4(r.minX, r.minZ, r.maxX, r.maxZ));
    while (regionUniform.length < 4) regionUniform.push(new THREE.Vector4(999, 999, 1000, 1000));
    const depths = regions.map((r) => r.depth ?? 0.6);
    while (depths.length < 4) depths.push(0.0);

    const patchUniform = sunPatches.slice(0, 8).map((r) => new THREE.Vector4(r.minX, r.minZ, r.maxX, r.maxZ));
    while (patchUniform.length < 8) patchUniform.push(new THREE.Vector4(1, 1, 0, 0));
    const patchY = sunPatches.slice(0, 8).map((r) => r.y);
    while (patchY.length < 8) patchY.push(0);

    this.uniforms = {
      uTime: { value: 0 },
      uReflection: { value: null },
      uTextureMatrix: { value: new THREE.Matrix4() },
      uNormalMap: { value: normalMap },
      uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
      uSunColor: { value: new THREE.Color(1.0, 0.92, 0.78) },
      uCameraPos: { value: new THREE.Vector3() },
      uFogColor: { value: new THREE.Color(0xd7e4df) },
      uFogDensity: { value: 0.0125 },
      uRipples: { value: this.ripples },
      uWaterRegions: { value: regionUniform },
      uWaterDepths: { value: depths },
      uSunPatches: { value: patchUniform },
      uSunPatchY: { value: patchY },
    };

    const geometry = new THREE.PlaneGeometry(size[0], size[1], 110, 76);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(center[0], level, center[1]);

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: false,
      side: THREE.FrontSide,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform vec4 uRipples[8];
        uniform mat4 uTextureMatrix;

        varying vec3 vWorldPos;
        varying vec4 vReflect;

        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);

          float h = 0.0;
          for (int i = 0; i < 8; i++) {
            vec4 r = uRipples[i];
            float age = uTime - r.z;
            if (r.w > 0.001 && age > 0.0 && age < 7.0) {
              float d = distance(world.xz, r.xy);
              float front = age * 2.1;
              float band = exp(-pow((d - front) * 2.8, 2.0));
              float decay = exp(-age * 1.25);
              h += sin((d - front) * 17.0) * 0.030 * r.w * band * decay;
            }
          }
          // broad slow swell
          h += sin(world.x * 1.15 + uTime * 0.75) * 0.0045;
          h += sin(world.z * 1.45 - uTime * 0.55 + 1.4) * 0.004;
          world.y += h;

          vWorldPos = world.xyz;
          vReflect = uTextureMatrix * world;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;

        uniform float uTime;
        uniform sampler2D uReflection;
        uniform sampler2D uNormalMap;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uCameraPos;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform vec4 uRipples[8];
        uniform vec4 uWaterRegions[4];
        uniform float uWaterDepths[4];
        uniform vec4 uSunPatches[8];
        uniform float uSunPatchY[8];

        varying vec3 vWorldPos;
        varying vec4 vReflect;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        vec3 poolFloorColor(vec2 q, float depth) {
          vec2 tileUV = q * 5.0;
          vec2 cell = floor(tileUV);
          vec2 f = fract(tileUV);
          float groutMask =
            smoothstep(0.0, 0.06, f.x) * smoothstep(0.0, 0.06, 1.0 - f.x) *
            smoothstep(0.0, 0.06, f.y) * smoothstep(0.0, 0.06, 1.0 - f.y);
          float tileVar = hash21(cell);
          vec3 tileCol = mix(vec3(0.72, 0.90, 0.85), vec3(0.40, 0.62, 0.60), tileVar * 0.7);
          tileCol *= mix(0.68, 1.0, groutMask);
          tileCol *= 0.82 + 0.18 * smoothstep(0.0, 1.6, depth);
          return tileCol;
        }

        // cheap animated caustic web
        float caustic(vec2 uv, float t) {
          vec2 p = mod(uv * 6.2831853, 6.2831853) - 250.0;
          vec2 i = p;
          float c = 1.0;
          float inten = 0.0045;
          for (int n = 0; n < 3; n++) {
            float tt = t * (1.0 - (3.5 / float(n + 1)));
            i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
            c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
          }
          c /= 3.0;
          c = 1.17 - pow(c, 1.4);
          return pow(abs(c), 7.0);
        }

        void main() {
          float depth = -1.0;
          float edge = 1e5;
          for (int i = 0; i < 4; i++) {
            vec4 r = uWaterRegions[i];
            if (vWorldPos.x > r.x && vWorldPos.x < r.z && vWorldPos.z > r.y && vWorldPos.z < r.w) {
              depth = uWaterDepths[i];
              edge = min(min(vWorldPos.x - r.x, r.z - vWorldPos.x),
                         min(vWorldPos.z - r.y, r.w - vWorldPos.z));
            }
          }
          if (depth < 0.0) discard;

          vec2 p = vWorldPos.xz;

          // sunlight patches: project the point up the sun ray to the ceiling openings
          float sunlit = 0.0;
          vec3 L = normalize(uSunDir);
          if (L.y > 0.04) {
            for (int i = 0; i < 8; i++) {
              vec4 r = uSunPatches[i];
              if (r.z > r.x && r.w > r.y) {
                float t = (uSunPatchY[i] - vWorldPos.y) / L.y;
                vec2 sky = p + L.xz * t;
                float inX = smoothstep(r.x - 0.18, r.x + 0.18, sky.x) * smoothstep(r.z + 0.18, r.z - 0.18, sky.x);
                float inZ = smoothstep(r.y - 0.18, r.y + 0.18, sky.y) * smoothstep(r.w + 0.18, r.w - 0.18, sky.y);
                sunlit = max(sunlit, inX * inZ);
              }
            }
          }

          // ---- waves & normals -------------------------------------
          vec3 nA = texture2D(uNormalMap, p * 0.085 + vec2(uTime * 0.0042, uTime * 0.0030)).xyz * 2.0 - 1.0;
          vec3 nB = texture2D(uNormalMap, p * 0.225 + vec2(-uTime * 0.0070, uTime * 0.0055)).xyz * 2.0 - 1.0;
          vec3 nC = texture2D(uNormalMap, p * 0.58 + vec2(uTime * 0.0125, -uTime * 0.0090)).xyz * 2.0 - 1.0;

          vec2 slope = nA.xy * 0.62 + nB.xy * 0.33 + nC.xy * 0.13;
          float rippleCrest = 0.0;
          float rippleRing = 0.0;

          for (int i = 0; i < 8; i++) {
            vec4 r = uRipples[i];
            float age = uTime - r.z;
            if (r.w > 0.001 && age > 0.0 && age < 7.0) {
              vec2 delta = p - r.xy;
              float d = length(delta) + 1e-4;
              float front = age * 2.1;
              float band = exp(-pow((d - front) * 2.8, 2.0));
              float env = exp(-age * 1.25) * r.w * band;
              float phase = (d - front) * 17.0;
              slope += (delta / d) * cos(phase) * env * 1.25;
              rippleCrest += env * (0.5 + 0.5 * sin(phase));
              rippleRing += exp(-pow((d - front) * 5.0, 2.0)) * exp(-age * 1.35) * r.w;
            }
          }

          float slopeLen = length(slope);
          slope *= 0.46 / (1.0 + slopeLen * 0.55);
          vec3 N = normalize(vec3(slope.x, 1.0, slope.y));

          vec3 V = normalize(uCameraPos - vWorldPos);
          float fres = 0.07 + 0.93 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
          fres = clamp(fres, 0.0, 0.94);
          fres = mix(fres, min(1.0, fres * 1.18), sunlit * 0.4);

          // ---- reflection -------------------------------------------
          vec2 ruv = vReflect.xy / vReflect.w;
          vec2 distort = N.xz * 0.026;
          vec3 refl;
          refl.r = texture2D(uReflection, ruv + distort + N.xz * 0.0025).r;
          refl.g = texture2D(uReflection, ruv + distort).g;
          refl.b = texture2D(uReflection, ruv + distort - N.xz * 0.0025).b;

          // ---- fake refraction / pool tiles --------------------------
          vec2 warp = vec2(
            sin(p.y * 0.82 + uTime * 0.33) * 0.022,
            cos(p.x * 0.74 - uTime * 0.29) * 0.022
          );
          vec2 refr = p + N.xz * (0.18 + depth * 0.34) + warp;
          vec3 tileA = poolFloorColor(refr, depth);
          vec3 tileB = poolFloorColor(refr + N.xz * 0.10 + vec2(0.014, -0.011), depth);
          vec3 tileCol = mix(tileA, tileB, 0.42);

          float ca = min(caustic(refr * 2.9, uTime * 0.5), 8.0);
          float ca2 = min(caustic(refr * 1.7 + 8.3, uTime * 0.36 + 1.7), 8.0);
          vec3 causticCol = vec3(0.62, 0.94, 0.86) * (ca * 0.58 + ca2 * 0.34);
          causticCol *= 0.55 + 1.35 * sunlit;

          float absorb = 1.0 - exp(-depth * 2.15);
          vec3 shallow = tileCol * vec3(0.82, 1.0, 0.96) + causticCol * 0.34;
          shallow = mix(shallow, vec3(0.14, 0.40, 0.40), 0.18);
          shallow += vec3(0.12, 0.16, 0.13) * sunlit;
          vec3 deep = mix(vec3(0.012, 0.085, 0.095), vec3(0.03, 0.20, 0.21), clamp(depth * 0.16, 0.0, 1.0));
          vec3 base = mix(shallow, deep, clamp(absorb * 1.02, 0.0, 0.94));

          // wet foam line at pool edges
          float foam = smoothstep(0.13, 0.0, edge) * (0.55 + 0.45 * sin(uTime * 1.3 + p.x * 4.0 + p.y * 3.0));
          base += vec3(0.62, 0.74, 0.70) * max(foam, 0.0) * 0.07;

          vec3 reflTint = mix(vec3(0.42, 0.60, 0.60), vec3(0.64, 0.78, 0.73), sunlit);
          vec3 color = mix(base, refl * reflTint, fres);
          color += vec3(0.60, 0.85, 0.80) * rippleCrest * 0.075;
          color += vec3(0.72, 0.92, 0.86) * rippleRing * 0.16;
          color += uSunColor * sunlit * 0.06;

          // ---- sun glitter -------------------------------------------
          vec3 H = normalize(L + V);
          float ndh = max(dot(N, H), 0.0);
          float sparkleMask = texture2D(uNormalMap, p * 1.9 + vec2(uTime * 0.02, -uTime * 0.015)).x;
          float spec = pow(ndh, 650.0) * 2.8 + pow(ndh, 90.0) * 0.24;
          spec *= 1.0 + smoothstep(0.55, 0.92, sparkleMask) * 4.0;
          spec *= 0.55 + 2.2 * sunlit;
          color += uSunColor * spec;

          // ---- fog ----------------------------------------------------
          float d = length(uCameraPos - vWorldPos);
          float fog = 1.0 - exp(-uFogDensity * uFogDensity * d * d);
          color = mix(color, uFogColor, clamp(fog, 0.0, 0.95));

          gl_FragColor = vec4(min(color, vec3(40.0)), 1.0);
        }
      `,
    });

    this.material = material;
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'water';
    this.mesh.matrixAutoUpdate = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);

    this.uniforms.uSunDir.value.set(0.52, 0.74, 0.42).normalize();

    const rtSize = new THREE.Vector2(512, 320);
    this.renderTarget = new THREE.WebGLRenderTarget(rtSize.x, rtSize.y, {
      type: THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.uniforms.uReflection.value = this.renderTarget.texture;

    this.virtualCamera = new THREE.PerspectiveCamera();
    this.textureMatrix = new THREE.Matrix4();
    this._normal = new THREE.Vector3(0, 1, 0);
    this._planePoint = new THREE.Vector3(0, level, 0);
    this._clipPlane = new THREE.Vector4();
    this._q = new THREE.Vector4();
    this._view = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._lookAt = new THREE.Vector3();
    this._rotation = new THREE.Matrix4();
    this._cameraPos = new THREE.Vector3();
  }

  setSize(width, height) {
    const w = Math.max(320, Math.round(width * 0.5));
    const h = Math.max(200, Math.round(height * 0.5));
    this.renderTarget.setSize(w, h);
  }

  addRipple(x, z, strength = 0.8) {
    const r = this.ripples[this.cursor % this.ripples.length];
    this.cursor++;
    r.set(x, z, this.time, strength);
  }

  update(elapsed, camera, sunDir) {
    this.time = elapsed;
    this.uniforms.uTime.value = elapsed;
    this.uniforms.uCameraPos.value.copy(camera.position);
    if (sunDir) this.uniforms.uSunDir.value.copy(sunDir).normalize();
    this.uniforms.uFogColor.value.copy(this.scene.fog?.color ?? new THREE.Color(0xd7e4df));
    this.uniforms.uFogDensity.value = this.scene.fog?.density ?? 0.0125;
  }

  updateReflection() {
    // update at half rate; the ripples hide any temporal lag
    this.frame++;
    if (this.frame % 2 !== 0) return;

    const camera = this.camera;
    const renderer = this.renderer;

    camera.updateMatrixWorld();
    this._cameraPos.setFromMatrixPosition(camera.matrixWorld);
    if (this._cameraPos.y <= this.level + 0.02) return;

    const normal = this._normal;
    const planePoint = this._planePoint;

    // mirrored camera position
    this._view.subVectors(planePoint, this._cameraPos);
    this._view.reflect(normal).negate().add(planePoint);

    this._rotation.extractRotation(camera.matrixWorld);
    this._lookAt.set(0, 0, -1).applyMatrix4(this._rotation).add(this._cameraPos);
    this._target.subVectors(planePoint, this._lookAt).reflect(normal).negate().add(planePoint);

    const virtualCamera = this.virtualCamera;
    virtualCamera.position.copy(this._view);
    virtualCamera.up.set(0, 1, 0).applyMatrix4(this._rotation).reflect(normal);
    virtualCamera.lookAt(this._target);
    virtualCamera.far = camera.far;
    virtualCamera.near = camera.near;
    virtualCamera.updateMatrixWorld();
    virtualCamera.projectionMatrix.copy(camera.projectionMatrix);
    virtualCamera.projectionMatrixInverse.copy(virtualCamera.projectionMatrix).invert();

    // world-space texture matrix
    this.textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    this.textureMatrix.multiply(virtualCamera.projectionMatrix);
    this.textureMatrix.multiply(virtualCamera.matrixWorldInverse);
    this.uniforms.uTextureMatrix.value.copy(this.textureMatrix);

    // oblique near plane so nothing below the waterline leaks into the mirror
    const reflectorPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, planePoint);
    reflectorPlane.applyMatrix4(virtualCamera.matrixWorldInverse);
    const clipPlane = this._clipPlane;
    clipPlane.set(reflectorPlane.normal.x, reflectorPlane.normal.y, reflectorPlane.normal.z, reflectorPlane.constant);

    const projectionMatrix = virtualCamera.projectionMatrix;
    const q = this._q;
    q.x = (Math.sign(clipPlane.x) + projectionMatrix.elements[8]) / projectionMatrix.elements[0];
    q.y = (Math.sign(clipPlane.y) + projectionMatrix.elements[9]) / projectionMatrix.elements[5];
    q.z = -1.0;
    q.w = (1.0 + projectionMatrix.elements[10]) / projectionMatrix.elements[14];
    clipPlane.multiplyScalar(2.0 / clipPlane.dot(q));
    projectionMatrix.elements[2] = clipPlane.x;
    projectionMatrix.elements[6] = clipPlane.y;
    projectionMatrix.elements[10] = clipPlane.z + 1.0 - 0.003;
    projectionMatrix.elements[14] = clipPlane.w;

    const currentTarget = renderer.getRenderTarget();
    const currentXr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    this.mesh.visible = false;

    renderer.setRenderTarget(this.renderTarget);
    renderer.state.buffers.depth.setMask(true);
    if (renderer.autoClear === false) renderer.clear();
    renderer.render(this.scene, virtualCamera);

    this.mesh.visible = true;
    renderer.setRenderTarget(currentTarget);
    renderer.xr.enabled = currentXr;
  }
}
