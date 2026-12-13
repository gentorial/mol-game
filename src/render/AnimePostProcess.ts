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
        uInkColor: { value: new THREE.Color(0x232938) },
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

          float dC = readLinearDepth(vUv);
          // Skip sky dome, Sun Membrane & distant horizon beyond aerial fade
          if (dC > 520.0) {
            gl_FragColor = baseCol;
            return;
          }

          float dL = readLinearDepth(vUv + vec2(-texel.x, 0.0));
          float dR = readLinearDepth(vUv + vec2(texel.x, 0.0));
          float dT = readLinearDepth(vUv + vec2(0.0, texel.y));
          float dB = readLinearDepth(vUv + vec2(0.0, -texel.y));

          // Depth discontinuity edge (scaled smoothly by distance so distant horizons don't turn black)
          float depthDiff = abs(dL - dR) + abs(dT - dB);
          float depthEdge = smoothstep(0.045 * dC, 0.14 * dC, depthDiff);

          // Normal discontinuity edge (crisp creases on eaves, stairs, desks, arches!)
          vec3 nL = texture2D(tNormal, vUv + vec2(-texel.x, 0.0)).xyz;
          vec3 nR = texture2D(tNormal, vUv + vec2(texel.x, 0.0)).xyz;
          vec3 nT = texture2D(tNormal, vUv + vec2(0.0, texel.y)).xyz;
          vec3 nB = texture2D(tNormal, vUv + vec2(0.0, -texel.y)).xyz;
          float normDiff = length(nL - nR) + length(nT - nB);
          float normEdge = smoothstep(0.42, 0.85, normDiff);

          // Fade ink smoothly with distance for soft anime aerial perspective
          float distFade = 1.0 - smoothstep(130.0, 420.0, dC);
          float edge = clamp(max(depthEdge * 0.9, normEdge * 0.55) * distFade, 0.0, 0.82);

          // Subtle depth-based crevice AO darkening where walls meet floors/furniture
          float avgD = 0.25 * (dL + dR + dT + dB);
          float ao = clamp((avgD - dC) * 0.45, 0.0, 0.14) * (1.0 - smoothstep(40.0, 120.0, dC));

          vec3 col = baseCol.rgb * (1.0 - ao);
          col = mix(col, uInkColor, edge);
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
