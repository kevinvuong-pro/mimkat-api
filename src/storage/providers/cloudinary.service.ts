import { ConfigService } from '@nestjs/config';
import { Logger, Injectable } from '@nestjs/common';
import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary';

import type { StorageObjectOptions, DestroyableStorageProvider } from '@/storage/storage.interface';

const DOWNLOAD_TIMEOUT_MS = 15_000;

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

  async upload(
    file: Buffer,
    key: string,
    mimetype: string,
    options?: StorageObjectOptions,
  ): Promise<string> {
    if (!key || key.trim() === '') throw new Error('Storage key cannot be empty');
    if (key.includes('..')) throw new Error('Storage key cannot contain path traversal');

    const normalizedKey = key.trim().replace(/^\/+/, '');
    const resourceType = inferResourceType(normalizedKey, mimetype);
    const publicId = resourceType === 'raw' ? normalizedKey : stripExtension(normalizedKey);
    const deliveryType = options?.visibility === 'private' ? 'authenticated' : undefined;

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
            ...(deliveryType ? { type: deliveryType } : {}),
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

  getPrivateUrl(key: string, mimetype?: string): Promise<string> {
    const normalizedKey = key.trim().replace(/^\/+/, '');
    const resourceType = inferResourceType(normalizedKey, mimetype);
    const publicId = resourceType === 'raw' ? normalizedKey : stripExtension(normalizedKey);
    const format =
      resourceType === 'raw' ? undefined : normalizedKey.split('.').pop()?.toLowerCase();

    return Promise.resolve(
      cloudinary.utils.private_download_url(publicId, format ?? '', {
        type: 'authenticated',
        resource_type: resourceType,
        expires_at: Math.floor(Date.now() / 1000) + 300,
      }),
    );
  }

  async download(key: string, options?: StorageObjectOptions): Promise<Buffer> {
    const normalizedKey = key.trim().replace(/^\/+/, '');
    const resourceType = inferResourceType(normalizedKey, options?.mimetype);
    const publicId = resourceType === 'raw' ? normalizedKey : stripExtension(normalizedKey);
    const deliveryType = options?.visibility === 'private' ? 'authenticated' : 'upload';

    const fetchWithDeliveryType = async (type: 'upload' | 'authenticated') => {
      const url = cloudinary.url(publicId, {
        type,
        secure: true,
        sign_url: true,
        resource_type: resourceType,
        ...(resourceType !== 'raw'
          ? { format: normalizedKey.split('.').pop()?.toLowerCase() }
          : {}),
      });
      return fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    };

    let response = await fetchWithDeliveryType(deliveryType);
    // Backward-compatible fallback for pre-existing documents uploaded before authenticated delivery
    if (!response.ok && deliveryType === 'authenticated' && response.status === 404) {
      response = await fetchWithDeliveryType('upload');
    }

    if (!response.ok) {
      throw new Error(`Failed to download file from Cloudinary (status ${response.status})`);
    }
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async delete(key: string, options?: StorageObjectOptions): Promise<void> {
    if (!key || key.trim() === '') return;

    const normalizedKey = key.trim().replace(/^\/+/, '');
    const resourceType = inferResourceType(normalizedKey, options?.mimetype);
    const publicId = resourceType === 'raw' ? normalizedKey : stripExtension(normalizedKey);
    const deliveryType = options?.visibility === 'private' ? 'authenticated' : undefined;

    try {
      await cloudinary.uploader.destroy(publicId, {
        invalidate: true,
        resource_type: resourceType,
        ...(deliveryType ? { type: deliveryType } : {}),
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
