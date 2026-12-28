import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const OLED_CANVAS = '#050507';
const publicDir = path.resolve(import.meta.dirname, '../public');
const iconsDir = path.join(publicDir, 'icons');
const logoSvgPath = path.join(publicDir, 'logo.svg');

async function generateIcons() {
  const svgBuffer = fs.readFileSync(logoSvgPath);
  fs.mkdirSync(iconsDir, { recursive: true });

  // Render from 2x supersampled vector source for crisp curves at every target size.
  const renderLogo = (size) =>
    sharp(svgBuffer, { density: 144 }).resize(size, size, {
      kernel: sharp.kernel.lanczos3,
    });

  // iOS Home Screen requires an opaque flattened background (iOS applies its own squircle mask).
  await renderLogo(180)
    .flatten({ background: OLED_CANVAS })
    .png({ compressionLevel: 9 })
    .toFile(path.join(iconsDir, 'apple-touch-icon-180.png'));

  await renderLogo(192)
    .png({ compressionLevel: 9 })
    .toFile(path.join(iconsDir, 'icon-192.png'));

  await renderLogo(512)
    .png({ compressionLevel: 9 })
    .toFile(path.join(iconsDir, 'icon-512.png'));

  // Android adaptive maskable icon: artwork inset to ~72% (368px even integer for exact 72px margins).
  const maskableInnerSize = Math.round((512 * 0.72) / 2) * 2;
  const insetLogo = await renderLogo(maskableInnerSize)
    .flatten({ background: OLED_CANVAS })
    .png()
    .toBuffer();

  const maskableComposite = await sharp({
    create: {
      width: 512,
      height: 512,
      channels: 3,
      background: OLED_CANVAS,
    },
  })
    .composite([{ input: insetLogo, gravity: 'center' }])
    .png()
    .toBuffer();

  await sharp(maskableComposite)
    .flatten({ background: OLED_CANVAS })
    .png({ compressionLevel: 9 })
    .toFile(path.join(iconsDir, 'icon-maskable-512.png'));

  console.log(`Generated PWA icons in ${iconsDir}`);
}

generateIcons().catch((error) => {
  console.error('Failed to generate PWA icons:', error);
  process.exit(1);
});
