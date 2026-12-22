import { ConfigService } from '@nestjs/config';
import { Logger, Injectable } from '@nestjs/common';
import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary';

import type { DestroyableStorageProvider } from '@/storage/storage.interface';

const HEALTH_CACHE_TTL_MS = 15_000;
const HEALTH_CHECK_TIMEOUT_MS = 3_000;

const IMAGE_EXTENSIONS = new Set([
  'avif',
  'bmp',
  'gif',
  'heic',
  'heif',
  'jpeg',
  'jpg',
  'png',
  'svg',
  'tiff',
  'webp',
]);

const VIDEO_EXTENSIONS = new Set(['avi', 'm4v', 'mkv', 'mov', 'mp4', 'ogv', 'webm']);

type CloudinaryResourceType = 'raw' | 'image' | 'video';

function inferResourceType(key: string, mimetype?: string): CloudinaryResourceType {
  if (mimetype?.startsWith('image/')) return 'image';
  if (mimetype?.startsWith('video/')) return 'video';

  const ext = key.split('.').pop()?.toLowerCase();
  if (ext && IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (ext && VIDEO_EXTENSIONS.has(ext)) return 'video';

  return 'raw';
}

function stripExtension(key: string): string {
  const lastSlash = key.lastIndexOf('/');
  const lastDot = key.lastIndexOf('.');
  if (lastDot > lastSlash && lastDot > 0) {
    return key.slice(0, lastDot);
  }
  return key;
}

@Injectable()
export class CloudinaryService implements DestroyableStorageProvider {
  private lastHealthyAt = 0;
  private readonly cloudName: string;
  private readonly logger = new Logger(CloudinaryService.name);
  private inFlightHealthCheck: null | Promise<void> = null;

  constructor(private readonly configService: ConfigService) {
    const cloudName = this.configService.get<string>('CLOUDINARY_CLOUD_NAME')?.trim();
    const apiKey = this.configService.get<string>('CLOUDINARY_API_KEY')?.trim();
    const apiSecret = this.configService.get<string>('CLOUDINARY_API_SECRET')?.trim();

    if (!cloudName || !apiKey || !apiSecret) {
      throw new Error(
        'CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are required when STORAGE_PROVIDER is "cloudinary".',
      );
    }

    this.cloudName = cloudName;

    cloudinary.config({
      secure: true,
      api_key: apiKey,
      api_secret: apiSecret,
      cloud_name: cloudName,
    });
  }

  async initialize(): Promise<void> {
    try {
      await this.ping();
      this.lastHealthyAt = Date.now();
    } catch (error) {
      this.logger.warn(
        `Initial Cloudinary check failed for "${this.cloudName}"; continuing startup and retrying on demand: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async healthCheck(): Promise<void> {
    const now = Date.now();
    if (now - this.lastHealthyAt < HEALTH_CACHE_TTL_MS) {
      return;
    }
    if (!this.inFlightHealthCheck) {
      this.inFlightHealthCheck = this.ping()
        .then(() => {
          this.lastHealthyAt = Date.now();
        })
        .finally(() => {
          this.inFlightHealthCheck = null;
        });
    }
    await this.inFlightHealthCheck;
  }

  private async ping(): Promise<void> {
    let timeout: undefined | ReturnType<typeof setTimeout>;
    try {
      await Promise.race([
        cloudinary.api.ping(),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('Cloudinary health check timed out')),
            HEALTH_CHECK_TIMEOUT_MS,
          );
        }),
      ]);
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }

  async upload(file: Buffer, key: string, mimetype: string): Promise<string> {
    if (!key || key.trim() === '') throw new Error('Storage key cannot be empty');
    if (key.includes('..')) throw new Error('Storage key cannot contain path traversal');

    const normalizedKey = key.trim().replace(/^\/+/, '');
    const resourceType = inferResourceType(normalizedKey, mimetype);
    const publicId = resourceType === 'raw' ? normalizedKey : stripExtension(normalizedKey);

    try {
      const result = await new Promise<UploadApiResponse>((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            overwrite: true,
            invalidate: true,
            public_id: publicId,
            use_filename: false,
            unique_filename: false,
            resource_type: resourceType,
          },
          (error, uploadResult) => {
            if (error || !uploadResult) {
              const reason =
                error instanceof Error
                  ? error
                  : new Error(error?.message ?? 'Cloudinary upload returned empty response');
              reject(reason);
              return;
            }
            resolve(uploadResult);
          },
        );
        uploadStream.end(file);
      });

      if (resourceType !== 'raw' && result.format) {
        return `${result.public_id}.${result.format}`;
      }
      return result.public_id;
    } catch (error) {
      this.logger.error(
        `Failed to upload file to Cloudinary: ${error instanceof Error ? error.message : String(error)}`,
        {
          key,
          publicId,
          cloudName: this.cloudName,
          stack: error instanceof Error ? error.stack : undefined,
        },
      );

      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    if (!key || key.trim() === '') return;

    const normalizedKey = key.trim().replace(/^\/+/, '');
    const resourceType = inferResourceType(normalizedKey);
    const publicId = resourceType === 'raw' ? normalizedKey : stripExtension(normalizedKey);

    try {
      await cloudinary.uploader.destroy(publicId, {
        invalidate: true,
        resource_type: resourceType,
      });
    } catch (error) {
      this.logger.warn(
        `Failed to delete file from Cloudinary: ${error instanceof Error ? error.message : String(error)}`,
        {
          key,
          publicId,
          cloudName: this.cloudName,
        },
      );
    }
  }
}
