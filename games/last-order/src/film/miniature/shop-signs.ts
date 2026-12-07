import { pushSplatRaw } from "../../splat/splat-buffer";
import { SPLAT_GROUP_ID, type SplatBuffers, type Vec3Tuple } from "../../splat/types";
import lettering from "./shop-signs.png?inline";

const signs = [
  { x: -3.38, y: 3.02, z: 5.05, wall: -4.12, width: .42, height: 1.27, light: .080 },
  { x: 3.08, y: 3.35, z: 1.63, wall: 3.8, width: .48, height: 1.03, light: .096 },
  { x: -.98, y: 3.84, z: -14.7, wall: -3.85, width: .65, height: 1.87, light: .24 },
] as const;

export async function mountShopSigns(frame: SplatBuffers) {
  const image = new Image();
  image.src = lettering;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  const ink = context.getImageData(0, 0, image.width, image.height).data;
  const sample = (x: number, y: number, z: number, sx: number, sy: number, sz: number, rgb: Vec3Tuple) =>
    pushSplatRaw(frame, x,y,z, sx,sy,sz, 0,0,0,1, ...rgb, .96, SPLAT_GROUP_ID.alley, true);
  const housing: Vec3Tuple = [.045,.052,.067];
  for (const [index, sign] of signs.entries()) {
    const { x, y, z, wall, width, height, light } = sign;
    const rows = 100, cols = 41;
    const dx = width/cols, dy = height/rows;
    for (let r=0; r<rows; r++) {
      const py = y+height/2-(r+.5)*dy;
      for (let c=0; c<cols; c++) {
        const px=x-width/2+(c+.5)*dx;
        const k=4*(Math.floor((r+.5)/rows*image.height)*image.width + index*64 + Math.floor((c+.5)/cols*64));
        const gain = light*(.84+.16*Math.sin((r+.5)/rows*Math.PI));
        const rgb = [0,1,2].map(ch=>gain*(ink[k+ch]!/255)**2.2) as [number,number,number];
        sample(px,py,z, dx,dy,.008,rgb);
        if (r%3===0 && c%3===0) sample(px,py,z-.13, dx*3,dy*3,.014,housing);
      }
      for (const side of [-1,1]) sample(x+side*(width/2+.008),py,z-.065, .014,dy,.085,housing);
    }
    for (const offset of [-.31,.32]) {
      const length=wall-x, count=Math.ceil(Math.abs(length)/.038);
      for(let i=0;i<count;i++) sample(x+(i+.5)/count*length,y+height*offset,z-.102,
        Math.abs(length)/count,.020,.024,housing);
    }
  }
}
