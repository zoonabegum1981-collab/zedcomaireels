import * as THREE from 'three';
import type { SetPropPreset } from '../types/studio';

export interface SetPropRig {
  root: THREE.Group;
  dispose: () => void;
  update: (elapsed: number, speaking: boolean) => void;
}

/**
 * Builds lightweight procedural 3D studio props for richer movie scenes.
 * Every geometry & material is tracked and cleanly disposed when switching props or unmounting.
 */
export function buildSetPropGroup(preset: SetPropPreset, accentHex = '#E5484D'): SetPropRig | null {
  if (!preset || preset === 'none') return null;

  const root = new THREE.Group();
  root.name = `set-prop-${preset}`;
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const animRefs: { bars?: THREE.Mesh[]; lampMat?: THREE.MeshBasicMaterial } = {};

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const accentColor = new THREE.Color(accentHex || '#E5484D');

  if (preset === 'desk_mic') {
    // Sleek dark studio podcast desk corner + boom arm condenser mic
    const woodMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#1F252E', roughness: 0.42, metalness: 0.12 })
    );
    const metalMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#333B46', roughness: 0.35, metalness: 0.78 })
    );
    const grilleMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#1B2028', roughness: 0.65, metalness: 0.55 })
    );
    const tallyMat = trackMat(new THREE.MeshBasicMaterial({ color: accentColor }));
    animRefs.lampMat = tallyMat;

    const top = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 0.055, 0.44)), woodMat);
    top.position.set(0.32, 0.72, 0.46);
    top.receiveShadow = true;
    top.castShadow = true;
    root.add(top);

    const legGeo = trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 10));
    const legL = new THREE.Mesh(legGeo, metalMat);
    legL.position.set(-0.18, 0.36, 0.46);
    const legR = new THREE.Mesh(legGeo, metalMat);
    legR.position.set(0.82, 0.36, 0.46);
    root.add(legL, legR);

    // Boom arm & broadcast condenser mic
    const arm1 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.36, 10)), metalMat);
    arm1.position.set(0.46, 0.9, 0.48);
    arm1.rotation.z = 0.48;
    const arm2 = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.01, 0.012, 0.28, 10)), metalMat);
    arm2.position.set(0.28, 1.03, 0.44);
    arm2.rotation.z = -1.2;
    const micBody = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.032, 0.028, 0.14, 16)), grilleMat);
    micBody.position.set(0.18, 1.02, 0.42);
    micBody.rotation.z = 0.52;
    const tally = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.012, 10, 10)), tallyMat);
    tally.position.set(0.15, 0.97, 0.45);
    root.add(arm1, arm2, micBody, tally);
  } else if (preset === 'holo_screen') {
    // Floating translucent holographic monitor behind-right of the host with animated audio/data bars
    const frameMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: '#0D1826',
        roughness: 0.2,
        metalness: 0.6,
        transparent: true,
        opacity: 0.72,
      })
    );
    const edgeMat = trackMat(new THREE.MeshBasicMaterial({ color: '#38BDF8', transparent: true, opacity: 0.65 }));
    const barMat = trackMat(new THREE.MeshBasicMaterial({ color: accentColor, transparent: true, opacity: 0.85 }));

    const panel = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.86, 0.52)), frameMat);
    panel.position.set(0.62, 1.24, -0.42);
    panel.rotation.y = -0.36;
    root.add(panel);

    const topEdge = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.88, 0.012)), edgeMat);
    topEdge.position.set(0.62, 1.5, -0.42);
    topEdge.rotation.y = -0.36;
    const botEdge = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.88, 0.012)), edgeMat);
    botEdge.position.set(0.62, 0.98, -0.42);
    botEdge.rotation.y = -0.36;
    root.add(topEdge, botEdge);

    const bars: THREE.Mesh[] = [];
    const barGeo = trackGeo(new THREE.BoxGeometry(0.045, 0.22, 0.012));
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Mesh(barGeo, i % 2 === 0 ? edgeMat : barMat);
      const localX = -0.24 + i * 0.096;
      const cosY = Math.cos(-0.36);
      const sinY = Math.sin(-0.36);
      b.position.set(0.62 + localX * cosY, 1.18, -0.41 - localX * sinY);
      b.rotation.y = -0.36;
      root.add(b);
      bars.push(b);
    }
    animRefs.bars = bars;
  } else if (preset === 'neon_city') {
    // Distant silhouetted skyline towers with crisp glowing window bars
    const towerMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#111622', roughness: 0.78, metalness: 0.25 })
    );
    const winCyan = trackMat(new THREE.MeshBasicMaterial({ color: '#38BDF8', transparent: true, opacity: 0.65 }));
    const winWarm = trackMat(new THREE.MeshBasicMaterial({ color: '#FBBF24', transparent: true, opacity: 0.55 }));
    const specs: Array<[number, number, number, number]> = [
      [-1.35, 1.8, -1.65, 0.42],
      [-0.86, 2.35, -1.8, 0.48],
      [0.84, 2.15, -1.78, 0.44],
      [1.38, 1.65, -1.6, 0.5],
    ];
    specs.forEach(([x, h, z, w], idx) => {
      const tower = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, 0.28)), towerMat);
      tower.position.set(x, h / 2, z);
      root.add(tower);
      const stripGeo = trackGeo(new THREE.PlaneGeometry(w * 0.62, 0.035));
      for (let row = 0; row < 5; row++) {
        const win = new THREE.Mesh(stripGeo, (row + idx) % 2 === 0 ? winCyan : winWarm);
        win.position.set(x, 0.55 + row * 0.28, z + 0.145);
        root.add(win);
      }
    });
  } else if (preset === 'bookshelf') {
    // Warm modern editorial studio shelving + matte accent books + soft lamp
    const shelfMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#3B2C22', roughness: 0.62, metalness: 0.06 })
    );
    const bookColors = ['#E5484D', '#3B82F6', '#D97706', '#64748B', '#10B981'];
    const back = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 1.55, 0.22)), shelfMat);
    back.position.set(-0.88, 0.78, -0.78);
    back.rotation.y = 0.26;
    root.add(back);

    for (let tier = 0; tier < 3; tier++) {
      for (let b = 0; b < 4; b++) {
        const bMat = trackMat(
          new THREE.MeshStandardMaterial({
            color: bookColors[(tier * 3 + b) % bookColors.length],
            roughness: 0.72,
            metalness: 0.04,
          })
        );
        const h = 0.2 + ((tier + b) % 2) * 0.05;
        const book = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, h, 0.14)), bMat);
        book.position.set(-1.02 + b * 0.09, 0.42 + tier * 0.36, -0.68 - b * 0.025);
        book.rotation.y = 0.26;
        root.add(book);
      }
    }

    const lampMat = trackMat(new THREE.MeshBasicMaterial({ color: '#FDE68A' }));
    const shade = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.07, 0.11, 0.12, 14)), lampMat);
    shade.position.set(-0.82, 1.62, -0.74);
    root.add(shade);
    animRefs.lampMat = lampMat;
  }

  return {
    root,
    update(elapsed: number, speaking: boolean) {
      if (animRefs.bars) {
        animRefs.bars.forEach((b, i) => {
          const wave = Math.sin(elapsed * (speaking ? 6.2 : 2.1) + i * 0.85) * 0.5 + 0.5;
          b.scale.y = 0.35 + wave * (speaking ? 1.15 : 0.45);
        });
      }
      if (animRefs.lampMat && preset === 'desk_mic') {
        animRefs.lampMat.color.set(speaking ? accentHex || '#E5484D' : '#475569');
      }
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
