import sharp from 'sharp';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const svgBuffer = readFileSync(resolve('public/icon.svg'));

const sizes = [16, 48, 128];

for (const size of sizes) {
  await sharp(svgBuffer)
    .resize(size, size)
    .png()
    .toFile(`public/icon-${size}.png`);
  console.log(`Generated icon-${size}.png`);
}
