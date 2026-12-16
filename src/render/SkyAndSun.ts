import * as THREE from 'three';

/**
 * Stylized Anime Sky + Giant Glowing Sun Membrane (太阳膜).
 * Moves east -> west along a solar arc; posture slowly animates worship
 * from sunrise (抬头) to sunset (完成膜拜), matching 《膜游戏想法》.
 */
export class SkyAndSun {
  readonly group = new THREE.Group();
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly skyDome: THREE.Mesh;
  private readonly sunMembrane: THREE.Group;
  private readonly sunBodyPivot: THREE.Group;
  private sunHandLeft: THREE.Object3D | null = null;
  private sunHandRight: THREE.Object3D | null = null;
  private sunUsingOrbModel = false;
  private sunWaveClock = 0;
  private readonly sunOutlineMat: THREE.LineBasicMaterial;
  private readonly sunGlowMat: THREE.MeshBasicMaterial;
  private readonly cloudGroup = new THREE.Group();
  private readonly cloudMat: THREE.ShaderMaterial;
  private readonly scene: THREE.Scene;
  private shadowRes = 1024;
  private lastQuantAngle = -999;
  shadowNeedsRefresh = true;
  readonly sunDir = new THREE.Vector3(0.55, 0.72, 0.28).normalize();
  readonly horizonColor = new THREE.Color(0xeef6ff);

  /** Minutes from midnight (e.g., 510 = 08:30, 1110 = 18:30). */
  timeMinutes = 9 * 60 + 20;
  readonly sunriseMin = 6 * 60;
  readonly sunsetMin = 18 * 60 + 30;
  timePaused = false;
  timeScale = 1.2; // game minutes per real second

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.group.name = 'sky-and-sun';

    // Shinkai-inspired anime sky dome with zenith gradient + warm solar Mie scattering glow!
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x4b99eb) },
        uMid: { value: new THREE.Color(0xa6d8ff) },
        uHorizon: { value: new THREE.Color(0xf0f7ff) },
        uSunDir: { value: this.sunDir.clone() },
        uSunGlow: { value: new THREE.Color(0xfff1c9) },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunGlow;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, h));
          col = mix(col, uTop, smoothstep(0.20, 0.82, h));
          // Soft Shinkai solar Mie atmospheric scattering halo around the Sun Membrane!
          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          float wideGlow = pow(sunDot, 5.0) * 0.26;
          float coreGlow = pow(sunDot, 42.0) * 0.42;
          col = mix(col, uSunGlow, clamp(wideGlow + coreGlow, 0.0, 0.65));
          // Crisp bright luminous horizon haze band
          float horizBand = pow(1.0 - h, 6.0) * 0.24;
          col = mix(col, mix(uHorizon, uSunGlow, 0.28), horizBand);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(820, 28, 20), this.skyMat);
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -1000;
    this.group.add(this.skyDome);

    // Crisp High-Resolution Directional Sun Light + Balanced Sky/Ground Anime Bounce
    this.sunLight = new THREE.DirectionalLight(0xfff7e6, 1.52);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.shadowRes, this.shadowRes);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 560;
    const d = 124; // Crisp shadow frustum; texel-snapped each frame to eliminate shadow swimming!
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.095;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    // Rich azure sky zenith bounce + warm sunlit limestone ground bounce (vivid Shinkai contrast!)
    this.hemiLight = new THREE.HemisphereLight(0xcbe8ff, 0xddd4c2, 0.96);
    this.group.add(this.hemiLight);

    // Giant Glowing Sun Membrane (太阳膜):
    // 3D stylized membrane silhouette that bows in worship as the sun travels east -> west
    this.sunMembrane = new THREE.Group();
    this.sunBodyPivot = new THREE.Group();
    this.sunMembrane.add(this.sunBodyPivot);

    this.sunGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffe596,
      transparent: true,
      opacity: 0.92,
      fog: false,
    });
    this.sunOutlineMat = new THREE.LineBasicMaterial({
      color: 0xff9a3d,
      fog: false,
    });

    // Smooth Gaussian radial-fade solar corona halo (ZERO hard circle edge against the sky!)
    const halo = new THREE.Mesh(
      new THREE.PlaneGeometry(420, 420),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uColor: { value: new THREE.Color(0xfff0b8) },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          varying vec2 vUv;
          void main() {
            float r = length(vUv * 2.0 - 1.0);
            float glow = pow(clamp(1.0 - r, 0.0, 1.0), 2.35) * 0.44;
            gl_FragColor = vec4(uColor, glow);
          }
        `,
      }),
    );
    this.sunMembrane.add(halo);

    // Stylized 3D membrane figure (rounded body + head + outstretched worship arms)
    const bodyGeo = new THREE.CapsuleGeometry(28, 36, 6, 12);
    const bodyMesh = new THREE.Mesh(bodyGeo, this.sunGlowMat);
    bodyMesh.position.set(0, 26, 0);
    bodyMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(bodyGeo, 20), this.sunOutlineMat));
    this.sunBodyPivot.add(bodyMesh);

    const headGeo = new THREE.SphereGeometry(24, 14, 10);
    const headMesh = new THREE.Mesh(headGeo, this.sunGlowMat);
    headMesh.position.set(0, 74, 6);
    headMesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(headGeo, 20), this.sunOutlineMat));
    this.sunBodyPivot.add(headMesh);

    for (const sx of [-1, 1]) {
      const armGeo = new THREE.CapsuleGeometry(9, 40, 4, 8);
      const arm = new THREE.Mesh(armGeo, this.sunGlowMat);
      arm.position.set(sx * 32, 48, 22);
      arm.rotation.x = Math.PI * 0.36;
      arm.rotation.z = -sx * 0.22;
      arm.add(new THREE.LineSegments(new THREE.EdgesGeometry(armGeo, 20), this.sunOutlineMat));
      this.sunBodyPivot.add(arm);
    }

    this.group.add(this.sunMembrane);

    // Two-tone Shinkai/Ghibli stylized cumulus clouds (warm sunlit tops + cool lavender-blue undersides!)
    this.cloudMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(0xffffff) },
        uShadeColor: { value: new THREE.Color(0xc5d8f4) },
      },
      vertexShader: `
        varying vec3 vN;
        void main() {
          vN = normalize(normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uShadeColor;
        varying vec3 vN;
        void main() {
          float lit = smoothstep(-0.35, 0.45, vN.y);
          vec3 col = mix(uShadeColor, uTopColor, lit);
          gl_FragColor = vec4(col, 0.90);
        }
      `,
    });
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);
    const cloudSeeds = [
      [-620, 310, -480, 75], [220, 340, -680, 92], [890, 290, -340, 68],
      [-920, 330, 260, 84], [-180, 370, 520, 88], [640, 320, 460, 76],
      [-450, 355, -880, 95], [1080, 310, 120, 72], [80, 385, -140, 62],
      [-1050, 305, -240, 78], [480, 360, -760, 86], [-240, 325, 840, 80],
    ];
    const cloudInst = new THREE.InstancedMesh(puffGeo, this.cloudMat, cloudSeeds.length * 4);
    const cDummy = new THREE.Object3D();
    let ci = 0;
    for (const [cx, cy, cz, sz] of cloudSeeds) {
      for (let k = 0; k < 4; k++) {
        cDummy.position.set(
          cx + (k - 1.5) * sz * 0.48,
          cy + Math.sin(k * 1.4) * sz * 0.14,
          cz + (k % 2 - 0.5) * sz * 0.25,
        );
        cDummy.scale.set(sz * (0.62 - Math.abs(k - 1.5) * 0.12), sz * 0.28, sz * 0.42);
        cDummy.updateMatrix();
        cloudInst.setMatrixAt(ci++, cDummy.matrix);
      }
    }
    cloudInst.instanceMatrix.needsUpdate = true;
    cloudInst.frustumCulled = false;
    this.cloudGroup.add(cloudInst);
    this.group.add(this.cloudGroup);

    scene.add(this.group);
    scene.fog = new THREE.Fog(0xc6e2fb, 320, 1750);

    this.update(0, new THREE.Vector3());
  }

  /**
   * Upgrades the sky Sun Membrane (太阳膜) to the Blender 5.3 Golden-Yellow Worshipping Emoji Orb!
   * Shines brightly unlit (fog: false) with animated mitten hands waving at sunrise -> bowing at sunset.
   */
  setSunOrbModel(template: THREE.Group): void {
    while (this.sunBodyPivot.children.length > 0) {
      this.sunBodyPivot.remove(this.sunBodyPivot.children[0]);
    }
    const orb = template.clone(true);
    this.sunHandLeft = null;
    this.sunHandRight = null;
    orb.traverse((ch) => {
      if (!(ch instanceof THREE.Mesh)) return;
      ch.castShadow = false;
      ch.receiveShadow = false;
      const isBodyOrHand =
        ch.name.includes('OrbBody') || ch.name.includes('HandLeft') || ch.name.includes('HandRight');
      if (ch.name.includes('HandLeft')) this.sunHandLeft = ch;
      else if (ch.name.includes('HandRight')) this.sunHandRight = ch;

      const srcMat = Array.isArray(ch.material) ? ch.material[0] : ch.material;
      const baseColor = isBodyOrHand
        ? new THREE.Color(0xffe24a) // Radiant sunny golden-yellow for the giant 太阳膜!
        : srcMat && 'color' in srcMat && srcMat.color instanceof THREE.Color
          ? srcMat.color.clone()
          : new THREE.Color(0xffffff);
      const hasVCol = Boolean(ch.geometry?.attributes?.color);
      ch.material = new THREE.MeshBasicMaterial({
        color: baseColor,
        vertexColors: hasVCol,
        fog: false,
      });
    });
    // Giant unmistakable Sky Sun Membrane (~2.5x larger than before!) centered cleanly on sunBodyPivot!
    const orbScale = 142;
    orb.scale.setScalar(orbScale);
    orb.position.set(0, -0.70 * orbScale, 0);
    this.sunBodyPivot.add(orb);
    this.sunUsingOrbModel = true;
  }

  setShadowMapSize(size: number): void {
    const next = Math.max(512, Math.min(2048, size));
    if (this.shadowRes === next) return;
    this.shadowRes = next;
    this.sunLight.shadow.mapSize.set(next, next);
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }
    this.shadowNeedsRefresh = true;
  }

  getPhaseLabel(): string {
    const m = this.timeMinutes;
    if (m < 7 * 60 + 30) return '清晨 · 抬头';
    if (m < 11 * 60 + 30) return '上午 · 上升';
    if (m < 14 * 60 + 30) return '正午 · 炽烈';
    if (m < 17 * 60 + 30) return '午后 · 俯身';
    if (m < this.sunsetMin) return '黄昏 · 膜拜中';
    return '日落 · 膜拜完成';
  }

  update(dt: number, focusPos: THREE.Vector3): void {
    if (!this.timePaused && dt > 0) {
      this.timeMinutes = (this.timeMinutes + dt * this.timeScale) % (24 * 60);
    }

    const span = this.sunsetMin - this.sunriseMin;
    const progress = THREE.MathUtils.clamp((this.timeMinutes - this.sunriseMin) / span, 0, 1);

    // East (+X) -> overhead (+Y) -> West (-X), tilted slightly south (+Z)
    const angle = progress * Math.PI;
    const elev = Math.sin(angle);
    const sunDir = new THREE.Vector3(
      Math.cos(angle),
      Math.max(0.06, elev * 0.92),
      0.28,
    ).normalize();
    this.sunDir.copy(sunDir);
    this.skyMat.uniforms.uSunDir.value.copy(sunDir);

    // Keep Sky Dome & Sun Membrane cleanly inside camera.far (never clipped to black!)
    this.skyDome.position.copy(focusPos);
    const dist = 760;
    this.sunMembrane.position.copy(focusPos).addScaledVector(sunDir, dist);
    this.sunMembrane.scale.setScalar(0.64);
    this.sunMembrane.lookAt(focusPos);

    // Worship animation: sunrise抬头举手欢呼 (Frames 1-6) -> sunset压扁伏地膜拜完成 (Frames 9-15)!
    this.sunWaveClock += dt > 0 ? dt : 0.016;
    if (this.sunUsingOrbModel) {
      const wave = Math.sin(this.sunWaveClock * 3.4);
      if (progress < 0.55) {
        // Morning / Midday: grinning & cheerfully waving BOTH chubby mittens high in the sky!
        this.sunBodyPivot.rotation.x = THREE.MathUtils.lerp(-0.22, 0.08, progress / 0.55);
        this.sunBodyPivot.scale.set(1.0, 1.0, 1.0);
        if (this.sunHandLeft) this.sunHandLeft.rotation.set(-0.80 + wave * 0.24, -0.22, 0);
        if (this.sunHandRight) this.sunHandRight.rotation.set(-0.80 + wave * 0.24, 0.22, 0);
      } else {
        // Afternoon -> Sunset: smoothly bows forward and squashes into full kowtow worship!
        const u = THREE.MathUtils.clamp((progress - 0.55) / 0.45, 0, 1);
        const su = u * u * (3 - 2 * u);
        this.sunBodyPivot.rotation.x = THREE.MathUtils.lerp(0.08, 1.18, su);
        this.sunBodyPivot.scale.set(
          THREE.MathUtils.lerp(1.0, 1.10, su),
          THREE.MathUtils.lerp(1.0, 0.78, su),
          THREE.MathUtils.lerp(1.0, 1.08, su),
        );
        if (this.sunHandLeft) this.sunHandLeft.rotation.set(THREE.MathUtils.lerp(-0.72, -0.58, su), THREE.MathUtils.lerp(-0.18, 0.24, su), 0);
        if (this.sunHandRight) this.sunHandRight.rotation.set(THREE.MathUtils.lerp(-0.72, -0.58, su), THREE.MathUtils.lerp(0.18, -0.24, su), 0);
      }
    } else {
      this.sunBodyPivot.rotation.x = THREE.MathUtils.lerp(-0.32, 1.18, progress);
    }

    // Shadow frustum snapped to light-space texel grid + quantized solar angle (0.5 deg steps)
    // -> ZERO shadow swimming or tree/rock shadow-edge flicker while standing or walking!
    const qAngle = Math.round(angle / 0.009) * 0.009;
    if (qAngle !== this.lastQuantAngle) {
      this.lastQuantAngle = qAngle;
      this.shadowNeedsRefresh = true;
    }
    const qElev = Math.sin(qAngle);
    const shadowSunDir = new THREE.Vector3(
      Math.cos(qAngle),
      Math.max(0.06, qElev * 0.92),
      0.28,
    ).normalize();
    const worldUnitsPerTexel =
      (this.sunLight.shadow.camera.right - this.sunLight.shadow.camera.left) / this.shadowRes;
    const lightRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), shadowSunDir).normalize();
    const lightUp = new THREE.Vector3().crossVectors(shadowSunDir, lightRight).normalize();
    const snappedTarget = focusPos.clone();
    const u = Math.round(snappedTarget.dot(lightRight) / worldUnitsPerTexel) * worldUnitsPerTexel;
    const v = Math.round(snappedTarget.dot(lightUp) / worldUnitsPerTexel) * worldUnitsPerTexel;
    const w = snappedTarget.dot(shadowSunDir);
    snappedTarget
      .copy(lightRight)
      .multiplyScalar(u)
      .addScaledVector(lightUp, v)
      .addScaledVector(shadowSunDir, w);
    this.sunLight.position.copy(snappedTarget).addScaledVector(shadowSunDir, 220);
    this.sunLight.target.position.copy(snappedTarget);
    this.sunLight.target.updateMatrixWorld();

    // Color transitions (dawn -> bright anime day -> warm dusk)
    const dawnColor = new THREE.Color(0xffb978);
    const dayColor = new THREE.Color(0xfff9eb);
    const duskColor = new THREE.Color(0xff8a54);
    const sunCol =
      progress < 0.25
        ? dawnColor.clone().lerp(dayColor, progress / 0.25)
        : progress > 0.72
          ? dayColor.clone().lerp(duskColor, (progress - 0.72) / 0.28)
          : dayColor;

    this.sunLight.color.copy(sunCol);
    this.sunLight.intensity = 0.85 + 0.7 * elev;
    this.sunGlowMat.color.copy(sunCol);
    this.sunOutlineMat.color.copy(sunCol).multiplyScalar(0.75);

    const skyTopDay = new THREE.Color(0x4a98ec);
    const skyTopDusk = new THREE.Color(0x425792);
    const skyHorizDay = new THREE.Color(0xeef6ff);
    const skyHorizDusk = new THREE.Color(0xffbe88);
    const warmth = progress < 0.22 ? 1 - progress / 0.22 : progress > 0.72 ? (progress - 0.72) / 0.28 : 0;

    this.skyMat.uniforms.uTop.value.copy(skyTopDay).lerp(skyTopDusk, warmth);
    this.skyMat.uniforms.uMid.value.copy(new THREE.Color(0xa2d6ff)).lerp(new THREE.Color(0xf6b484), warmth);
    this.skyMat.uniforms.uHorizon.value.copy(skyHorizDay).lerp(skyHorizDusk, warmth);
    this.skyMat.uniforms.uSunGlow.value.setHex(0xfff1ca).lerp(new THREE.Color(0xffa45e), warmth * 0.85);
    this.horizonColor.copy(this.skyMat.uniforms.uHorizon.value);

    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(this.horizonColor);
    }
    this.cloudMat.uniforms.uTopColor.value.setHex(0xffffff).lerp(new THREE.Color(0xffd7b0), warmth * 0.75);
    this.cloudMat.uniforms.uShadeColor.value.setHex(0xc4daf5).lerp(new THREE.Color(0xd28fa4), warmth * 0.78);
    this.cloudGroup.position.x = focusPos.x * 0.35 + ((this.timeMinutes * 1.8) % 600) - 300;
    this.cloudGroup.position.z = focusPos.z * 0.35;
  }
}
