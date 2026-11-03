import type { MediaAdDefinition, MediaStaticAdDefinition, SignMediaContext } from './signMedia';

type Ink = SignMediaContext;

function text(ctx: Ink, value: string, x: number, y: number, size: number, color: string,
  weight = 700, family = 'Arial, sans-serif', maxWidth = 460): void {
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `${weight} ${size}px ${family}`;
  const fit = Math.min(1, maxWidth / Math.max(ctx.measureText(value).width, 1));
  ctx.save(); ctx.translate(x, y); ctx.scale(fit, 1); ctx.fillText(value, 0, 0); ctx.restore();
}

function ellipse(ctx: Ink, x: number, y: number, rx: number, ry: number, color: string | CanvasGradient): void {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
}

function line(ctx: Ink, points: readonly number[], color: string, width: number): void {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(points[0]!, points[1]!);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i]!, points[i + 1]!);
  ctx.stroke();
}

function background(ctx: Ink, first: string, second: string): void {
  const gradient = ctx.createLinearGradient(0, 0, 512, 128);
  gradient.addColorStop(0, first); gradient.addColorStop(1, second);
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 512, 128);
}

function bowl(ctx: Ink, x: number, y: number, scale: number, frame: number): void {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  ellipse(ctx, 0, 42, 68, 8, '#4c2015');
  ctx.fillStyle = '#8e2f23'; ctx.beginPath(); ctx.moveTo(-75, -2);
  ctx.bezierCurveTo(-67, 41, -41, 50, 0, 50); ctx.bezierCurveTo(42, 50, 67, 39, 75, -2); ctx.fill();
  ellipse(ctx, 0, -2, 75, 19, '#fff0b9');
  ellipse(ctx, 0, -3, 65, 13, '#c97e25');
  ctx.strokeStyle = '#f9df82'; ctx.lineWidth = 3;
  for (let k = 0; k < 5; k += 1) {
    ctx.beginPath(); ctx.moveTo(-47 + k * 18, -7);
    ctx.bezierCurveTo(-61 + k * 18, 8, -23 + k * 18, -4, -37 + k * 18, 8); ctx.stroke();
  }
  ellipse(ctx, 29, -5, 15, 9, '#fff3c4'); ellipse(ctx, 29, -5, 7, 6, '#f0a51d');
  line(ctx, [-34, -9, -18, -16, -12, -5], '#567647', 6);
  for (let k = 0; k < 3; k += 1) {
    ctx.strokeStyle = '#ffefd1'; ctx.lineWidth = 4; ctx.beginPath();
    const sx = -40 + k * 35;
    ctx.moveTo(sx, -31); ctx.bezierCurveTo(sx - 15, -45, sx + 13, -52, sx + frame * 2, -66); ctx.stroke();
  }
  line(ctx, [-24, -31, 78, -58], '#44251b', 4);
  ctx.restore();
}

function eye(ctx: Ink, x: number, y: number, scale: number, frame: number): void {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  ctx.beginPath(); ctx.moveTo(-130, 0); ctx.bezierCurveTo(-53, -90, 58, -82, 132, 0);
  ctx.bezierCurveTo(52, 77, -52, 76, -130, 0); ctx.closePath();
  ctx.fillStyle = '#b3d9d5'; ctx.fill(); ctx.save(); ctx.clip();
  const ix = 12 + (frame - 1.5) * 5;
  const iris = ctx.createRadialGradient(ix, 0, 7, ix, 0, 66);
  iris.addColorStop(0, '#082b39'); iris.addColorStop(.35, '#70e8dc');
  iris.addColorStop(.7, '#167d91'); iris.addColorStop(1, '#06283b');
  ellipse(ctx, ix, 0, 63, 75, iris);
  for (let i = 0; i < 36; i += 1) {
    const a = i * Math.PI / 18;
    line(ctx, [ix + Math.cos(a) * 28, Math.sin(a) * 32,
      ix + Math.cos(a) * 58, Math.sin(a) * 66], i % 3 === 0 ? '#70d4d1' : '#1d647c', 1.4);
  }
  ellipse(ctx, ix, 0, 19, 46, '#04141f');
  ellipse(ctx, ix - 18, -27, 12, 7, '#e5f9e9'); ctx.restore();
  ctx.strokeStyle = '#288e91'; ctx.lineWidth = 7; ctx.beginPath();
  ctx.moveTo(-130, 0); ctx.bezierCurveTo(-53, -90, 58, -82, 132, 0); ctx.stroke();
  line(ctx, [-139, 0, -126, 0], '#5fe2d3', 3);
  ctx.restore();
}

function profile(ctx: Ink, x: number, y: number, scale: number, color: string, sleeping: boolean): void {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(-38, 90);
  ctx.bezierCurveTo(-35, 55, -7, 51, -8, 31);
  ctx.bezierCurveTo(-66, 1, -58, -79, -6, -90);
  ctx.bezierCurveTo(33, -104, 59, -72, 54, -37);
  ctx.bezierCurveTo(51, -22, 71, -9, 69, -2);
  ctx.lineTo(54, 3); ctx.bezierCurveTo(61, 34, 37, 45, 23, 37);
  ctx.bezierCurveTo(17, 57, 39, 65, 58, 90); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = sleeping ? '#44385b' : '#625473'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(25, -25); ctx.quadraticCurveTo(35, sleeping ? -16 : -30, 45, -23); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(46, 17); ctx.quadraticCurveTo(52, 19, 57, 16); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(-7, -15, 8, 13, -.2, -.8, 2.5); ctx.stroke();
  ctx.restore();
}

function crystal(ctx: Ink, x: number, y: number, scale: number, frame: number): void {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  const points = [[0,-54],[46,-26],[37,38],[0,61],[-39,36],[-47,-24]] as const;
  const shades = ['#a1efe3','#318eaa','#165577','#74c7ce','#1b738a','#73d5dd'];
  for (let k = 0; k < 6; k += 1) {
    const a = points[k]!; const b = points[(k + 1) % 6]!;
    ctx.fillStyle = shades[(k + (frame % 2)) % 6]!;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.fill();
  }
  line(ctx, [0,-54,0,61], '#c7fff1', 1.5);
  ctx.restore();
}

function bottle(ctx: Ink, x: number, y: number, scale: number, oxygen: boolean, frame: number): void {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  const glass = ctx.createLinearGradient(-30, 0, 30, 0);
  glass.addColorStop(0, '#154d61'); glass.addColorStop(.35, '#8cd8d4');
  glass.addColorStop(.55, '#d1efdf'); glass.addColorStop(1, '#2b7c90');
  ctx.fillStyle = glass; ctx.beginPath(); ctx.roundRect(-28, -37, 56, 97, oxygen ? 17 : 10); ctx.fill();
  ctx.fillStyle = '#17495d'; ctx.fillRect(-15, -54, 30, 22);
  ctx.fillStyle = oxygen ? '#cdedd8' : '#e4eed5'; ctx.fillRect(-27, -5, 54, 37);
  text(ctx, oxygen ? 'O₂' : 'H₂O', -22, 22, 24, '#16485b', 800, 'Arial, sans-serif', 45);
  line(ctx, [-19,-27,-19,-12], '#e8fff0', 2);
  ellipse(ctx, 8, -19 - frame * 2, 3, 4, '#b8efe0');
  ctx.restore();
}

function cross(ctx: Ink, x: number, y: number, size: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x - size * .16, y - size * .5, size * .32, size);
  ctx.fillRect(x - size * .5, y - size * .16, size, size * .32);
}

/** Draw one campaign. Each cut keeps the product and message. */
export function drawCampaignFrame(ctx: Ink, ad: MediaAdDefinition, x: number, y: number,
  w: number, h: number, frame: number): void {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.translate(x, y); ctx.scale(w / 512, h / 128);
  switch (ad.category) {
    case 'food':
      background(ctx, '#d76b37', '#f1a34a');
      text(ctx, ad.brandName, 19, 24, 13, '#522c21', 800);
      text(ctx, 'RAMEN', 16, 75, 51, '#fff1ce', 900, 'Arial, sans-serif', 248);
      text(ctx, 'HOT BROTH / 24H', 20, 103, 16, '#522c21', 800);
      text(ctx, ad.priceOrCountdown, 20, 120, 11, '#70402b', 700);
      bowl(ctx, 390, 71, .84, frame);
      break;
    case 'body_mods':
      background(ctx, '#061921', '#104654');
      eye(ctx, 365, 65, 1.1, frame);
      text(ctx, ad.brandName, 19, 24, 14, '#73d8ce', 700);
      text(ctx, 'SEE', 18, 71, 41, '#d4ece2', 800);
      text(ctx, 'MORE.', 18, 110, 41, '#d4ece2', 800);
      line(ctx, [193, 18, 193, 111], '#397478', 1);
      break;
    case 'mood':
      background(ctx, '#443254', '#8e7b97');
      ellipse(ctx, 381, 61, 69, 69, '#b8abb5');
      profile(ctx, 369, 76, .64, '#e4d5ce', frame === 2);
      text(ctx, ad.brandName, 23, 25, 13, '#cab8d6', 600);
      text(ctx, 'MAKE ROOM.', 20, 74, 34, '#f0e4d9', 400, 'Georgia, serif', 285);
      text(ctx, 'A QUIETER MIND', 24, 106, 13, '#d8c6df', 500);
      line(ctx, [24, 87, 65 + frame * 8, 87], '#bd9ac8', 1);
      break;
    case 'memory':
      background(ctx, '#061a28', '#163b4c');
      crystal(ctx, 112, 62, .9, frame);
      text(ctx, ad.brandName, 209, 24, 13, '#79c8d1', 700);
      text(ctx, 'KEEP EVERY', 206, 65, 29, '#cae9df', 500, 'Georgia, serif', 284);
      text(ctx, 'MOMENT.', 206, 102, 36, '#cae9df', 500, 'Georgia, serif', 284);
      line(ctx, [52, 111, 170, 111], '#345e6b', 1);
      break;
    case 'water':
      background(ctx, '#a3c7b7', '#e0e4c5');
      ctx.fillStyle = '#689e9d'; ctx.beginPath(); ctx.moveTo(0, 104);
      ctx.bezierCurveTo(120, 68 + frame * 2, 256, 148, 512, 79); ctx.lineTo(512, 128); ctx.lineTo(0, 128); ctx.fill();
      bottle(ctx, 404, 64, .88, false, frame);
      text(ctx, ad.brandName, 21, 25, 13, '#244f55', 700);
      text(ctx, 'PURE WATER.', 17, 74, 39, '#214f52', 900, 'Arial, sans-serif', 310);
      text(ctx, 'FROM THE OPEN SKY', 22, 102, 14, '#294c50', 700);
      break;
    case 'insurance':
      background(ctx, '#c1d6bd', '#a7c5ac');
      ctx.fillStyle = '#23463c'; ctx.fillRect(0, 0, 142, 128);
      cross(ctx, 71, 64, 67, '#d2dfbf');
      text(ctx, ad.brandName, 161, 24, 14, '#2c5547', 800, 'Arial, sans-serif', 327);
      text(ctx, '60s', 156, 85, 64, '#254b40', 900, 'Arial, sans-serif', 150);
      text(ctx, 'MED-EVAC', 309, 61, 26, '#254b40', 800, 'Arial, sans-serif', 183);
      text(ctx, 'WE COME TO YOU', 310, 83, 12, '#3f6655', 700);
      line(ctx, [162, 103, 486, 103], '#6c9479', 1.5);
      for (let k = 0; k < 4; k += 1) line(ctx, [465 + k * 8, 37, 469 + k * 8, 42, 465 + k * 8, 47], k === frame ? '#254b40' : '#85a88a', 2);
      text(ctx, 'AIR RESCUE / ALL HOURS', 162, 119, 11, '#3f6655', 600, 'monospace');
      break;
    case 'sleep':
      background(ctx, '#191d3c', '#424364');
      ctx.save(); ctx.translate(126, 65); ctx.rotate(-.65);
      profile(ctx, 0, 0, .8, '#a7adc2', true); ctx.restore();
      ellipse(ctx, 62 + frame * 2, 19, 29, 29, '#b6bfca'); ellipse(ctx, 73, 9, 28, 28, '#252944');
      text(ctx, ad.brandName, 262, 23, 12, '#b6b8d0', 500);
      text(ctx, 'REST DEEP.', 257, 75, 35, '#e0ddd6', 400, 'Georgia, serif', 237);
      text(ctx, '8 HOURS. 8 MINUTES.', 264, 107, 12, '#a6abc5', 500);
      break;
    case 'air':
      background(ctx, '#163f46', '#3d7875');
      for (let k = 0; k < 3; k += 1) {
        ctx.strokeStyle = '#528b87'; ctx.lineWidth = 2; ctx.beginPath();
        ctx.moveTo(217, 21 + k * 34); ctx.bezierCurveTo(278, 3 + k * 34, 312, 61 + k * 21, 483, 22 + k * 34 + frame); ctx.stroke();
      }
      bottle(ctx, 409, 64, .88, true, frame);
      text(ctx, ad.brandName, 22, 24, 14, '#c8e6ce', 700);
      text(ctx, 'BREATHE', 17, 74, 44, '#d7e6ce', 800, 'Arial, sans-serif', 300);
      text(ctx, 'BETTER.', 20, 110, 31, '#a7d9c4', 400);
      break;
    case 'vat_protein':
      background(ctx, '#aa4134', '#d26c43');
      ctx.fillStyle = '#e0bc8a'; ctx.beginPath(); ctx.moveTo(307, 32); ctx.lineTo(461, 23);
      ctx.lineTo(488, 101); ctx.lineTo(324, 111); ctx.closePath(); ctx.fill();
      line(ctx, [322, 42, 463, 34], '#7e4936', 3);
      line(ctx, [329 + frame * 2, 49, 341 + frame * 2, 98], '#ecd0a0', 2);
      text(ctx, '50g', 342, 88, 46, '#792d29', 900);
      text(ctx, ad.brandName, 20, 25, 14, '#f2d5a2', 900);
      text(ctx, 'REAL FUEL.', 15, 76, 43, '#f1d6aa', 900, 'Arial, sans-serif', 287);
      text(ctx, 'PURE PROTEIN / EVERY DAY', 21, 106, 12, '#572c24', 800);
      break;
    case 'loyalty':
      background(ctx, '#1e2429', '#313335');
      ctx.strokeStyle = '#b7a77d'; ctx.lineWidth = 2; ctx.beginPath();
      ctx.arc(83, 64, 34, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#ded0a6'; ctx.lineWidth = 2; ctx.beginPath();
      ctx.arc(83, 64, 38, -.9 + frame * .25, -.2 + frame * .25); ctx.stroke();
      text(ctx, '7', 67, 83, 55, '#c5b38b', 400, 'Georgia, serif', 40);
      line(ctx, [142, 25, 142, 103], '#6d6656', 1);
      text(ctx, ad.brandName, 170, 25, 12, '#b7ab8c', 500);
      text(ctx, 'ABOVE IT ALL.', 168, 75, 32, '#ded5bc', 400, 'Georgia, serif', 326);
      text(ctx, 'PRIVATE SKY ACCESS', 172, 106, 12, '#9d957f', 500);
      break;
  }
  ctx.restore();
}

/** Draw a static campaign with its own product, layout, and type treatment. */
export function drawStaticCampaign(ctx: Ink, ad: MediaStaticAdDefinition, x: number, y: number,
  w: number, h: number): void {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.translate(x, y); ctx.scale(w / 512, h / 128);
  switch (ad.creative) {
    case 'dumplings': {
      background(ctx, '#422a1c', '#9b4c26');
      ellipse(ctx, 119, 75, 103, 49, '#261e16');
      ellipse(ctx, 119, 70, 97, 44, '#a86e36');
      ellipse(ctx, 119, 70, 87, 35, '#51351f');
      for (const [cx, cy] of [[77, 65], [137, 49], [157, 86]]) {
        ctx.fillStyle = '#e1b66b'; ctx.beginPath(); ctx.moveTo(cx! - 36, cy! + 11);
        ctx.bezierCurveTo(cx! - 17, cy! - 28, cx! + 15, cy! - 29, cx! + 36, cy! + 10);
        ctx.bezierCurveTo(cx! + 10, cy! + 24, cx! - 11, cy! + 22, cx! - 36, cy! + 11); ctx.fill();
        for (let k = -2; k <= 2; k += 1) line(ctx, [cx! + k * 10, cy! - 7,
          cx! + k * 8, cy! + 7], '#80512b', 1.5);
      }
      text(ctx, 'GOLDEN', 249, 44, 33, '#e6c88c', 500, 'Georgia, serif', 244);
      text(ctx, 'STEAM', 248, 91, 48, '#f0d49a', 800, 'Georgia, serif', 247);
      text(ctx, ad.tagLine, 251, 112, 12, '#d2a765', 700, 'Arial, sans-serif', 238);
      break;
    }
    case 'coffee': {
      background(ctx, '#181c1d', '#403022');
      line(ctx, [18, 106, 494, 106], '#b2834d', 1);
      ellipse(ctx, 383, 104, 79, 11, '#0e171b');
      ctx.fillStyle = '#a66b36'; ctx.beginPath(); ctx.moveTo(327, 45);
      ctx.lineTo(340, 98); ctx.quadraticCurveTo(383, 114, 425, 98); ctx.lineTo(439, 45); ctx.fill();
      ctx.strokeStyle = '#a66b36'; ctx.lineWidth = 10; ctx.beginPath(); ctx.ellipse(444, 69, 17, 19, 0, -1.7, 1.7); ctx.stroke();
      ellipse(ctx, 383, 45, 56, 12, '#d5b77f'); ellipse(ctx, 383, 45, 49, 8, '#1a201e');
      for (let k = 0; k < 3; k += 1) {
        ctx.strokeStyle = '#917953'; ctx.lineWidth = 2; ctx.beginPath();
        ctx.moveTo(359 + k * 24, 28); ctx.bezierCurveTo(346 + k * 24, 15, 370 + k * 24, 16, 361 + k * 24, 3); ctx.stroke();
      }
      text(ctx, ad.brandName, 18, 69, 47, '#d6c395', 400, 'Georgia, serif', 294);
      text(ctx, ad.tagLine, 23, 91, 12, '#a58c62', 500, 'Arial, sans-serif', 283);
      text(ctx, ad.priceOrCountdown, 23, 121, 10, '#997956', 600, 'monospace');
      break;
    }
    case 'signal': {
      background(ctx, '#6e2924', '#291d20');
      for (let k = 0; k < 14; k += 1) {
        const height = 19 + ((k * 23) % 61);
        ctx.fillStyle = k % 4 === 0 ? '#d1a66f' : '#954f37';
        ctx.fillRect(300 + k * 13, 101 - height, 6, height);
      }
      line(ctx, [290, 107, 484, 107], '#b4784d', 1);
      text(ctx, ad.brandName, 17, 76, 61, '#e0bf8b', 900, 'Arial, sans-serif', 275);
      text(ctx, ad.tagLine, 23, 106, 13, '#c18d5c', 700, 'monospace', 265);
      text(ctx, 'V / 08', 24, 24, 11, '#d0a36b', 700, 'monospace');
      break;
    }
    case 'hand': {
      background(ctx, '#0c262b', '#183e40');
      ctx.save(); ctx.translate(103, 68); ctx.rotate(-0.18);
      ctx.fillStyle = '#a58d62'; ctx.beginPath(); ctx.moveTo(-36, -9); ctx.lineTo(27, -9);
      ctx.lineTo(36, 36); ctx.lineTo(16, 56); ctx.lineTo(-23, 52); ctx.lineTo(-43, 20); ctx.closePath(); ctx.fill();
      for (let finger = 0; finger < 4; finger += 1) {
        const fx = -35 + finger * 19, top = -52 - (finger === 1 || finger === 2 ? 10 : 0);
        ctx.fillStyle = '#b7a174'; ctx.fillRect(fx, top, 14, -top - 5);
        for (let joint = top + 15; joint < -8; joint += 17) line(ctx, [fx, joint, fx + 14, joint], '#3b554e', 2);
      }
      line(ctx, [-35, 6, -61, -12, -68, -1, -45, 27], '#b7a174', 13);
      line(ctx, [-22, 11, 12, 11, 19, 29, 4, 40, -19, 32], '#4a6256', 3);
      ctx.restore();
      text(ctx, ad.brandName, 208, 76, 48, '#d7c699', 900, 'Arial, sans-serif', 283);
      text(ctx, ad.tagLine, 211, 104, 13, '#9ab3a0', 700, 'monospace', 278);
      text(ctx, ad.priceOrCountdown, 212, 25, 13, '#9d8a59', 700, 'monospace');
      break;
    }
    case 'hearing': {
      background(ctx, '#25282a', '#0e292e');
      profile(ctx, 401, 73, 0.61, '#766953', false);
      ctx.strokeStyle = '#bf9d65'; ctx.lineWidth = 8; ctx.beginPath();
      ctx.ellipse(395, 49, 32, 36, -0.15, 3.1, 6.1); ctx.stroke();
      ctx.fillStyle = '#173d40'; ctx.fillRect(376, 47, 18, 31);
      for (let ring = 0; ring < 3; ring += 1) {
        ctx.strokeStyle = '#5d8e83'; ctx.lineWidth = 2; ctx.beginPath();
        ctx.arc(421, 64, 31 + ring * 13, -0.8, 0.8); ctx.stroke();
      }
      text(ctx, ad.brandName, 17, 77, 69, '#d4bd89', 400, 'Georgia, serif', 287);
      text(ctx, ad.tagLine, 23, 105, 15, '#779f91', 700, 'Arial, sans-serif', 277);
      text(ctx, ad.priceOrCountdown, 24, 24, 11, '#a38b60', 600, 'monospace');
      break;
    }
    case 'tape': {
      background(ctx, '#a16835', '#71432c');
      ctx.save(); ctx.translate(382, 67); ctx.rotate(-0.09);
      ctx.fillStyle = '#252827'; ctx.beginPath(); ctx.roundRect(-92, -47, 184, 94, 7); ctx.fill();
      ctx.fillStyle = '#c4ab78'; ctx.fillRect(-80, -36, 160, 49);
      for (const side of [-1, 1]) { ellipse(ctx, side * 47, -10, 19, 19, '#3e3e33'); ellipse(ctx, side * 47, -10, 7, 7, '#c4ab78'); }
      ctx.fillStyle = '#5f6048'; ctx.fillRect(-26, -20, 52, 17);
      line(ctx, [-52, 39, -39, 21, 39, 21, 52, 39], '#8b8a65', 2);
      for (const side of [-1, 1]) ellipse(ctx, side * 80, 35, 2, 2, '#b69c68');
      ctx.restore();
      text(ctx, ad.brandName, 17, 63, 39, '#f0d7a2', 900, 'Arial, sans-serif', 269);
      text(ctx, ad.tagLine, 22, 91, 12, '#e0b577', 700, 'monospace', 254);
      text(ctx, ad.priceOrCountdown, 23, 115, 11, '#3e2c20', 700, 'monospace');
      break;
    }
    case 'cartridges': {
      background(ctx, '#101c26', '#183d45');
      for (let row = 2; row >= 0; row -= 1) {
        const cx = 388 - row * 19, cy = 78 - row * 17;
        ctx.fillStyle = row === 0 ? '#b58e56' : '#5b7367';
        ctx.beginPath(); ctx.moveTo(cx - 74, cy - 20); ctx.lineTo(cx + 65, cy - 28);
        ctx.lineTo(cx + 80, cy + 20); ctx.lineTo(cx - 59, cy + 28); ctx.closePath(); ctx.fill();
        line(ctx, [cx - 54, cy - 9, cx + 49, cy - 15, cx + 57, cy + 8, cx - 46, cy + 14, cx - 54, cy - 9], '#233b40', 2);
        for (let pin = 0; pin < 7; pin += 1) line(ctx, [cx - 34 + pin * 12, cy + 19, cx - 31 + pin * 12, cy + 26], '#d0b47c', 3);
      }
      text(ctx, ad.brandName, 17, 70, 55, '#c6c9aa', 800, 'Arial, sans-serif', 263);
      text(ctx, ad.tagLine, 23, 99, 14, '#71a49a', 700, 'monospace', 253);
      text(ctx, ad.priceOrCountdown, 23, 119, 11, '#9b9f7c', 600, 'monospace');
      break;
    }
    case 'reservoir': {
      background(ctx, '#172c2b', '#36554a');
      ctx.fillStyle = '#586d52'; ctx.beginPath(); ctx.moveTo(241, 103); ctx.lineTo(330, 20);
      ctx.lineTo(369, 57); ctx.lineTo(404, 14); ctx.lineTo(511, 100); ctx.closePath(); ctx.fill();
      line(ctx, [301, 49, 330, 20, 353, 42, 369, 57, 404, 14, 430, 41], '#abb084', 2);
      for (let row = 0; row < 5; row += 1) {
        ctx.strokeStyle = row % 2 === 0 ? '#93a97d' : '#6b8d76'; ctx.lineWidth = 2; ctx.beginPath();
        ctx.moveTo(252 + row * 8, 86 + row * 7); ctx.bezierCurveTo(330, 67 + row * 10, 394, 111 - row * 2, 512, 87 + row * 9); ctx.stroke();
      }
      text(ctx, ad.brandName, 18, 51, 37, '#d5c79b', 500, 'Georgia, serif', 285);
      text(ctx, ad.tagLine, 23, 79, 16, '#a3b292', 500, 'Arial, sans-serif', 248);
      text(ctx, 'SOURCE / 04', 24, 112, 11, '#b89964', 600, 'monospace');
      break;
    }
    case 'rescue': {
      background(ctx, '#123a3c', '#09272e');
      for (let k = 0; k < 6; k += 1) line(ctx, [272 + k * 35, 117, 308 + k * 25, 12], '#205457', 1);
      ctx.save(); ctx.translate(381, 62); ctx.rotate(-0.17);
      ctx.fillStyle = '#bcac76'; ctx.beginPath();
      for (const [px, py] of [[-13,-34],[14,-34],[24,-10],[72,14],[73,27],[19,17],[11,41],[-10,41],[-17,17],[-73,27],[-72,14],[-24,-10]]) {
        if (px === -13) ctx.moveTo(px!, py!); else ctx.lineTo(px!, py!);
      }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#153c40'; ctx.fillRect(-12, -25, 24, 15);
      for (const side of [-1, 1]) { ctx.fillStyle = '#48664f'; ctx.fillRect(side * 51 - 6, 1, 12, 35); }
      ctx.restore();
      text(ctx, ad.brandName, 21, 25, 14, '#9dba9b', 700, 'Arial, sans-serif', 239);
      text(ctx, 'AIR', 16, 70, 45, '#dbcea2', 900);
      text(ctx, 'RESCUE', 18, 109, 40, '#dbcea2', 900, 'Arial, sans-serif', 242);
      text(ctx, '24 / 7', 367, 117, 12, '#89a38a', 700, 'monospace');
      break;
    }
    case 'capsule': {
      background(ctx, '#30282d', '#1a252b');
      ctx.fillStyle = '#756956'; ctx.beginPath(); ctx.roundRect(240, 35, 245, 69, 34); ctx.fill();
      ctx.fillStyle = '#10232b'; ctx.beginPath(); ctx.roundRect(249, 42, 213, 49, 25); ctx.fill();
      line(ctx, [274, 82, 432, 82, 444, 64], '#bcaa80', 5);
      ellipse(ctx, 288, 69, 14, 10, '#a89a76');
      ctx.fillStyle = '#5e756a'; ctx.beginPath(); ctx.moveTo(301, 71); ctx.lineTo(352, 62);
      ctx.lineTo(397, 76); ctx.lineTo(431, 78); ctx.lineTo(431, 83); ctx.lineTo(300, 83); ctx.fill();
      text(ctx, ad.brandName, 22, 77, 68, '#c9b88f', 400, 'Georgia, serif', 203);
      text(ctx, ad.tagLine, 27, 105, 12, '#9b9d8a', 500, 'Arial, sans-serif', 202);
      text(ctx, ad.priceOrCountdown, 251, 24, 11, '#899b92', 500, 'monospace');
      break;
    }
    case 'mask': {
      background(ctx, '#a27937', '#70532e');
      ctx.save(); ctx.translate(391, 66);
      line(ctx, [-48, -14, -78, -26, -76, 23, -44, 29], '#433f2f', 7);
      line(ctx, [48, -14, 78, -26, 76, 23, 44, 29], '#433f2f', 7);
      ctx.fillStyle = '#d1ba80'; ctx.beginPath(); ctx.moveTo(-51, -24); ctx.lineTo(0, -43);
      ctx.lineTo(51, -24); ctx.lineTo(42, 32); ctx.lineTo(0, 49); ctx.lineTo(-42, 32); ctx.closePath(); ctx.fill();
      for (const side of [-1, 1]) { ellipse(ctx, side * 35, 10, 26, 27, '#3b4b3f'); ellipse(ctx, side * 35, 10, 19, 20, '#8f8d60'); }
      for (let slot = 0; slot < 5; slot += 1) line(ctx, [-14 + slot * 7, -23, -14 + slot * 7, 10], '#4e5b44', 3);
      ctx.restore();
      text(ctx, ad.brandName, 17, 70, 60, '#172b2b', 900, 'Arial, sans-serif', 278);
      text(ctx, ad.tagLine, 23, 99, 15, '#2b3c30', 800, 'monospace', 271);
      text(ctx, ad.priceOrCountdown, 24, 24, 12, '#d8c183', 700, 'monospace');
      break;
    }
    case 'protein': {
      background(ctx, '#a2432e', '#562820');
      ctx.save(); ctx.translate(392, 68); ctx.rotate(0.11);
      ctx.fillStyle = '#c2a16a'; ctx.beginPath(); ctx.roundRect(-87, -49, 176, 97, 8); ctx.fill();
      ctx.fillStyle = '#603d29'; ctx.beginPath(); ctx.ellipse(0, 0, 65, 33, -0.15, 0, Math.PI * 2); ctx.fill();
      for (let cut = 0; cut < 4; cut += 1) line(ctx, [-45 + cut * 25, -20, -26 + cut * 25, 22], '#a57744', 5);
      ctx.fillStyle = '#514d32'; ctx.fillRect(-79, 31, 156, 10);
      ctx.restore();
      text(ctx, ad.brandName, 20, 27, 19, '#d6b477', 900, 'Arial, sans-serif', 268);
      text(ctx, 'GROW', 17, 74, 44, '#f0d19a', 900, 'Arial, sans-serif', 259);
      text(ctx, 'STRONG', 18, 113, 40, '#f0d19a', 900, 'Arial, sans-serif', 263);
      break;
    }
    case 'card': {
      background(ctx, '#121e20', '#252c28');
      ctx.save(); ctx.translate(392, 69); ctx.rotate(-0.17);
      ctx.fillStyle = '#3a4236'; ctx.fillRect(-82, -43, 164, 86);
      line(ctx, [-72, -33, 72, -33, 72, 33, -72, 33, -72, -33], '#aa9868', 1);
      ctx.fillStyle = '#a18b58'; ctx.fillRect(-57, -7, 24, 21);
      line(ctx, [-50, -7, -50, 14, -40, 14, -40, -7], '#4d563e', 1);
      for (let digit = 0; digit < 6; digit += 1) line(ctx, [-16 + digit * 12, 20, -9 + digit * 12, 20], '#a18b58', 2);
      ctx.strokeStyle = '#b5a373'; ctx.lineWidth = 2; ctx.beginPath();
      ctx.moveTo(29, -20); ctx.lineTo(45, 11); ctx.lineTo(13, 11); ctx.closePath(); ctx.stroke();
      ctx.restore();
      text(ctx, ad.brandName, 17, 77, 70, '#c2b080', 400, 'Georgia, serif', 268);
      text(ctx, ad.tagLine, 24, 103, 13, '#8d9374', 400, 'Arial, sans-serif', 255);
      text(ctx, ad.priceOrCountdown, 24, 24, 10, '#a28c60', 500, 'monospace', 253);
      break;
    }
    case 'quiet': {
      background(ctx, '#262526', '#4e3326');
      for (let radius = 20; radius <= 66; radius += 12) {
        ctx.strokeStyle = radius % 24 === 20 ? '#c08c4c' : '#7e6542'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(399, 65, radius, -1.12, 1.12); ctx.stroke();
        ctx.beginPath(); ctx.arc(399, 65, radius, 2.02, 4.26); ctx.stroke();
      }
      ellipse(ctx, 399, 65, 12, 12, '#d0b079');
      text(ctx, ad.brandName, 17, 70, 62, '#d6bb87', 800, 'Arial, sans-serif', 282);
      text(ctx, ad.tagLine, 23, 100, 15, '#a69d7b', 500, 'Arial, sans-serif', 267);
      text(ctx, ad.priceOrCountdown, 24, 24, 11, '#9a784d', 700, 'monospace');
      break;
    }
    case 'can': {
      background(ctx, '#173d3e', '#0e292d');
      ctx.save(); ctx.translate(397, 65); ctx.rotate(0.08);
      const foil = ctx.createLinearGradient(-29, 0, 29, 0);
      foil.addColorStop(0, '#797b5d'); foil.addColorStop(0.32, '#d0bf8b');
      foil.addColorStop(0.58, '#b4ad7d'); foil.addColorStop(1, '#535f4b');
      ctx.fillStyle = foil; ctx.fillRect(-30, -47, 60, 97);
      ellipse(ctx, 0, -47, 30, 8, '#a9a77c'); ellipse(ctx, 0, -47, 24, 5, '#4f6251');
      ctx.fillStyle = '#a25332'; ctx.fillRect(-30, -23, 60, 55);
      text(ctx, 'CS', -21, 14, 27, '#dbbc7e', 900, 'Arial, sans-serif', 44);
      for (const [dx, dy] of [[-19, -31], [18, -35], [-13, 40], [21, 41]]) ellipse(ctx, dx!, dy!, 2, 3, '#b8ba8b');
      ctx.restore();
      text(ctx, 'CINDER', 20, 59, 39, '#c8b584', 900, 'Arial, sans-serif', 279);
      text(ctx, 'SPRING', 20, 97, 39, '#b3794a', 900, 'Arial, sans-serif', 279);
      text(ctx, ad.tagLine, 24, 118, 11, '#8ba38a', 600, 'monospace', 270);
      break;
    }
    case 'club': {
      background(ctx, '#261e25', '#3e2926');
      for (let arch = 0; arch < 5; arch += 1) {
        const inset = arch * 11;
        ctx.strokeStyle = arch % 2 === 0 ? '#a17b4c' : '#65503a'; ctx.lineWidth = 3; ctx.beginPath();
        ctx.moveTo(294 + inset, 128); ctx.lineTo(294 + inset, 67);
        ctx.bezierCurveTo(294 + inset, 5 + inset, 481 - inset, 5 + inset, 481 - inset, 67);
        ctx.lineTo(481 - inset, 128); ctx.stroke();
      }
      ctx.fillStyle = '#111b20'; ctx.fillRect(358, 60, 61, 68);
      line(ctx, [377, 69, 397, 69, 397, 128, 377, 128, 377, 69], '#a88b59', 1);
      text(ctx, 'AFTER', 20, 55, 40, '#c8b78c', 400, 'Georgia, serif', 257);
      text(ctx, 'HOURS', 20, 96, 40, '#c8b78c', 400, 'Georgia, serif', 257);
      text(ctx, ad.tagLine, 25, 117, 11, '#a68758', 600, 'Arial, sans-serif', 249);
      break;
    }
  }
  ctx.restore();
}

/** Use one large product or face on each floating display. */
export function drawCampaignHologram(ctx: Ink, ad: MediaAdDefinition, x: number, y: number,
  w: number, h: number, frame: number): void {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.translate(x, y); ctx.scale(w / 256, h / 256);
  ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, 256, 256);
  switch (ad.category) {
    case 'food': bowl(ctx, 128, 132, 1.25, frame); break;
    case 'body_mods': eye(ctx, 128, 122, .8, frame); break;
    case 'mood': profile(ctx, 119, 126, 1.12, '#b8a6d2', false); break;
    case 'memory': crystal(ctx, 128, 121, 1.48, frame); break;
    case 'water': bottle(ctx, 128, 119, 1.65, false, frame); break;
    case 'insurance':
      profile(ctx, 112, 128, 1.05, '#6aaa96', false);
      cross(ctx, 187, 166, 47, '#c8e1b8'); break;
    case 'sleep':
      ctx.save(); ctx.translate(128, 126); ctx.rotate(-.45);
      profile(ctx, 0, 0, 1.1, '#aaaacb', true); ctx.restore(); break;
    case 'air': bottle(ctx, 128, 119, 1.65, true, frame); break;
    case 'vat_protein':
      ctx.fillStyle = '#b97858'; ctx.fillRect(49, 48, 158, 151);
      text(ctx, '50g', 67, 146, 71, '#edc797', 900); break;
    case 'loyalty':
      ellipse(ctx, 128, 121, 78, 78, '#6c624c');
      ellipse(ctx, 128, 121, 73, 73, '#000000');
      text(ctx, '7', 94, 162, 119, '#c3b28c', 400, 'Georgia, serif'); break;
  }
  text(ctx, ad.brandName, 22, 237, 16, '#b5d3cf', 700, 'Arial, sans-serif', 212);
  ctx.restore();
}
