import * as THREE from 'three';

export interface GardenTextures {
  petalMap: THREE.CanvasTexture;
  petalEmissiveMap: THREE.CanvasTexture;
  stemMap: THREE.CanvasTexture;
  groundMap: THREE.CanvasTexture;
  waterNormalMap: THREE.CanvasTexture;
  fireflyMap: THREE.CanvasTexture;
  glyphAtlasMap: THREE.CanvasTexture;
  stoneMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
}

function configureTexture(
  canvas: HTMLCanvasElement,
  srgb: boolean,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  if (repeatX > 1 || repeatY > 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

export function createGardenTextures(maxAnisotropy: number): GardenTextures {
  // 1. Higanbana Petal Albedo Map (deep crimson base -> blood red -> vermilion tip + delicate veins)
  const petalCanvas = document.createElement('canvas');
  petalCanvas.width = 256;
  petalCanvas.height = 512;
  const pCtx = petalCanvas.getContext('2d')!;

  const pGrad = pCtx.createLinearGradient(0, 512, 0, 0);
  pGrad.addColorStop(0.0, '#2c0207');
  pGrad.addColorStop(0.18, '#6e0512');
  pGrad.addColorStop(0.55, '#b80f22');
  pGrad.addColorStop(0.84, '#df2626');
  pGrad.addColorStop(1.0, '#f34935');
  pCtx.fillStyle = pGrad;
  pCtx.fillRect(0, 0, 256, 512);

  // Subtle ruffled edge tint & longitudinal botanical striations
  for (let i = 0; i < 42; i++) {
    const x = (i / 41) * 256;
    pCtx.strokeStyle =
      i % 2 === 0 ? 'rgba(255, 110, 90, 0.14)' : 'rgba(35, 0, 6, 0.22)';
    pCtx.lineWidth = 1.5;
    pCtx.beginPath();
    pCtx.moveTo(x, 512);
    pCtx.bezierCurveTo(
      x + Math.sin(i) * 6,
      340,
      x - Math.cos(i) * 5,
      160,
      128 + (x - 128) * 0.65,
      0,
    );
    pCtx.stroke();
  }

  // Central midrib highlight
  const midGrad = pCtx.createLinearGradient(116, 0, 140, 0);
  midGrad.addColorStop(0, 'rgba(255, 140, 120, 0)');
  midGrad.addColorStop(0.5, 'rgba(255, 150, 125, 0.28)');
  midGrad.addColorStop(1, 'rgba(255, 140, 120, 0)');
  pCtx.fillStyle = midGrad;
  pCtx.fillRect(114, 0, 28, 512);

  const petalMap = configureTexture(petalCanvas, true, maxAnisotropy);

  // 2. Luminous Vein Emissive Map (futuristic botanical veins inside petals)
  const veinCanvas = document.createElement('canvas');
  veinCanvas.width = 256;
  veinCanvas.height = 512;
  const vCtx = veinCanvas.getContext('2d')!;
  vCtx.fillStyle = '#000000';
  vCtx.fillRect(0, 0, 256, 512);

  vCtx.strokeStyle = '#ff4b3a';
  vCtx.lineCap = 'round';
  for (let v = -4; v <= 4; v++) {
    const startX = 128 + v * 16;
    vCtx.lineWidth = v === 0 ? 3.2 : 1.4;
    vCtx.globalAlpha = v === 0 ? 0.95 : 0.45;
    vCtx.beginPath();
    vCtx.moveTo(startX, 512);
    vCtx.bezierCurveTo(
      startX + v * 4,
      360,
      128 + v * 10,
      180,
      128 + v * 6,
      10,
    );
    vCtx.stroke();
  }
  vCtx.globalAlpha = 1;
  const petalEmissiveMap = configureTexture(veinCanvas, true, maxAnisotropy);

  // 3. Stem & Leaf Texture
  const stemCanvas = document.createElement('canvas');
  stemCanvas.width = 128;
  stemCanvas.height = 256;
  const sCtx = stemCanvas.getContext('2d')!;
  const sGrad = sCtx.createLinearGradient(0, 256, 0, 0);
  sGrad.addColorStop(0, '#0a1810');
  sGrad.addColorStop(0.5, '#132d1d');
  sGrad.addColorStop(1, '#1d442b');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 24; i++) {
    sCtx.fillStyle =
      i % 2 === 0 ? 'rgba(60, 120, 80, 0.08)' : 'rgba(5, 12, 8, 0.14)';
    sCtx.fillRect(i * 5.5, 0, 2, 256);
  }
  const stemMap = configureTexture(stemCanvas, true, maxAnisotropy);

  // 4. Mossy Night Soil & Garden Floor Texture
  const groundCanvas = document.createElement('canvas');
  groundCanvas.width = 512;
  groundCanvas.height = 512;
  const gCtx = groundCanvas.getContext('2d')!;
  gCtx.fillStyle = '#090c0b';
  gCtx.fillRect(0, 0, 512, 512);

  // Deterministic pseudo-random moss & soil patches
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 2200; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 3 + rand() * 18;
    const isMoss = rand() > 0.48;
    gCtx.fillStyle = isMoss
      ? `rgba(${14 + Math.floor(rand() * 14)}, ${26 + Math.floor(rand() * 18)}, ${18 + Math.floor(rand() * 10)}, 0.16)`
      : `rgba(${10 + Math.floor(rand() * 12)}, ${10 + Math.floor(rand() * 10)}, ${15 + Math.floor(rand() * 14)}, 0.2)`;
    gCtx.beginPath();
    gCtx.arc(x, y, r, 0, Math.PI * 2);
    gCtx.fill();
  }
  const groundMap = configureTexture(groundCanvas, true, maxAnisotropy, 10, 10);

  // 5. Water Ripple Normal Map (linear space)
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = 256;
  normalCanvas.height = 256;
  const nCtx = normalCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;
      const dx =
        Math.cos(u * 3 + Math.sin(v * 2)) * 0.4 +
        Math.cos(u * 5 - v * 3) * 0.25;
      const dy =
        Math.sin(v * 3 + Math.cos(u * 2)) * 0.4 +
        Math.sin(v * 6 + u * 2) * 0.25;
      const nx = Math.max(0, Math.min(255, Math.floor((dx * 0.5 + 0.5) * 255)));
      const ny = Math.max(0, Math.min(255, Math.floor((dy * 0.5 + 0.5) * 255)));
      const idx = (y * 256 + x) * 4;
      nImg.data[idx] = nx;
      nImg.data[idx + 1] = ny;
      nImg.data[idx + 2] = 255;
      nImg.data[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);
  const waterNormalMap = configureTexture(
    normalCanvas,
    false,
    maxAnisotropy,
    6,
    6,
  );

  // 6. Soft Radial Firefly Sprite
  const fireflyCanvas = document.createElement('canvas');
  fireflyCanvas.width = 128;
  fireflyCanvas.height = 128;
  const fCtx = fireflyCanvas.getContext('2d')!;
  const fGrad = fCtx.createRadialGradient(64, 64, 2, 64, 64, 62);
  fGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  fGrad.addColorStop(0.18, 'rgba(255, 235, 195, 0.92)');
  fGrad.addColorStop(0.45, 'rgba(255, 160, 120, 0.34)');
  fGrad.addColorStop(1, 'rgba(255, 80, 60, 0)');
  fCtx.fillStyle = fGrad;
  fCtx.fillRect(0, 0, 128, 128);
  const fireflyMap = configureTexture(fireflyCanvas, true, maxAnisotropy);

  // 7. Subtle Japanese Geometric / Calligraphic Glyph Atlas (2x2 grid)
  const glyphCanvas = document.createElement('canvas');
  glyphCanvas.width = 256;
  glyphCanvas.height = 256;
  const glCtx = glyphCanvas.getContext('2d')!;
  glCtx.clearRect(0, 0, 256, 256);
  glCtx.strokeStyle = 'rgba(255, 230, 220, 0.9)';
  glCtx.fillStyle = 'rgba(255, 230, 220, 0.9)';
  glCtx.lineCap = 'round';

  // Cell (0,0): Enso Zen circle
  glCtx.lineWidth = 4;
  glCtx.beginPath();
  glCtx.arc(64, 64, 34, 0.35, Math.PI * 2 - 0.25);
  glCtx.stroke();

  // Cell (1,0): Stylized Higanbana star crest
  glCtx.lineWidth = 2.5;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    glCtx.beginPath();
    glCtx.moveTo(192, 64);
    glCtx.quadraticCurveTo(
      192 + Math.cos(a + 0.3) * 20,
      64 + Math.sin(a + 0.3) * 20,
      192 + Math.cos(a) * 34,
      64 + Math.sin(a) * 34,
    );
    glCtx.stroke();
  }

  // Cell (0,1): Concentric water ripple crest
  glCtx.lineWidth = 2.5;
  glCtx.beginPath();
  glCtx.arc(64, 192, 14, 0, Math.PI * 2);
  glCtx.stroke();
  glCtx.beginPath();
  glCtx.arc(64, 192, 30, 0.4, Math.PI * 1.6);
  glCtx.stroke();

  // Cell (1,1): Minimalist Kanji-inspired diamond / lantern crest
  glCtx.lineWidth = 3;
  glCtx.beginPath();
  glCtx.moveTo(192, 156);
  glCtx.lineTo(222, 192);
  glCtx.lineTo(192, 228);
  glCtx.lineTo(162, 192);
  glCtx.closePath();
  glCtx.stroke();
  glCtx.beginPath();
  glCtx.arc(192, 192, 7, 0, Math.PI * 2);
  glCtx.fill();

  const glyphAtlasMap = configureTexture(glyphCanvas, true, maxAnisotropy);

  // 8. Granite Stone Texture for Lanterns & Stepping Stones
  const stoneCanvas = document.createElement('canvas');
  stoneCanvas.width = 256;
  stoneCanvas.height = 256;
  const stCtx = stoneCanvas.getContext('2d')!;
  stCtx.fillStyle = '#2a2d34';
  stCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3600; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const v = 25 + Math.floor(rand() * 48);
    stCtx.fillStyle = `rgba(${v}, ${v + 2}, ${v + 6}, 0.35)`;
    stCtx.fillRect(x, y, 2 + rand() * 3, 2 + rand() * 3);
  }
  const stoneMap = configureTexture(stoneCanvas, true, maxAnisotropy, 2, 2);

  // 9. Soft Radial Contact Shadow Map
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const shCtx = shadowCanvas.getContext('2d')!;
  const shGrad = shCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  shGrad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
  shGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.25)');
  shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = configureTexture(shadowCanvas, true, maxAnisotropy);

  return {
    petalMap,
    petalEmissiveMap,
    stemMap,
    groundMap,
    waterNormalMap,
    fireflyMap,
    glyphAtlasMap,
    stoneMap,
    contactShadowMap,
  };
}
