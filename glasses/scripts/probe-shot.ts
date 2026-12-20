import { loadImage, createCanvas } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";

const src = process.argv[2];
const dst = process.argv[3];
const img = await loadImage(src);
const c = createCanvas(img.width, img.height);
const ctx = c.getContext("2d");
ctx.drawImage(img, 0, 0);
const d = ctx.getImageData(0, 0, img.width, img.height);
// G2 framebuffer: RGB is pure green for lit pixels; brightness lives in alpha.
const out = createCanvas(img.width * 2, img.height * 2);
const octx = out.getContext("2d");
octx.fillStyle = "#000";
octx.fillRect(0, 0, out.width, out.height);
const oimg = octx.createImageData(img.width, img.height);
for (let i = 0; i < img.width * img.height; i++) {
  const a = d.data[i * 4 + 3];
  const v = Math.round((a / 255) * 255);
  oimg.data[i * 4] = v;
  oimg.data[i * 4 + 1] = v;
  oimg.data[i * 4 + 2] = v;
  oimg.data[i * 4 + 3] = 255;
}
const tmp = createCanvas(img.width, img.height);
tmp.getContext("2d").putImageData(oimg, 0, 0);
octx.imageSmoothingEnabled = false;
octx.drawImage(tmp, 0, 0, out.width, out.height);
writeFileSync(dst, out.toBuffer("image/png"));
console.log("wrote", dst, img.width, "x", img.height);
