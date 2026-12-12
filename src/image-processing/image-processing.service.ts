import sharp from 'sharp';
import { Logger, Injectable, BadRequestException } from '@nestjs/common';

export interface ProcessedImage {
  size: number;
  buffer: Buffer;
  mimetype: string;
}

@Injectable()
export class ImageProcessingService {
  private readonly QUALITY = 80;
  private readonly MAX_FRAMES = 120;
  private readonly MAX_DIMENSION = 1024;
  private readonly MAX_PIXELS = 4096 * 4096;
  private readonly logger = new Logger(ImageProcessingService.name);
  private readonly ALLOWED_MIMETYPES = ['image/gif', 'image/png', 'image/jpeg', 'image/webp'];
  private readonly ALLOWED_FORMATS = new Set(['gif', 'png', 'jpeg', 'webp']);

  async processImage(file: Express.Multer.File): Promise<ProcessedImage> {
    // Validate mimetype
    if (!this.ALLOWED_MIMETYPES.includes(file.mimetype)) {
      throw new BadRequestException('Invalid file type. Only JPG, PNG, WebP, and GIF are allowed.');
    }

    try {
      // Read full metadata including frame count & total pixel budget for animated images
      const metadata = await sharp(file.buffer, {
        animated: true,
        limitInputPixels: this.MAX_PIXELS,
      }).metadata();

      if (!metadata.format || !this.ALLOWED_FORMATS.has(metadata.format)) {
        throw new BadRequestException(
          'Invalid file type. Only JPG, PNG, WebP, and GIF are allowed.',
        );
      }

      const pages = metadata.pages ?? 1;
      const frameWidth = metadata.width;
      const frameHeight = metadata.pageHeight ?? metadata.height;

      // Validate image dimensions, frame count, and total pixel budget across all frames
      if (
        !frameWidth ||
        !frameHeight ||
        pages > this.MAX_FRAMES ||
        frameWidth * frameHeight * pages > this.MAX_PIXELS ||
        frameWidth < 50 ||
        frameHeight < 50
      ) {
        throw new BadRequestException(
          'Image dimensions are invalid or exceed the maximum pixel limit.',
        );
      }

      // Validate aspect ratio (prevent banner-like images)
      const aspectRatio = frameWidth / frameHeight;
      if (aspectRatio > 5 || aspectRatio < 0.2) {
        throw new BadRequestException(
          'Invalid aspect ratio. Image dimensions must be between 1:5 and 5:1.',
        );
      }

      // Process all images to WebP (including animated GIFs) with strict pixel limit
      let sharpInstance = sharp(file.buffer, {
        animated: true,
        limitInputPixels: this.MAX_PIXELS,
      }).rotate();

      if (frameWidth > this.MAX_DIMENSION || frameHeight > this.MAX_DIMENSION) {
        sharpInstance = sharpInstance.resize(this.MAX_DIMENSION, this.MAX_DIMENSION, {
          fit: 'inside', // Maintain aspect ratio
          withoutEnlargement: true,
        });
      }

      const processedBuffer = await sharpInstance.webp({ quality: this.QUALITY }).toBuffer();

      return {
        mimetype: 'image/webp',
        buffer: processedBuffer,
        size: processedBuffer.length,
      };
    } catch (error) {
      // Handle out-of-memory errors specifically
      if (
        error instanceof Error &&
        (error.message?.includes('memory') || error.message?.includes('allocation'))
      ) {
        this.logger.error('Out of memory while processing image', error);
        throw new BadRequestException('Image is too large to process. Please use a smaller file.');
      }

      // Re-throw BadRequestException as-is
      if (error instanceof BadRequestException) {
        throw error;
      }

      // Handle unexpected errors (corrupt file, unsupported format, Sharp processing errors)
      this.logger.error('Failed to process image', error);
      throw new BadRequestException('Failed to process image. File may be corrupted.');
    }
  }
}
