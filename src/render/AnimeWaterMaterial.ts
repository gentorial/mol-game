import * as THREE from 'three';

/**
 * Makoto Shinkai / Studio Ghibli Stylized Anime Water Shader.
 * Features live dual-layer rippling surface highlights, Fresnel sky reflection,
 * sparkling sun specular glints, and crisp animated shoreline foam bands —
 * all in a single lightweight GLSL shader (0 extra draw calls!).
 */
export function createAnimeWaterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: false,
    side: THREE.DoubleSide,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.28).normalize() },
      uSunColor: { value: new THREE.Color(0xfff6dc) },
      uDeepColor: { value: new THREE.Color(0x2878a8) },
      uShallowColor: { value: new THREE.Color(0x5ec2e2) },
      uSkyReflect: { value: new THREE.Color(0xd2eeff) },
      uFogColor: { value: new THREE.Color(0xd8eeff) },
      uFogNear: { value: 320.0 },
      uFogFar: { value: 1750.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyReflect;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float t = uTime;

        // Dual-octave drifting anime water caustics & gentle breeze ripples
        float w1 = vnoise(p * 0.24 + vec2(t * 0.34, t * 0.21));
        float w2 = vnoise(p * 0.58 - vec2(t * 0.27, -t * 0.38));
        float w3 = vnoise(p * 1.45 + vec2(t * 0.62, -t * 0.44));
        float ripple = w1 * 0.50 + w2 * 0.34 + w3 * 0.16;

        // Stylized anime cel water-band modulation (crisp Shinkai caustic lines!)
        float causticBand = smoothstep(0.56, 0.72, ripple);
        vec3 baseCol = mix(uDeepColor, uShallowColor, 0.45 + 0.45 * smoothstep(0.28, 0.75, w1));
        baseCol = mix(baseCol, vec3(0.84, 0.97, 1.0), causticBand * 0.22);

        // Perturbed normal for grazing Fresnel sky reflection & sparkling anime sun glints!
        vec3 N = normalize(vec3((w2 - 0.5) * 0.22, 1.0, (w3 - 0.5) * 0.22));
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 3.0);

        vec3 col = mix(baseCol, uSkyReflect, clamp(fresnel * 0.72 + 0.08, 0.0, 0.78));

        // Crisp stylized sparkling anime sun glints dancing across wave crests
        vec3 H = normalize(normalize(uSunDir) + V);
        float spec = pow(max(dot(N, H), 0.0), 72.0);
        float sparkle = smoothstep(0.42, 0.66, spec * (0.65 + 0.75 * w3));
        col += uSunColor * (spec * 0.45 + sparkle * 0.92);

        // Subtle crisp white anime wave-crest shimmer lines
        float crest = smoothstep(0.76, 0.86, w2 * 0.55 + w3 * 0.45);
        col = mix(col, vec3(0.95, 0.99, 1.0), crest * 0.32);

        // Seamless distance fog integration
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = smoothstep(uFogNear, uFogFar, dist);
        col = mix(col, uFogColor, fogFactor);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}
