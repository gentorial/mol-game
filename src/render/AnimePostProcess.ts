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
  private gBufferScale = 0.75;
  private lastWidth: number;
  private lastHeight: number;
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

    this.composer = new EffectComposer(renderer);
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

          // Subtle Shinkai luminous highlight bloom across bright clouds, sun & glistening water!
          vec3 b1 = texture2D(tDiffuse, vUv + vec2(texel.x * 2.5, 0.0)).rgb;
          vec3 b2 = texture2D(tDiffuse, vUv + vec2(-texel.x * 2.5, 0.0)).rgb;
          vec3 b3 = texture2D(tDiffuse, vUv + vec2(0.0, texel.y * 2.5)).rgb;
          vec3 b4 = texture2D(tDiffuse, vUv + vec2(0.0, -texel.y * 2.5)).rgb;
          vec3 bloomAvg = (b1 + b2 + b3 + b4) * 0.25;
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
          float depthEdge = smoothstep(0.055 * dC, 0.15 * dC, depthDiff);

          // Delicate interior normal crease accent (keeps architectural lines clean without heavy black clutter!)
          vec3 nL = texture2D(tNormal, vUv + vec2(-texel.x, 0.0)).xyz;
          vec3 nR = texture2D(tNormal, vUv + vec2(texel.x, 0.0)).xyz;
          vec3 nT = texture2D(tNormal, vUv + vec2(0.0, texel.y)).xyz;
          vec3 nB = texture2D(tNormal, vUv + vec2(0.0, -texel.y)).xyz;
          float normDiff = length(nL - nR) + length(nT - nB);
          float normEdge = smoothstep(0.50, 0.92, normDiff);

          float distFade = 1.0 - smoothstep(85.0, 265.0, dC);
          float edge = clamp(max(depthEdge * 0.62, normEdge * 0.24) * distFade, 0.0, 0.48);

          // 8-Tap Screen-Space Contact AO (grounds buildings, columns, curbs, furniture & membranes crisply!)
          float aoRadius = clamp(3.2 * (18.0 / max(dC, 4.0)), 1.5, 5.5);
          float d1 = readLinearDepth(vUv + texel * vec2(aoRadius, aoRadius));
          float d2 = readLinearDepth(vUv + texel * vec2(-aoRadius, aoRadius));
          float d3 = readLinearDepth(vUv + texel * vec2(aoRadius, -aoRadius));
          float d4 = readLinearDepth(vUv + texel * vec2(-aoRadius, -aoRadius));
          float occ = 0.0;
          float range = max(0.35, dC * 0.08);
          occ += smoothstep(0.02, range, dC - dL) * step(dC - dL, range * 2.5);
          occ += smoothstep(0.02, range, dC - dR) * step(dC - dR, range * 2.5);
          occ += smoothstep(0.02, range, dC - dT) * step(dC - dT, range * 2.5);
          occ += smoothstep(0.02, range, dC - dB) * step(dC - dB, range * 2.5);
          occ += smoothstep(0.04, range * 1.4, dC - d1) * step(dC - d1, range * 3.0);
          occ += smoothstep(0.04, range * 1.4, dC - d2) * step(dC - d2, range * 3.0);
          occ += smoothstep(0.04, range * 1.4, dC - d3) * step(dC - d3, range * 3.0);
          occ += smoothstep(0.04, range * 1.4, dC - d4) * step(dC - d4, range * 3.0);
          float ao = clamp((occ / 8.0) * 0.34, 0.0, 0.24) * (1.0 - smoothstep(45.0, 145.0, dC));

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

  render(): void {
    if (!this.enabled) {
      this.renderer.render(this.scene, this.camera);
      this.lastSceneDrawCalls = this.renderer.info.render.calls;
      this.lastSceneTriangles = this.renderer.info.render.triangles;
      return;
    }

    const prevBg = this.scene.background;
    const prevFog = this.scene.fog;

    // 1. Capture depth + smooth normals in ONE lightweight override pass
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
    this.renderer.setRenderTarget(null);

    // 2. Render full anime cel-shaded color + Sobel Depth/Normal Ink Outline + ACESFilmic Output
    this.composer.render();
  }

  dispose(): void {
    this.gBufferTarget.dispose();
    this.normalMat.dispose();
    this.composer.dispose();
  }
}
