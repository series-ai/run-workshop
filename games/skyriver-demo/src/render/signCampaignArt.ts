import type { MediaAdDefinition, SignMediaContext } from './signMedia';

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
