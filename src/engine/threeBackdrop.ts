import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { CameraMove, ColorPalette, Object3DId, ParticleStyle } from '../shared/sceneSchema.ts';

/**
 * Detects software WebGL so rendering cost (antialiasing/pixelRatio) degrades smoothly
 * without ever altering scene composition or geometry.
 */
function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function easeOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

/**
 * Deterministic Three.js studio backdrop renderer providing composite multi-part
 * 3D hero objects, particle systems, and smooth camera paths synced to `timeMs`.
 */
export class ThreeMotionLayer {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private currentGroup: THREE.Group | null = null;
  private currentObjectId: Object3DId = 'none';
  private particles: THREE.Points | null = null;
  private currentParticleStyle: ParticleStyle = 'none';
  private baseParticlePositions: Float32Array | null = null;
  private accentColor = new THREE.Color('#3730A3');
  private secondaryColor = new THREE.Color('#0F766E');
  private surfaceColor = new THREE.Color('#FFFFFF');
  private inkColor = new THREE.Color('#1C1B1F');
  private disposed = false;

  constructor(width: number, height: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 60);
    this.camera.position.set(0, 0.3, 6.2);

    try {
      const isSw = detectSoftwareWebGL();
      const renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,
        antialias: !isSw,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.1;
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      renderer.setClearColor(0x000000, 0);

      // Zero-dependency procedural studio environment reflections
      const pmrem = new THREE.PMREMGenerator(renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();

      // Warm key + cool hemisphere + rim light rig
      const hemi = new THREE.HemisphereLight(0xeef2ff, 0x262432, 0.85);
      this.scene.add(hemi);

      const key = new THREE.DirectionalLight(0xfff7ed, 1.9);
      key.position.set(4, 5, 5);
      this.scene.add(key);

      const rim = new THREE.DirectionalLight(0xa5b4fc, 1.1);
      rim.position.set(-4, -2, -3);
      this.scene.add(rim);

      this.renderer = renderer;
    } catch {
      this.renderer = null;
    }
  }

  private clearObject() {
    if (!this.currentGroup) return;
    this.currentGroup.traverse((child) => {
      if ((child as THREE.Mesh).isMesh || (child as THREE.LineSegments).isLineSegments) {
        const m = child as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
        else m.material?.dispose();
      }
    });
    this.scene.remove(this.currentGroup);
    this.currentGroup = null;
  }

  private clearParticles() {
    if (!this.particles) return;
    this.particles.geometry.dispose();
    (this.particles.material as THREE.Material).dispose();
    this.scene.remove(this.particles);
    this.particles = null;
    this.baseParticlePositions = null;
  }

  private buildObject(id: Object3DId): THREE.Group {
    const group = new THREE.Group();
    const metalMat = new THREE.MeshStandardMaterial({
      color: this.accentColor,
      metalness: 0.72,
      roughness: 0.24,
    });
    const secondaryMat = new THREE.MeshStandardMaterial({
      color: this.secondaryColor,
      metalness: 0.55,
      roughness: 0.32,
    });
    const matteMat = new THREE.MeshStandardMaterial({
      color: this.surfaceColor,
      metalness: 0.1,
      roughness: 0.62,
    });
    const inkMat = new THREE.MeshStandardMaterial({
      color: this.inkColor,
      metalness: 0.4,
      roughness: 0.38,
    });

    if (id === 'clock_3d') {
      // Composite multi-part studio clock assembly
      const bezel = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.12, 20, 48), metalMat);
      const face = new THREE.Mesh(new THREE.CylinderGeometry(1.06, 1.06, 0.12, 48), matteMat);
      face.rotation.x = Math.PI / 2;
      face.position.z = -0.05;
      group.add(bezel, face);

      // 12 radial hour studs
      const studGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.09, 10);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const stud = new THREE.Mesh(studGeo, i % 3 === 0 ? metalMat : inkMat);
        stud.rotation.x = Math.PI / 2;
        stud.position.set(Math.cos(a) * 0.86, Math.sin(a) * 0.86, 0.05);
        group.add(stud);
      }

      // Sweeping minute hand & center hub
      const handPivot = new THREE.Group();
      handPivot.name = 'hand';
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.72, 0.05), inkMat);
      hand.position.set(0, 0.32, 0.09);
      handPivot.add(hand);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.11, 20), secondaryMat);
      cap.rotation.x = Math.PI / 2;
      cap.position.z = 0.09;
      group.add(handPivot, cap);
      group.position.y = 0.78;
    } else if (id === 'bars_3d') {
      // Stepped architectural infographic bars on beveled plinth
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.14, 0.9), inkMat);
      plinth.position.y = -0.6;
      group.add(plinth);
      const heights = [0.45, 0.72, 1.0, 1.32, 1.65];
      heights.forEach((ht, i) => {
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, ht, 0.36),
          i === heights.length - 1 ? secondaryMat : metalMat
        );
        bar.name = `bar_${i}`;
        bar.position.set(-0.96 + i * 0.48, -0.53 + ht / 2, 0);
        group.add(bar);
      });
      group.position.y = 0.55;
    } else if (id === 'orbit_rings') {
      // Gyroscopic nested rings around faceted core + 3 satellite orbs
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 0), secondaryMat);
      group.add(core);
      const ringRadii = [0.82, 1.12, 1.42];
      ringRadii.forEach((r, i) => {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.04, 14, 56), i % 2 === 0 ? metalMat : inkMat);
        ring.rotation.set(Math.PI * 0.32 * (i + 1), Math.PI * 0.22 * i, 0);
        ring.name = `ring_${i}`;
        group.add(ring);

        const sat = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 16), i === 0 ? secondaryMat : matteMat);
        sat.position.set(r, 0, 0);
        ring.add(sat);
      });
      group.position.y = 0.65;
    } else if (id === 'crystal_prism') {
      // Faceted crystal prism inside subtle wireframe cage
      const prism = new THREE.Mesh(new THREE.OctahedronGeometry(0.88, 0), metalMat);
      const cage = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.OctahedronGeometry(1.18, 0)),
        new THREE.LineBasicMaterial({ color: this.secondaryColor, transparent: true, opacity: 0.7 })
      );
      const halo = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.028, 12, 48), secondaryMat);
      halo.rotation.x = Math.PI * 0.42;
      group.add(prism, cage, halo);
      group.position.y = 0.7;
    } else if (id === 'coin_stack') {
      for (let i = 0; i < 5; i++) {
        const coin = new THREE.Mesh(
          new THREE.CylinderGeometry(0.68, 0.68, 0.14, 36),
          i % 2 === 0 ? secondaryMat : metalMat
        );
        coin.position.set((i % 2 === 0 ? -0.14 : 0.14), -0.45 + i * 0.22, 0);
        coin.name = `coin_${i}`;
        group.add(coin);
      }
      group.position.y = 0.65;
    } else if (id === 'globe_nodes') {
      const wire = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.02, 1)),
        new THREE.LineBasicMaterial({ color: this.accentColor, transparent: true, opacity: 0.55 })
      );
      const inner = new THREE.Mesh(new THREE.SphereGeometry(0.76, 20, 20), matteMat);
      group.add(wire, inner);
      const nodeGeo = new THREE.SphereGeometry(0.08, 12, 12);
      const nodePositions: [number, number, number][] = [
        [0.95, 0.3, 0.2],
        [-0.78, 0.52, 0.38],
        [0.2, -0.82, 0.58],
        [-0.35, 0.1, 0.96],
        [0.5, 0.76, -0.42],
      ];
      nodePositions.forEach((p, i) => {
        const n = new THREE.Mesh(nodeGeo, i % 2 === 0 ? secondaryMat : metalMat);
        n.position.set(p[0], p[1], p[2]);
        group.add(n);
      });
      group.position.y = 0.68;
    } else if (id === 'pulse_core') {
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), metalMat);
      group.add(core);
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85 + i * 0.36, 0.032, 12, 56), secondaryMat);
        ring.name = `pulse_${i}`;
        group.add(ring);
      }
      group.position.y = 0.75;
    }

    return group;
  }

  private buildParticles(style: ParticleStyle) {
    this.clearParticles();
    if (style === 'none') return;
    const count = style === 'burst' ? 140 : 85;
    const positions = new Float32Array(count * 3);
    // Seeded deterministic PRNG (so preview & export frames match identically)
    let seed = style === 'burst' ? 42 : 17;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < count; i++) {
      const angle = rand() * Math.PI * 2;
      const radius = style === 'burst' ? 0.5 + rand() * 2.2 : 1.0 + rand() * 2.8;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = (rand() - 0.5) * 6.0;
      positions[i * 3 + 2] = (rand() - 0.5) * 4.0 - 0.6;
    }

    this.baseParticlePositions = new Float32Array(positions);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: style === 'sparks' ? this.secondaryColor : this.accentColor,
      size: style === 'burst' ? 0.085 : 0.055,
      transparent: true,
      opacity: style === 'burst' ? 0.85 : 0.45,
      depthWrite: false,
    });
    this.particles = new THREE.Points(geo, mat);
    this.scene.add(this.particles);
  }

  /**
   * Renders a deterministic 3D frame onto `this.canvas` for compositing in Canvas 2D.
   * Returns true if WebGL rendered cleanly.
   */
  render(params: {
    objectId: Object3DId;
    particleStyle: ParticleStyle;
    cameraMove: CameraMove;
    palette: ColorPalette;
    localT: number;
    timeMs: number;
  }): boolean {
    if (!this.renderer || this.disposed) return false;

    this.accentColor.set(params.palette.accent);
    this.secondaryColor.set(params.palette.accentSecondary);
    this.surfaceColor.set(params.palette.surface);
    this.inkColor.set(params.palette.ink);

    if (params.objectId !== this.currentObjectId) {
      this.clearObject();
      this.currentObjectId = params.objectId;
      if (params.objectId !== 'none') {
        this.currentGroup = this.buildObject(params.objectId);
        this.scene.add(this.currentGroup);
      }
    }

    if (params.particleStyle !== this.currentParticleStyle) {
      this.currentParticleStyle = params.particleStyle;
      this.buildParticles(params.particleStyle);
    }

    const t = params.localT;
    const sec = params.timeMs / 1000;
    const pop = easeOutCubic(Math.min(1, t / 0.34));

    if (this.currentGroup) {
      this.currentGroup.scale.setScalar(0.55 + 0.45 * pop);
      this.currentGroup.rotation.y = sec * 0.48 + (1 - pop) * 0.6;
      this.currentGroup.rotation.x = Math.sin(sec * 0.65) * 0.14;

      if (params.objectId === 'clock_3d') {
        const hand = this.currentGroup.getObjectByName('hand');
        if (hand) hand.rotation.z = -easeOutCubic(Math.min(1, t / 0.7)) * (Math.PI / 3);
      } else if (params.objectId === 'bars_3d') {
        for (let i = 0; i < 5; i++) {
          const bar = this.currentGroup.getObjectByName(`bar_${i}`);
          if (bar) {
            const p = easeOutCubic(Math.max(0, Math.min(1, (t - i * 0.08) / 0.45)));
            bar.scale.y = Math.max(0.05, p);
          }
        }
      } else if (params.objectId === 'orbit_rings') {
        for (let i = 0; i < 3; i++) {
          const r = this.currentGroup.getObjectByName(`ring_${i}`);
          if (r) {
            r.rotation.z = sec * (0.9 + i * 0.35) * (i % 2 === 0 ? 1 : -1);
            r.rotation.x = Math.PI * 0.25 + Math.sin(sec * 0.6 + i) * 0.4;
          }
        }
      } else if (params.objectId === 'coin_stack') {
        for (let i = 0; i < 5; i++) {
          const c = this.currentGroup.getObjectByName(`coin_${i}`);
          if (c) {
            const p = easeOutCubic(Math.max(0, Math.min(1, (t - i * 0.08) / 0.35)));
            c.scale.setScalar(0.1 + 0.9 * p);
            c.rotation.y = sec * 0.9 + i * 0.3;
          }
        }
      } else if (params.objectId === 'pulse_core') {
        for (let i = 0; i < 3; i++) {
          const ring = this.currentGroup.getObjectByName(`pulse_${i}`);
          if (ring) {
            const wave = ((sec * 0.8 + i * 0.33) % 1);
            ring.scale.setScalar(0.75 + wave * 0.95);
            const mat = (ring as THREE.Mesh).material as THREE.MeshStandardMaterial;
            mat.transparent = true;
            mat.opacity = 1 - wave;
          }
        }
      }
    }

    if (this.particles && this.baseParticlePositions) {
      const posAttr = this.particles.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const bx = this.baseParticlePositions[i];
        const by = this.baseParticlePositions[i + 1];
        const bz = this.baseParticlePositions[i + 2];
        if (params.particleStyle === 'burst') {
          const radial = 0.6 + easeOutCubic(Math.min(1, t / 0.7)) * 1.35;
          arr[i] = bx * radial;
          arr[i + 1] = by * radial + Math.sin(sec + i) * 0.1;
          arr[i + 2] = bz;
        } else {
          arr[i] = bx + Math.sin(sec * 0.5 + i) * 0.18;
          arr[i + 1] = by + Math.cos(sec * 0.38 + i) * 0.25;
          arr[i + 2] = bz;
        }
      }
      posAttr.needsUpdate = true;
      this.particles.rotation.y = sec * 0.12;
    }

    // Smooth camera choreography
    if (params.cameraMove === 'orbit') {
      this.camera.position.set(Math.sin(t * 0.9 - 0.45) * 1.4, 0.4 + Math.cos(t * 0.8) * 0.25, 6.2);
    } else if (params.cameraMove === 'punch') {
      this.camera.position.set(0, 0.25, 7.1 - easeOutCubic(Math.min(1, t / 0.45)) * 1.35);
    } else if (params.cameraMove === 'drift') {
      this.camera.position.set((t - 0.5) * 0.9, 0.35 + (t - 0.5) * 0.2, 6.3);
    } else {
      this.camera.position.set(0, 0.3, 6.8 - t * 0.95);
    }
    this.camera.lookAt(0, 0.55, 0);

    this.renderer.render(this.scene, this.camera);
    return true;
  }

  dispose() {
    this.disposed = true;
    this.clearObject();
    this.clearParticles();
    if (this.scene.environment) {
      this.scene.environment.dispose();
      this.scene.environment = null;
    }
    this.renderer?.dispose();
    this.renderer = null;
  }
}
