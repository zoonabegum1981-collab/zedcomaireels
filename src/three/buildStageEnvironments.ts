import * as THREE from 'three';
import type { StagePresetId } from '../types/studio';

export interface StageEnvironmentRig {
  id: StagePresetId;
  root: THREE.Group;
  update: (elapsed: number) => void;
  dispose: () => void;
}

export function isCustomEnvironmentStage(stageId: string): boolean {
  return stageId === 'cyber_neon' || stageId === 'zen_garden' || stageId === 'obsidian_loft';
}

function createCyberNeonBackdropTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Deep indigo-to-magenta-horizon cyberpunk sky
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0.0, '#050614');
  sky.addColorStop(0.46, '#0E0B29');
  sky.addColorStop(0.76, '#23103D');
  sky.addColorStop(1.0, '#121833');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Subtle ambient neon horizon glows (cyan left, magenta right)
  const glowL = ctx.createRadialGradient(w * 0.22, h * 0.68, 20, w * 0.22, h * 0.68, 340);
  glowL.addColorStop(0, 'rgba(34, 211, 238, 0.34)');
  glowL.addColorStop(1, 'rgba(34, 211, 238, 0)');
  ctx.fillStyle = glowL;
  ctx.fillRect(0, 0, w, h);

  const glowR = ctx.createRadialGradient(w * 0.78, h * 0.62, 20, w * 0.78, h * 0.62, 360);
  glowR.addColorStop(0, 'rgba(244, 63, 142, 0.36)');
  glowR.addColorStop(1, 'rgba(244, 63, 142, 0)');
  ctx.fillStyle = glowR;
  ctx.fillRect(0, 0, w, h);

  // Deterministic pseudo-random helper
  let seed = 4207;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Multi-layer futuristic skyline towers with glowing neon windows
  const drawLayer = (count: number, baseColor: string, minH: number, maxH: number, winAlpha: number) => {
    for (let i = 0; i < count; i++) {
      const bw = 38 + rand() * 72;
      const bh = minH + rand() * (maxH - minH);
      const bx = (i / count) * (w + 60) - 30 + (rand() - 0.5) * 26;
      const by = h - bh;

      ctx.fillStyle = baseColor;
      ctx.fillRect(bx, by, bw, bh);

      // Rooftop neon edge trim
      if (rand() > 0.38) {
        const edgeCol = rand() > 0.5 ? `rgba(34,211,238,${winAlpha * 0.9})` : `rgba(244,63,142,${winAlpha * 0.9})`;
        ctx.fillStyle = edgeCol;
        ctx.fillRect(bx + 2, by, bw - 4, 2.5);
      }

      // Window grid
      const cols = Math.max(2, Math.floor((bw - 12) / 9));
      const rows = Math.max(4, Math.floor((bh - 20) / 14));
      for (let r = 0; r < rows; r++) {
        if (rand() < 0.34) continue;
        for (let c = 0; c < cols; c++) {
          if (rand() < 0.45) continue;
          const tint = rand();
          if (tint > 0.72) ctx.fillStyle = `rgba(34,211,238,${winAlpha})`;
          else if (tint > 0.45) ctx.fillStyle = `rgba(244,63,142,${winAlpha * 0.9})`;
          else if (tint > 0.2) ctx.fillStyle = `rgba(253,224,71,${winAlpha * 0.72})`;
          else ctx.fillStyle = `rgba(226,232,240,${winAlpha * 0.6})`;
          ctx.fillRect(bx + 6 + c * 9, by + 10 + r * 14, 4.5, 6);
        }
      }

      // Vertical holographic sign strip
      if (rand() > 0.68 && bh > 220) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(34,211,238,0.72)' : 'rgba(244,63,142,0.72)';
        ctx.fillRect(bx + bw * 0.14, by + 34, 4, Math.min(110, bh * 0.32));
      }
    }
  };

  drawLayer(22, '#0A0D24', 180, 440, 0.35);
  drawLayer(16, '#080A1C', 130, 340, 0.72);

  // Subtle horizontal neon haze fog band near street level
  const fog = ctx.createLinearGradient(0, h * 0.72, 0, h);
  fog.addColorStop(0, 'rgba(18, 12, 42, 0)');
  fog.addColorStop(0.65, 'rgba(18, 18, 46, 0.55)');
  fog.addColorStop(1, 'rgba(12, 12, 28, 0.92)');
  ctx.fillStyle = fog;
  ctx.fillRect(0, h * 0.72, w, h * 0.28);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createZenGardenBackdropTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Serene sunlit morning mist sky (warm ivory -> pale sage -> cool celadon)
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0.0, '#DCE7DC');
  sky.addColorStop(0.38, '#EBF0E6');
  sky.addColorStop(0.68, '#F6EFE0');
  sky.addColorStop(1.0, '#C5CFC0');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Soft warm morning sun glow behind distant mountains
  const sun = ctx.createRadialGradient(w * 0.52, h * 0.36, 10, w * 0.52, h * 0.36, 260);
  sun.addColorStop(0, 'rgba(255, 248, 224, 0.92)');
  sun.addColorStop(0.45, 'rgba(255, 238, 200, 0.38)');
  sun.addColorStop(1, 'rgba(255, 238, 200, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, h);

  // Layered misty mountain silhouettes
  const drawRidge = (color: string, baseY: number, amp: number, freq: number, phase: number) => {
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 12) {
      const y =
        baseY +
        Math.sin(x * freq + phase) * amp +
        Math.cos(x * freq * 2.1 - phase) * (amp * 0.38);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };

  drawRidge('#B7C6B9', h * 0.5, 42, 0.0055, 0.7);
  drawRidge('#95AB97', h * 0.59, 34, 0.0072, 2.2);
  drawRidge('#738E76', h * 0.69, 24, 0.009, 4.1);

  // Soft distant pagoda roof silhouette on right ridge
  ctx.fillStyle = 'rgba(72, 86, 74, 0.55)';
  const px = w * 0.76;
  const py = h * 0.53;
  for (let tier = 0; tier < 3; tier++) {
    const tw = 64 - tier * 12;
    const ty = py + tier * 20;
    ctx.fillRect(px - tw * 0.32, ty, tw * 0.64, 14);
    ctx.beginPath();
    ctx.moveTo(px - tw * 0.62, ty + 2);
    ctx.quadraticCurveTo(px, ty - 12, px + tw * 0.62, ty + 2);
    ctx.lineTo(px + tw * 0.45, ty - 3);
    ctx.lineTo(px - tw * 0.45, ty - 3);
    ctx.closePath();
    ctx.fill();
  }

  // Delicate sakura blossom branches framing left and right corners
  let seed = 8813;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  ctx.strokeStyle = 'rgba(92, 68, 56, 0.48)';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-20, h * 0.14);
  ctx.quadraticCurveTo(110, h * 0.22, 230, h * 0.16);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(w + 20, h * 0.18);
  ctx.quadraticCurveTo(w - 120, h * 0.25, w - 250, h * 0.2);
  ctx.stroke();

  for (let i = 0; i < 110; i++) {
    const leftSide = i % 2 === 0;
    const bx = leftSide ? rand() * 290 : w - rand() * 310;
    const by = h * 0.06 + rand() * (h * 0.26);
    const r = 4 + rand() * 11;
    ctx.fillStyle = rand() > 0.4 ? 'rgba(248, 200, 212, 0.58)' : 'rgba(255, 228, 236, 0.62)';
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ground mist veil
  const mist = ctx.createLinearGradient(0, h * 0.72, 0, h);
  mist.addColorStop(0, 'rgba(225, 232, 218, 0)');
  mist.addColorStop(1, 'rgba(194, 203, 185, 0.85)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, h * 0.72, w, h * 0.28);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function createObsidianLoftBackdropTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 768;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Matte architectural charcoal concrete wall
  const base = ctx.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0.0, '#10141B');
  base.addColorStop(0.5, '#171C25');
  base.addColorStop(1.0, '#0C0F14');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical architectural concrete seam lines
  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth = 2;
  for (let x = 128; x < w; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 192; y < h; y += 192) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Panoramic loft window view (soft blurred evening blue skyline strip)
  const wx = 180;
  const wy = 92;
  const ww = w - 360;
  const wh = 270;
  const winGrad = ctx.createLinearGradient(0, wy, 0, wy + wh);
  winGrad.addColorStop(0, '#0F1F38');
  winGrad.addColorStop(0.6, '#1E3A5F');
  winGrad.addColorStop(1, '#101827');
  ctx.fillStyle = winGrad;
  ctx.fillRect(wx, wy, ww, wh);

  // Distant warm city bokeh lights visible through loft glass
  let seed = 1931;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 65; i++) {
    const lx = wx + 20 + rand() * (ww - 40);
    const ly = wy + wh * 0.48 + rand() * (wh * 0.48);
    const lr = 2 + rand() * 8;
    const g = ctx.createRadialGradient(lx, ly, 0, lx, ly, lr * 1.8);
    if (rand() > 0.35) {
      g.addColorStop(0, 'rgba(255, 224, 168, 0.72)');
      g.addColorStop(1, 'rgba(255, 224, 168, 0)');
    } else {
      g.addColorStop(0, 'rgba(96, 165, 250, 0.65)');
      g.addColorStop(1, 'rgba(96, 165, 250, 0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(lx, ly, lr * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sleek steel window mullions
  ctx.fillStyle = '#090B0F';
  ctx.fillRect(wx, wy, ww, 8);
  ctx.fillRect(wx, wy + wh - 8, ww, 8);
  for (let m = 0; m <= 4; m++) {
    ctx.fillRect(wx + (ww / 4) * m - 4, wy, 8, wh);
  }

  // Warm recessed ceiling cove glow behind concrete
  const cove = ctx.createRadialGradient(w * 0.5, h * 0.14, 12, w * 0.5, h * 0.14, 420);
  cove.addColorStop(0, 'rgba(255, 210, 150, 0.24)');
  cove.addColorStop(1, 'rgba(255, 210, 150, 0)');
  ctx.fillStyle = cove;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

export function buildStageEnvironment(
  stageId: StagePresetId,
  maxAnisotropy = 8
): StageEnvironmentRig | null {
  if (!isCustomEnvironmentStage(stageId)) return null;

  const root = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];
  const pulseMats: Array<{ mat: THREE.MeshBasicMaterial; base: number; amp: number; speed: number; phase: number }> = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    texs.push(t);
    return t;
  };

  // Large backdrop plane framed smoothly behind the presenter
  const backdropTex = trackTex(
    stageId === 'cyber_neon'
      ? createCyberNeonBackdropTexture(maxAnisotropy)
      : stageId === 'zen_garden'
        ? createZenGardenBackdropTexture(maxAnisotropy)
        : createObsidianLoftBackdropTexture(maxAnisotropy)
  );
  const bgGeo = trackGeo(new THREE.PlaneGeometry(14, 9));
  const bgMat = trackMat(new THREE.MeshBasicMaterial({ map: backdropTex, depthWrite: true }));
  const bgMesh = new THREE.Mesh(bgGeo, bgMat);
  bgMesh.position.set(0, 2.25, -3.25);
  root.add(bgMesh);

  if (stageId === 'cyber_neon') {
    // Sleek dark monolith towers flanking stage with vertical cyan & magenta neon tubes
    const towerMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#0E1022', roughness: 0.38, metalness: 0.65 })
    );
    const towerGeo = trackGeo(new THREE.BoxGeometry(0.42, 3.9, 0.38));
    const neonBarGeo = trackGeo(new THREE.BoxGeometry(0.032, 3.55, 0.032));
    const ringGeo = trackGeo(new THREE.TorusGeometry(1.72, 0.018, 10, 64));
    const ringMat = trackMat(
      new THREE.MeshBasicMaterial({ color: '#22D3EE', transparent: true, opacity: 0.68 })
    );
    pulseMats.push({ mat: ringMat, base: 0.62, amp: 0.16, speed: 1.9, phase: 0 });

    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(0, 1.48, -1.78);
    root.add(ring);

    const towers: Array<[number, number, string]> = [
      [-1.55, -1.55, '#22D3EE'],
      [1.55, -1.55, '#F43F8E'],
      [-2.55, -0.95, '#A855F7'],
      [2.55, -0.95, '#22D3EE'],
    ];
    towers.forEach(([tx, tz, col], idx) => {
      const tower = new THREE.Mesh(towerGeo, towerMat);
      tower.position.set(tx, 1.95, tz);
      root.add(tower);

      const barMat = trackMat(
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85 })
      );
      pulseMats.push({ mat: barMat, base: 0.78, amp: 0.18, speed: 2.3, phase: idx * 1.1 });
      const bar = new THREE.Mesh(neonBarGeo, barMat);
      bar.position.set(tx > 0 ? tx - 0.19 : tx + 0.19, 1.9, tz + 0.19);
      root.add(bar);
    });

    // Glowing floor horizon light rail
    const railGeo = trackGeo(new THREE.BoxGeometry(5.6, 0.016, 0.03));
    const railMat = trackMat(
      new THREE.MeshBasicMaterial({ color: '#F43F8E', transparent: true, opacity: 0.75 })
    );
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(0, 0.01, -1.88);
    root.add(rail);
  } else if (stageId === 'zen_garden') {
    // Classic vermilion torii gate framing the presenter
    const woodMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#A93226', roughness: 0.62, metalness: 0.06 })
    );
    const darkCapMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#27292B', roughness: 0.72, metalness: 0.12 })
    );
    const postGeo = trackGeo(new THREE.CylinderGeometry(0.088, 0.105, 2.55, 24));
    const baseGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.155, 0.22, 24));
    for (const sx of [-1.25, 1.25]) {
      const post = new THREE.Mesh(postGeo, woodMat);
      post.position.set(sx, 1.32, -1.68);
      root.add(post);

      const base = new THREE.Mesh(baseGeo, darkCapMat);
      base.position.set(sx, 0.11, -1.68);
      root.add(base);
    }
    const nukiGeo = trackGeo(new THREE.BoxGeometry(3.25, 0.11, 0.11));
    const nuki = new THREE.Mesh(nukiGeo, woodMat);
    nuki.position.set(0, 2.18, -1.68);
    root.add(nuki);

    const kasagiGeo = trackGeo(new THREE.BoxGeometry(3.65, 0.13, 0.22));
    const kasagi = new THREE.Mesh(kasagiGeo, woodMat);
    kasagi.position.set(0, 2.58, -1.68);
    root.add(kasagi);

    const capGeo = trackGeo(new THREE.BoxGeometry(3.75, 0.07, 0.25));
    const cap = new THREE.Mesh(capGeo, darkCapMat);
    cap.position.set(0, 2.66, -1.68);
    root.add(cap);

    // Pair of warm carved stone tōrō garden lanterns
    const stoneMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#9BA39A', roughness: 0.92, metalness: 0.02 })
    );
    const lanternGlowMat = trackMat(
      new THREE.MeshBasicMaterial({ color: '#FFD17D', transparent: true, opacity: 0.85 })
    );
    pulseMats.push({ mat: lanternGlowMat, base: 0.78, amp: 0.14, speed: 1.6, phase: 0.5 });
    const pedGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.15, 0.56, 6));
    const boxGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.2, 0.18));
    const roofGeo = trackGeo(new THREE.ConeGeometry(0.28, 0.16, 4));
    for (const lx of [-1.85, 1.85]) {
      const ped = new THREE.Mesh(pedGeo, stoneMat);
      ped.position.set(lx, 0.28, -1.35);
      root.add(ped);
      const glow = new THREE.Mesh(boxGeo, lanternGlowMat);
      glow.position.set(lx, 0.65, -1.35);
      root.add(glow);
      const roof = new THREE.Mesh(roofGeo, stoneMat);
      roof.rotation.y = Math.PI / 4;
      roof.position.set(lx, 0.83, -1.35);
      root.add(roof);
    }

    // Subtle stepping stone slabs leading toward presenter
    const slabGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.34, 0.03, 12));
    for (let i = 0; i < 3; i++) {
      const slab = new THREE.Mesh(slabGeo, stoneMat);
      slab.position.set((i % 2 === 0 ? -0.18 : 0.18), 0.015, -0.75 - i * 0.62);
      root.add(slab);
    }
  } else {
    // obsidian_loft: architectural walnut/slate acoustic slat walls + steel columns + warm LED cove strips
    const slatMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#2E231C', roughness: 0.62, metalness: 0.08 })
    );
    const steelMat = trackMat(
      new THREE.MeshStandardMaterial({ color: '#14181F', roughness: 0.42, metalness: 0.68 })
    );
    const warmLedMat = trackMat(
      new THREE.MeshBasicMaterial({ color: '#FFCA80', transparent: true, opacity: 0.82 })
    );
    const coolLedMat = trackMat(
      new THREE.MeshBasicMaterial({ color: '#60A5FA', transparent: true, opacity: 0.62 })
    );
    pulseMats.push({ mat: warmLedMat, base: 0.78, amp: 0.08, speed: 1.2, phase: 0 });
    pulseMats.push({ mat: coolLedMat, base: 0.58, amp: 0.1, speed: 1.4, phase: 1.5 });

    const slatGeo = trackGeo(new THREE.BoxGeometry(0.055, 3.35, 0.075));
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const slat = new THREE.Mesh(slatGeo, slatMat);
        slat.position.set(side * (1.28 + i * 0.135), 1.675, -1.78);
        root.add(slat);
      }
    }

    const colGeo = trackGeo(new THREE.BoxGeometry(0.16, 3.65, 0.18));
    const stripGeo = trackGeo(new THREE.BoxGeometry(0.025, 3.4, 0.02));
    for (const cx of [-2.25, 2.25]) {
      const col = new THREE.Mesh(colGeo, steelMat);
      col.position.set(cx, 1.825, -1.12);
      root.add(col);
      const led = new THREE.Mesh(stripGeo, cx < 0 ? warmLedMat : coolLedMat);
      led.position.set(cx > 0 ? cx - 0.088 : cx + 0.088, 1.75, -1.03);
      root.add(led);
    }

    // Minimalist horizontal architectural shelf accent bar behind presenter
    const shelfGeo = trackGeo(new THREE.BoxGeometry(2.45, 0.05, 0.24));
    const shelf = new THREE.Mesh(shelfGeo, steelMat);
    shelf.position.set(0, 0.62, -1.72);
    root.add(shelf);
    const shelfLedGeo = trackGeo(new THREE.BoxGeometry(2.38, 0.014, 0.018));
    const shelfLed = new THREE.Mesh(shelfLedGeo, warmLedMat);
    shelfLed.position.set(0, 0.59, -1.62);
    root.add(shelfLed);
  }

  return {
    id: stageId,
    root,
    update: (elapsed: number) => {
      for (const p of pulseMats) {
        p.mat.opacity = p.base + Math.sin(elapsed * p.speed + p.phase) * p.amp;
      }
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
