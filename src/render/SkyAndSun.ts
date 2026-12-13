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
  private readonly sunOutlineMat: THREE.LineBasicMaterial;
  private readonly sunGlowMat: THREE.MeshBasicMaterial;
  private readonly cloudGroup = new THREE.Group();
  private readonly cloudMat: THREE.MeshBasicMaterial;
  private readonly scene: THREE.Scene;

  /** Minutes from midnight (e.g., 510 = 08:30, 1110 = 18:30). */
  timeMinutes = 9 * 60 + 20;
  readonly sunriseMin = 6 * 60;
  readonly sunsetMin = 18 * 60 + 30;
  timePaused = false;
  timeScale = 1.2; // game minutes per real second

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.group.name = 'sky-and-sun';

    // Anime vertical gradient sky dome (follows camera at r=820m so it NEVER clips camera.far!)
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x6db4f2) },
        uMid: { value: new THREE.Color(0xbce0fc) },
        uHorizon: { value: new THREE.Color(0xf4f8ff) },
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
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.25, h));
          col = mix(col, uTop, smoothstep(0.22, 0.85, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(820, 24, 16), this.skyMat);
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -1000;
    this.group.add(this.skyDome);

    // Directional Sun Light + Hemisphere Anime Bounce
    this.sunLight = new THREE.DirectionalLight(0xfff7e6, 1.45);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 1600;
    const d = 160;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0002;
    this.sunLight.shadow.normalBias = 0.09;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0xd8eeff, 0x89a977, 0.85);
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

    // Outer radiant halo
    const halo = new THREE.Mesh(
      new THREE.CircleGeometry(105, 32),
      new THREE.MeshBasicMaterial({
        color: 0xffebb0,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        fog: false,
        depthWrite: false,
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

    // Stylized Shinkai/Ghibli-inspired drifting anime cloud puffs high across the sky!
    this.cloudMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.86,
      fog: false,
      depthWrite: false,
    });
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);
    const cloudSeeds = [
      [-620, 310, -480, 75], [220, 340, -680, 92], [890, 290, -340, 68],
      [-920, 330, 260, 84], [-180, 370, 520, 88], [640, 320, 460, 76],
      [-450, 355, -880, 95], [1080, 310, 120, 72], [80, 385, -140, 62],
      [-1050, 305, -240, 78], [480, 360, -760, 86], [-240, 325, 840, 80],
    ];
    for (const [cx, cy, cz, sz] of cloudSeeds) {
      const cluster = new THREE.Group();
      cluster.position.set(cx, cy, cz);
      for (let k = 0; k < 4; k++) {
        const m = new THREE.Mesh(puffGeo, this.cloudMat);
        m.position.set((k - 1.5) * sz * 0.48, Math.sin(k * 1.4) * sz * 0.14, (k % 2 - 0.5) * sz * 0.25);
        m.scale.set(sz * (0.62 - Math.abs(k - 1.5) * 0.12), sz * 0.28, sz * 0.42);
        cluster.add(m);
      }
      this.cloudGroup.add(cluster);
    }
    this.group.add(this.cloudGroup);

    scene.add(this.group);
    scene.fog = new THREE.Fog(0xc6e2fb, 320, 1750);

    this.update(0, new THREE.Vector3());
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

    // Keep Sky Dome & Sun Membrane cleanly inside camera.far (never clipped to black!)
    this.skyDome.position.copy(focusPos);
    const dist = 780;
    this.sunMembrane.position.copy(focusPos).addScaledVector(sunDir, dist);
    this.sunMembrane.scale.setScalar(0.48);
    this.sunMembrane.lookAt(focusPos);

    // Worship animation: sunrise抬头 (-0.35 rad) -> sunset完全伏地膜拜 (+1.15 rad)
    this.sunBodyPivot.rotation.x = THREE.MathUtils.lerp(-0.32, 1.18, progress);

    // Shadow frustum follows player cleanly
    this.sunLight.position.copy(focusPos).addScaledVector(sunDir, 220);
    this.sunLight.target.position.copy(focusPos);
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

    const skyTopDay = new THREE.Color(0x5eaaf0);
    const skyTopDusk = new THREE.Color(0x4c5f94);
    const skyHorizDay = new THREE.Color(0xeef6ff);
    const skyHorizDusk = new THREE.Color(0xffc08c);
    const warmth = progress < 0.22 ? 1 - progress / 0.22 : progress > 0.72 ? (progress - 0.72) / 0.28 : 0;

    this.skyMat.uniforms.uTop.value.copy(skyTopDay).lerp(skyTopDusk, warmth);
    this.skyMat.uniforms.uMid.value.copy(new THREE.Color(0xb2dcff)).lerp(new THREE.Color(0xf6b98e), warmth);
    this.skyMat.uniforms.uHorizon.value.copy(skyHorizDay).lerp(skyHorizDusk, warmth);

    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(this.skyMat.uniforms.uHorizon.value);
    }
    this.cloudMat.color.setHex(0xffffff).lerp(new THREE.Color(0xffcfa6), warmth * 0.72);
    this.cloudGroup.position.x = focusPos.x * 0.35 + ((this.timeMinutes * 1.8) % 600) - 300;
    this.cloudGroup.position.z = focusPos.z * 0.35;
  }
}
