import sharp from 'sharp';
import { BadRequestException } from '@nestjs/common';

import { ImageProcessingService } from '@/image-processing/image-processing.service';

describe('ImageProcessingService', () => {
  const service = new ImageProcessingService();

  it('rejects spoofed SVG payloads even when mimetype claims image/png', async () => {
    const svgBuffer = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="red"/></svg>',
    );
    const file = {
      buffer: svgBuffer,
      mimetype: 'image/png',
      size: svgBuffer.length,
    } as Express.Multer.File;

    await expect(service.processImage(file)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('converts a valid PNG image to WebP', async () => {
    const pngBuffer = await sharp({
      create: {
        width: 100,
        height: 100,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const result = await service.processImage({
      buffer: pngBuffer,
      mimetype: 'image/png',
      size: pngBuffer.length,
    } as Express.Multer.File);

    expect(result.mimetype).toBe('image/webp');
    expect(result.size).toBeGreaterThan(0);
    const outMeta = await sharp(result.buffer).metadata();
    expect(outMeta.format).toBe('webp');
  });
});
