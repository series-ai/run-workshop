import * as THREE from 'three';

export interface ArtRect { readonly u0: number; readonly v0: number; readonly u1: number; readonly v1: number; }
export interface WorkshopArt {
  readonly ads: THREE.CanvasTexture;
  readonly adRects: readonly ArtRect[];
  dispose(): void;
}

type Ink = CanvasRenderingContext2D;

function canvas(width: number, height: number): [HTMLCanvasElement, Ink] {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const ctx = element.getContext('2d');
  if (!ctx) throw new Error('The artwork canvas is unavailable.');
  return [element, ctx];
}

function type(ctx: Ink, label: string, x: number, y: number, size: number, color: string,
  weight = 700, font = 'Arial, sans-serif'): void {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.fillText(label, x, y);
}

function rule(ctx: Ink, x: number, y: number, width: number, color: string, height = 2): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, width, height);
}

function optic(ctx: Ink): void {
  ctx.save();
  ctx.translate(263, 492);
  ctx.rotate(-0.22);
  ctx.fillStyle = '#101a22';
  ctx.fillRect(-155, -95, 278, 190);
  ctx.fillStyle = '#3b4e58';
  ctx.fillRect(-143, -83, 234, 165);
  ctx.fillStyle = '#091218';
  ctx.fillRect(-93, -71, 124, 142);
  for (let i = 0; i < 12; i += 1) {
    rule(ctx, -145 + i * 9, -92, 4, '#829196', 184);
  }
  for (const [radius, color] of [[112, '#090f13'], [98, '#60747a'], [84, '#1c2e38'], [69, '#080f16'], [49, '#244c61'], [32, '#18354b']] as const) {
    ctx.beginPath(); ctx.ellipse(102, 0, radius * 0.38, radius, 0, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
  }
  ctx.strokeStyle = '#9dd1d2'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(103, 0, 14, 42, 0, -1.8, -0.2); ctx.stroke();
  ctx.fillStyle = '#d08a3d'; ctx.fillRect(-88, 50, 76, 12);
  ctx.restore();
}

function filters(ctx: Ink): void {
  ctx.save(); ctx.translate(253, 493); ctx.rotate(-0.12);
  for (let i = -1; i <= 1; i += 1) {
    const x = i * 104;
    ctx.fillStyle = '#111c27'; ctx.fillRect(x - 41, -122 + i * 19, 82, 252);
    ctx.fillStyle = '#b0b7ac'; ctx.fillRect(x - 35, -113 + i * 19, 70, 227);
    for (let fin = 0; fin < 25; fin += 1) rule(ctx, x - 32, -105 + fin * 8.5 + i * 19, 64, fin % 3 ? '#495e63' : '#ddd9c1', 3);
    ctx.fillStyle = '#172d3c'; ctx.beginPath(); ctx.ellipse(x, -119 + i * 19, 41, 14, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#7daba9'; ctx.lineWidth = 3; ctx.stroke();
    rule(ctx, x - 28, 95, 56, '#c08749', 19);
  }
  ctx.restore();
}

function loader(ctx: Ink): void {
  ctx.save(); ctx.translate(240, 560);
  ctx.fillStyle = '#152329';
  ctx.fillRect(-115, 35, 240, 70);
  ctx.fillStyle = '#31484d'; ctx.fillRect(-90, -10, 140, 65);
  ctx.fillStyle = '#cf5e30';
  ctx.beginPath(); ctx.moveTo(-12, 10); ctx.lineTo(34, -130); ctx.lineTo(83, -116); ctx.lineTo(42, 38); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(49, -130); ctx.lineTo(155, -217); ctx.lineTo(175, -181); ctx.lineTo(78, -94); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#182b30';
  for (const [x, y, r] of [[20, 8, 24], [62, -121, 27], [162, -199, 20]] as const) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#849594'; ctx.lineWidth = 5; ctx.stroke();
  }
  ctx.fillRect(155, -210, 14, -65); ctx.fillRect(155, -274, 68, 13);
  ctx.fillStyle = '#d6d1ad'; ctx.fillRect(-66, -1, 57, 26);
  for (let i = 0; i < 11; i += 1) rule(ctx, -106 + i * 20, 48, 7, '#81918e', 42);
  ctx.restore();
}

/** Build the static campaign atlas once. */
export function createWorkshopArt(): WorkshopArt {
  const [adCanvas, ads] = canvas(1536, 1024);
  for (let index = 0; index < 3; index += 1) {
    ads.save(); ads.translate(index * 512, 0);
    ads.fillStyle = index === 1 ? '#16314b' : '#d5c7a2'; ads.fillRect(0, 0, 512, 1024);
    const dark = index === 1 ? '#e0d5b2' : '#182b31';
    rule(ads, 26, 32, 460, index === 1 ? '#b8a67e' : '#283d43', 9);
    type(ads, ['KERN', 'ATMOS', 'VECTOR'][index]!, 28, 105, 65, dark, 800, 'Arial, sans-serif');
    type(ads, ['OPTICAL SYSTEMS', 'CLEAN AIR SYSTEMS', 'INDUSTRIAL SYSTEMS'][index]!, 30, 142, 20, dark, 600, 'monospace');
    type(ads, ['SEE THE', 'BREATHE', 'BUILT FOR'][index]!, 28, 238, 64, dark, 800);
    type(ads, ['NEXT SHIFT.', 'EVERY LEVEL.', 'THE LONG SHIFT.'][index]!, 28, 308, index === 2 ? 45 : 53, dark, 800);
    if (index === 0) optic(ads); else if (index === 1) filters(ads); else loader(ads);
    rule(ads, 28, 772, 456, index === 1 ? '#7c969c' : '#344b4f');
    type(ads, ['ORBITAL 85', 'A-24 / FILTER ARRAY', 'LOAD SERIES 04'][index]!, 30, 827, 29, dark, 700, 'monospace');
    type(ads, ['120× / LOW-LIGHT OPTICS', '96.8% PARTICLE CAPTURE', 'PRECISION UNDER PRESSURE'][index]!, 30, 868, 20, dark, 600, 'monospace');
    type(ads, ['FIELD TESTED SINCE 1985', 'SERVICE ON LEVEL 29', 'MERIDIAN WORKS / BAY 03'][index]!, 30, 923, 16, dark, 500, 'monospace');
    for (let line = 0; line < 27; line += 1) rule(ads, 30 + line * 5.1, 954, line % 4 === 0 ? 3 : 1, dark, 25);
    type(ads, `0${index + 1} / 86`, 368, 976, 18, dark, 500, 'monospace');
    ads.restore();
  }
  const adTexture = new THREE.CanvasTexture(adCanvas);
  for (const texture of [adTexture]) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
  }
  return {
    ads: adTexture,
    adRects: [0, 1, 2].map(i => ({ u0: i / 3, u1: (i + 1) / 3, v0: 0, v1: 1 })),
    dispose() { adTexture.dispose(); },
  };
}
