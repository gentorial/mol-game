import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * Anime Film Screen-Space Post-Processing Pipeline:
 *  - Captures scene depth + normals cleanly into an offscreen target
 *  - Applies distance-faded Sobel Depth+Normal ink outlines (clean anime contours on
 *    curved Blender roofs, arches, trees, and statues — zero wireframe clutter!)
 *  - Adds subtle warm anime color grading & depth-based contact darkening
 */
export class AnimePostProcess {
  private readonly composer: EffectComposer;
  private readonly gBufferTarget: THREE.WebGLRenderTarget;
  private readonly normalMat = new THREE.MeshNormalMaterial();
  private readonly outlinePass: ShaderPass;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private gBufferScale = 0.65;
  private lastWidth: number;
  private lastHeight: number;
  private readonly gBufferExclude: THREE.Object3D[] = [];
  lastSceneDrawCalls = 0;
  lastSceneTriangles = 0;
  enabled = true;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.lastWidth = width;
    this.lastHeight = height;

    const dpr = renderer.getPixelRatio();
    const rtW = Math.max(1, Math.floor(width * dpr * this.gBufferScale));
    const rtH = Math.max(1, Math.floor(height * dpr * this.gBufferScale));

    // Single offscreen G-buffer captures BOTH scene normals (color) and linear depth (DepthTexture) in 1 pass!
    this.gBufferTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.gBufferTarget.depthTexture = new THREE.DepthTexture(rtW, rtH);
    this.gBufferTarget.depthTexture.type = THREE.UnsignedIntType;

    // Hardware 4x MSAA UnsignedByteType target in WebGL2 -> 2x faster VRAM/resolve than HalfFloat while eliminating edge shimmer!
    const msaaTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(width * dpr)),
      Math.max(1, Math.floor(height * dpr)),
      {
        type: THREE.UnsignedByteType,
        samples: renderer.capabilities.isWebGL2 ? 4 : 0,
      },
    );
    this.composer = new EffectComposer(renderer, msaaTarget);
    this.composer.setSize(width, height);
    this.composer.setPixelRatio(dpr);

    const renderPass = new RenderPass(scene, camera);
    this.composer.addPass(renderPass);

    this.outlinePass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: this.gBufferTarget.depthTexture },
        tNormal: { value: this.gBufferTarget.texture },
        uResolution: { value: new THREE.Vector2(rtW, rtH) },
        uCameraNear: { value: camera.near },
        uCameraFar: { value: camera.far },
        uInkColor: { value: new THREE.Color(0x2c364d) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        #include <packing>
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform sampler2D tNormal;
        uniform vec2 uResolution;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform vec3 uInkColor;
        varying vec2 vUv;

        float readLinearDepth(vec2 uv) {
          float fragCoordZ = texture2D(tDepth, uv).x;
          float viewZ = perspectiveDepthToViewZ(fragCoordZ, uCameraNear, uCameraFar);
          return -viewZ;
        }

        void main() {
          vec4 baseCol = texture2D(tDiffuse, vUv);
          vec2 texel = 1.0 / uResolution;

          // Fast 2-tap Shinkai luminous highlight bloom across bright clouds, sun & glistening water!
          vec3 b1 = texture2D(tDiffuse, vUv + vec2(texel.x * 2.5, texel.y * 2.5)).rgb;
          vec3 b2 = texture2D(tDiffuse, vUv - vec2(texel.x * 2.5, texel.y * 2.5)).rgb;
          vec3 bloomAvg = (b1 + b2) * 0.5;
          float bloomLuma = dot(bloomAvg, vec3(0.299, 0.587, 0.114));
          vec3 softGlow = max(bloomAvg - vec3(0.76), vec3(0.0)) * smoothstep(0.72, 1.08, bloomLuma) * 0.34;

          float dC = readLinearDepth(vUv);
          // Skip sky dome & distant horizon beyond aerial fade (still keeps soft Shinkai sun glow!)
          if (dC > 520.0) {
            gl_FragColor = vec4(baseCol.rgb + softGlow * 0.65, baseCol.a);
            return;
          }

          float dL = readLinearDepth(vUv + vec2(-texel.x, 0.0));
          float dR = readLinearDepth(vUv + vec2(texel.x, 0.0));
          float dT = readLinearDepth(vUv + vec2(0.0, texel.y));
          float dB = readLinearDepth(vUv + vec2(0.0, -texel.y));

          // Refined crisp anime silhouette depth contour (gentle on distant horizons -> clean & polished!)
          float depthDiff = abs(dL - dR) + abs(dT - dB);
          float depthEdge = smoothstep(0.065 * dC, 0.18 * dC, depthDiff);

          // Delicate near-field interior normal crease accent (fades rapidly by 78m to eliminate sub-pixel facade shimmer!)
          vec3 nL = texture2D(tNormal, vUv + vec2(-texel.x, 0.0)).xyz;
          vec3 nR = texture2D(tNormal, vUv + vec2(texel.x, 0.0)).xyz;
          vec3 nT = texture2D(tNormal, vUv + vec2(0.0, texel.y)).xyz;
          vec3 nB = texture2D(tNormal, vUv + vec2(0.0, -texel.y)).xyz;
          float normDiff = length(nL - nR) + length(nT - nB);
          float normFade = 1.0 - smoothstep(22.0, 78.0, dC);
          float normEdge = smoothstep(0.68, 1.15, normDiff) * normFade;

          float distFade = 1.0 - smoothstep(75.0, 220.0, dC);
          float edge = clamp(max(depthEdge * 0.58 * distFade, normEdge * 0.22), 0.0, 0.44);

          // Fast 4-Tap Screen-Space Contact AO reusing cross depth samples (zero extra depth texture fetches!)
          float occ = 0.0;
          float bias = max(0.10, dC * 0.005);
          float range = max(0.45, dC * 0.08);
          occ += smoothstep(bias, range, dC - dL) * step(dC - dL, range * 2.5);
          occ += smoothstep(bias, range, dC - dR) * step(dC - dR, range * 2.5);
          occ += smoothstep(bias, range, dC - dT) * step(dC - dT, range * 2.5);
          occ += smoothstep(bias, range, dC - dB) * step(dC - dB, range * 2.5);
          float ao = clamp((occ * 0.25) * 0.28, 0.0, 0.20) * (1.0 - smoothstep(40.0, 120.0, dC));

          // Cool anime shadow-tinted AO (never muddy grey!) + delicate colored ink contour + Shinkai glow!
          vec3 col = mix(baseCol.rgb, baseCol.rgb * vec3(0.76, 0.80, 0.90), ao);
          vec3 tintedInk = mix(uInkColor, baseCol.rgb * 0.42, 0.28);
          col = mix(col, tintedInk, edge);
          col += softGlow;

          // Subtle Makoto Shinkai anime filmic vibrancy boost (keeps sunlit colors lively & crisp!)
          float luma = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(vec3(luma), col, 1.07);
          gl_FragColor = vec4(col, baseCol.a);
        }
      `,
    });
    this.composer.addPass(this.outlinePass);
    this.composer.addPass(new OutputPass());
  }

  excludeFromGBuffer(obj: THREE.Object3D): void {
    if (!this.gBufferExclude.includes(obj)) this.gBufferExclude.push(obj);
  }

  setGBufferScale(scale: number): void {
    this.gBufferScale = Math.max(0.5, Math.min(1.0, scale));
    this.resize(this.lastWidth, this.lastHeight);
  }

  resize(width: number, height: number): void {
    this.lastWidth = width;
    this.lastHeight = height;
    const dpr = this.renderer.getPixelRatio();
    const rtW = Math.max(1, Math.floor(width * dpr * this.gBufferScale));
    const rtH = Math.max(1, Math.floor(height * dpr * this.gBufferScale));
    this.gBufferTarget.setSize(rtW, rtH);
    this.composer.setSize(width, height);
    this.composer.setPixelRatio(dpr);
    this.outlinePass.uniforms.uResolution.value.set(rtW, rtH);
  }

  render(updateShadows = false): void {
    if (!this.enabled) {
      if (updateShadows) this.renderer.shadowMap.needsUpdate = true;
      this.renderer.render(this.scene, this.camera);
      this.lastSceneDrawCalls = this.renderer.info.render.calls;
      this.lastSceneTriangles = this.renderer.info.render.triangles;
      return;
    }

    const prevBg = this.scene.background;
    const prevFog = this.scene.fog;

    // Keep depth-linearization uniforms strictly synced with camera near/far across all quality presets!
    this.outlinePass.uniforms.uCameraNear.value = this.camera.near;
    this.outlinePass.uniforms.uCameraFar.value = this.camera.far;

    // 1. Capture depth + smooth normals WITHOUT triggering shadow maps or rendering sky/clouds!
    const prevShadowNeeds = this.renderer.shadowMap.needsUpdate;
    this.renderer.shadowMap.needsUpdate = false;
    const prevVis = this.gBufferExclude.map((o) => {
      const v = o.visible;
      o.visible = false;
      return v;
    });

    this.scene.overrideMaterial = this.normalMat;
    this.scene.background = null;
    this.scene.fog = null;

    this.renderer.setRenderTarget(this.gBufferTarget);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    // Record honest scene draw calls & triangles before OutputPass resets info.render to 1!
    this.lastSceneDrawCalls = this.renderer.info.render.calls;
    this.lastSceneTriangles = this.renderer.info.render.triangles;

    this.scene.overrideMaterial = null;
    this.scene.background = prevBg;
    this.scene.fog = prevFog;
    for (let i = 0; i < this.gBufferExclude.length; i++) {
      this.gBufferExclude[i].visible = prevVis[i];
    }
    this.renderer.setRenderTarget(null);

    // 2. Refresh shadow map ONLY once right before the color pass (eliminates double shadow pass per frame!)
    this.renderer.shadowMap.needsUpdate = prevShadowNeeds || updateShadows;
    this.composer.render();
  }

  dispose(): void {
    this.gBufferTarget.dispose();
    this.normalMat.dispose();
    this.composer.dispose();
  }
}
