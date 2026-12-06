import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/**
 * Small, self-contained bloom.
 *
 * The stock UnrealBloomPass in this Three.js build renders black in software
 * WebGL (SwiftShader) because it additively blends several half-float targets.
 * This pass keeps the same idea but does a clean bright-pass -> separable blur
 * -> combine chain with NoBlending, so every step is a plain fullscreen quad.
 */
export class SoftBloomPass extends Pass {
  constructor({ strength = 0.32, threshold = 1.05, thresholdWidth = 0.45, radius = 1.15, resolution } = {}) {
    super();
    this.strength = strength;
    this.threshold = threshold;
    this.thresholdWidth = thresholdWidth;
    this.radius = radius;
    this.needsSwap = true;

    this.resolution = resolution ?? new THREE.Vector2(512, 512);

    const opts = {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    };

    this.rtBright = new THREE.WebGLRenderTarget(1, 1, opts);
    this.rtBlurH = new THREE.WebGLRenderTarget(1, 1, opts);
    this.rtBlurV = new THREE.WebGLRenderTarget(1, 1, opts);
    this.rtBright.texture.name = 'SoftBloom.bright';
    this.rtBlurH.texture.name = 'SoftBloom.blurH';
    this.rtBlurV.texture.name = 'SoftBloom.blurV';

    this.brightMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uThreshold: { value: threshold },
        uWidth: { value: thresholdWidth },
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
        uniform float uThreshold;
        uniform float uWidth;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          float l = max(max(c.r, c.g), c.b);
          float w = smoothstep(uThreshold, uThreshold + uWidth, l);
          gl_FragColor = vec4(min(c, vec3(24.0)) * w, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.blurMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uDirection: { value: new THREE.Vector2(1, 0) },
        uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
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
        uniform vec2 uDirection;
        uniform vec2 uTexel;
        varying vec2 vUv;

        void main() {
          vec2 step = uDirection * uTexel;
          vec3 c = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
          c += texture2D(tDiffuse, vUv + step * 1.3846153846).rgb * 0.3162162162;
          c += texture2D(tDiffuse, vUv - step * 1.3846153846).rgb * 0.3162162162;
          c += texture2D(tDiffuse, vUv + step * 3.2307692308).rgb * 0.0702702703;
          c += texture2D(tDiffuse, vUv - step * 3.2307692308).rgb * 0.0702702703;
          gl_FragColor = vec4(c, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.combineMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        uStrength: { value: strength },
        uTint: { value: new THREE.Color(1.0, 0.97, 0.89) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene;
        uniform sampler2D tBloom;
        uniform float uStrength;
        uniform vec3 uTint;
        varying vec2 vUv;

        void main() {
          vec3 scene = texture2D(tScene, vUv).rgb;
          vec3 bloom = texture2D(tBloom, vUv).rgb;
          bloom = min(bloom, vec3(12.0)) * uStrength * uTint;
          gl_FragColor = vec4(scene + bloom, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this._quad = new FullScreenQuad(this.brightMaterial);
    this.setSize(this.resolution.x, this.resolution.y);
  }

  setSize(width, height) {
    const w = Math.max(64, Math.round(width * 0.25));
    const h = Math.max(64, Math.round(height * 0.25));
    this.rtBright.setSize(w, h);
    this.rtBlurH.setSize(w, h);
    this.rtBlurV.setSize(w, h);
    this.blurMaterial.uniforms.uTexel.value.set(1 / w, 1 / h);
  }

  render(renderer, writeBuffer, readBuffer) {
    const quad = this._quad;

    quad.material = this.brightMaterial;
    this.brightMaterial.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.rtBright);
    renderer.clear();
    quad.render(renderer);

    quad.material = this.blurMaterial;
    this.blurMaterial.uniforms.tDiffuse.value = this.rtBright.texture;
    this.blurMaterial.uniforms.uDirection.value.set(1, 0);
    renderer.setRenderTarget(this.rtBlurH);
    renderer.clear();
    quad.render(renderer);

    this.blurMaterial.uniforms.tDiffuse.value = this.rtBlurH.texture;
    this.blurMaterial.uniforms.uDirection.value.set(0, 1);
    renderer.setRenderTarget(this.rtBlurV);
    renderer.clear();
    quad.render(renderer);

    quad.material = this.combineMaterial;
    this.combineMaterial.uniforms.tScene.value = readBuffer.texture;
    this.combineMaterial.uniforms.tBloom.value = this.rtBlurV.texture;
    this.combineMaterial.uniforms.uStrength.value = this.strength;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    renderer.clear();
    quad.render(renderer);
  }

  dispose() {
    this.rtBright.dispose();
    this.rtBlurH.dispose();
    this.rtBlurV.dispose();
    this.brightMaterial.dispose();
    this.blurMaterial.dispose();
    this.combineMaterial.dispose();
    this._quad.dispose();
  }
}
