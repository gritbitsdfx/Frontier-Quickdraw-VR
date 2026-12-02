import * as THREE from 'three';

export interface ProceduralTextureSet {
  woodPlank: THREE.CanvasTexture;
  desertSand: THREE.CanvasTexture;
  canyonRock: THREE.CanvasTexture;
  bullseye: THREE.CanvasTexture;
  tntLabel: THREE.CanvasTexture;
  wantedPoster: THREE.CanvasTexture;
  softGlow: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return {canvas, ctx};
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(
  maxAnisotropy = 4
): ProceduralTextureSet {
  // 1. Weathered saloon wood planks
  const wood = makeCanvas(512, 512);
  wood.ctx.fillStyle = '#6c472c';
  wood.ctx.fillRect(0, 0, 512, 512);
  const plankCount = 4;
  const plankH = 512 / plankCount;
  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    const toneOffset = (p % 2 === 0 ? 1 : -1) * 10;
    wood.ctx.fillStyle = `rgb(${112 + toneOffset}, ${74 + toneOffset}, ${45 + Math.floor(toneOffset * 0.6)})`;
    wood.ctx.fillRect(0, y0 + 2, 512, plankH - 4);
    for (let g = 0; g < 48; g++) {
      const gy = y0 + 4 + ((g * 7.3) % (plankH - 8));
      wood.ctx.strokeStyle =
        g % 3 === 0 ? 'rgba(42, 24, 12, 0.28)' : 'rgba(150, 108, 70, 0.16)';
      wood.ctx.lineWidth = 1 + (g % 2);
      wood.ctx.beginPath();
      wood.ctx.moveTo(0, gy);
      wood.ctx.bezierCurveTo(
        170,
        gy + Math.sin(g) * 6,
        340,
        gy - Math.cos(g) * 6,
        512,
        gy
      );
      wood.ctx.stroke();
    }
    wood.ctx.fillStyle = '#2d1a0d';
    wood.ctx.fillRect(0, y0, 512, 3);
    // Nail heads
    for (const nx of [24, 488]) {
      wood.ctx.fillStyle = '#2b2b2b';
      wood.ctx.beginPath();
      wood.ctx.arc(nx, y0 + plankH * 0.25, 4, 0, Math.PI * 2);
      wood.ctx.arc(nx, y0 + plankH * 0.75, 4, 0, Math.PI * 2);
      wood.ctx.fill();
    }
  }
  const woodPlank = finalizeTexture(wood.canvas, maxAnisotropy, 2, 2);

  // 2. Desert sand with wind ripples
  const sand = makeCanvas(512, 512);
  sand.ctx.fillStyle = '#d7b485';
  sand.ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 6) {
    const wave = Math.sin((y / 512) * Math.PI * 12) * 10;
    sand.ctx.fillStyle =
      y % 12 === 0 ? 'rgba(166, 118, 72, 0.16)' : 'rgba(248, 224, 185, 0.14)';
    sand.ctx.fillRect(0, y + wave * 0.15, 512, 3);
  }
  for (let i = 0; i < 1600; i++) {
    const px = (i * 197) % 512;
    const py = (i * 353) % 512;
    sand.ctx.fillStyle =
      i % 2 === 0 ? 'rgba(120, 82, 46, 0.22)' : 'rgba(255, 240, 212, 0.22)';
    sand.ctx.fillRect(px, py, 2, 2);
  }
  const desertSand = finalizeTexture(sand.canvas, maxAnisotropy, 18, 18);

  // 3. Stratified canyon sandstone
  const rock = makeCanvas(512, 512);
  const rockGrad = rock.ctx.createLinearGradient(0, 0, 0, 512);
  rockGrad.addColorStop(0, '#c86c43');
  rockGrad.addColorStop(0.35, '#a84f30');
  rockGrad.addColorStop(0.65, '#bd663e');
  rockGrad.addColorStop(1, '#823b24');
  rock.ctx.fillStyle = rockGrad;
  rock.ctx.fillRect(0, 0, 512, 512);
  for (let s = 0; s < 36; s++) {
    const sy = (s * 512) / 36;
    rock.ctx.fillStyle =
      s % 2 === 0 ? 'rgba(72, 28, 16, 0.22)' : 'rgba(235, 160, 108, 0.18)';
    rock.ctx.fillRect(0, sy, 512, 4 + (s % 5));
  }
  const canyonRock = finalizeTexture(rock.canvas, maxAnisotropy, 2, 2);

  // 4. Bullseye target rings
  const bull = makeCanvas(512, 512);
  bull.ctx.fillStyle = '#f3e7cf';
  bull.ctx.fillRect(0, 0, 512, 512);
  const rings: Array<[number, string]> = [
    [245, '#2b241d'],
    [225, '#f4ebd9'],
    [175, '#b82924'],
    [125, '#f4ebd9'],
    [75, '#b82924'],
    [34, '#e7a624'],
  ];
  for (const [r, color] of rings) {
    bull.ctx.fillStyle = color;
    bull.ctx.beginPath();
    bull.ctx.arc(256, 256, r, 0, Math.PI * 2);
    bull.ctx.fill();
  }
  const bullseye = finalizeTexture(bull.canvas, maxAnisotropy, 1, 1);

  // 5. TNT barrel hazard wrap
  const tnt = makeCanvas(512, 256);
  tnt.ctx.fillStyle = '#99221d';
  tnt.ctx.fillRect(0, 0, 512, 256);
  tnt.ctx.fillStyle = '#f2d388';
  tnt.ctx.fillRect(0, 54, 512, 148);
  tnt.ctx.fillStyle = '#1b1817';
  tnt.ctx.fillRect(0, 54, 512, 10);
  tnt.ctx.fillRect(0, 192, 512, 10);
  tnt.ctx.font = 'bold 88px Georgia, serif';
  tnt.ctx.textAlign = 'center';
  tnt.ctx.textBaseline = 'middle';
  tnt.ctx.fillStyle = '#99221d';
  tnt.ctx.fillText('TNT', 128, 130);
  tnt.ctx.fillText('TNT', 384, 130);
  const tntLabel = finalizeTexture(tnt.canvas, maxAnisotropy, 1, 1);

  // 6. Wanted poster texture
  const wanted = makeCanvas(256, 320);
  wanted.ctx.fillStyle = '#e6cf9f';
  wanted.ctx.fillRect(0, 0, 256, 320);
  wanted.ctx.strokeStyle = '#4a311e';
  wanted.ctx.lineWidth = 8;
  wanted.ctx.strokeRect(12, 12, 232, 296);
  wanted.ctx.fillStyle = '#3b2112';
  wanted.ctx.font = 'bold 34px Georgia, serif';
  wanted.ctx.textAlign = 'center';
  wanted.ctx.fillText('WANTED', 128, 56);
  wanted.ctx.fillStyle = '#6c4930';
  wanted.ctx.fillRect(54, 74, 148, 136);
  // Hat silhouette
  wanted.ctx.fillStyle = '#241710';
  wanted.ctx.beginPath();
  wanted.ctx.ellipse(128, 128, 52, 12, 0, 0, Math.PI * 2);
  wanted.ctx.fill();
  wanted.ctx.fillRect(96, 92, 64, 34);
  wanted.ctx.beginPath();
  wanted.ctx.arc(128, 160, 28, 0, Math.PI * 2);
  wanted.ctx.fill();
  wanted.ctx.fillStyle = '#8b1e1b';
  wanted.ctx.fillRect(102, 166, 52, 24);
  wanted.ctx.fillStyle = '#3b2112';
  wanted.ctx.font = 'bold 22px Georgia, serif';
  wanted.ctx.fillText('DEAD OR ALIVE', 128, 244);
  wanted.ctx.font = 'bold 28px Georgia, serif';
  wanted.ctx.fillText('$500 REWARD', 128, 282);
  const wantedPoster = finalizeTexture(wanted.canvas, maxAnisotropy, 1, 1);

  // 7. Soft radial glow sprite
  const glow = makeCanvas(128, 128);
  const grad = glow.ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(255, 230, 175, 0.8)');
  grad.addColorStop(1, 'rgba(255, 180, 90, 0)');
  glow.ctx.fillStyle = grad;
  glow.ctx.fillRect(0, 0, 128, 128);
  const softGlow = finalizeTexture(glow.canvas, 1, 1, 1);
  softGlow.wrapS = THREE.ClampToEdgeWrapping;
  softGlow.wrapT = THREE.ClampToEdgeWrapping;

  return {
    woodPlank,
    desertSand,
    canyonRock,
    bullseye,
    tntLabel,
    wantedPoster,
    softGlow,
    dispose: () => {
      woodPlank.dispose();
      desertSand.dispose();
      canyonRock.dispose();
      bullseye.dispose();
      tntLabel.dispose();
      wantedPoster.dispose();
      softGlow.dispose();
    },
  };
}
