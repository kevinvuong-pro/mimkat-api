import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  HeadBucketCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { ConfigService } from '@nestjs/config';
import { Logger, Injectable } from '@nestjs/common';

import type { StorageObjectStream, DestroyableStorageProvider } from '@/storage/storage.interface';

const HEALTH_CACHE_TTL_MS = 15_000;
const HEALTH_CHECK_TIMEOUT_MS = 3_000;

@Injectable()
export class S3Service implements DestroyableStorageProvider {
  private region: string;
  private lastHealthyAt = 0;
  private bucketName: string;
  private s3Client: S3Client;
  private readonly logger = new Logger(S3Service.name);
  private inFlightHealthCheck: null | Promise<void> = null;

  constructor(private configService: ConfigService) {
    const region = this.configService.get<string>('S3_REGION');
    const endpoint = this.configService.get<string>('S3_ENDPOINT');
    const bucketName = this.configService.get<string>('S3_BUCKET_NAME');
    const accessKeyId = this.configService.get<string>('S3_ACCESS_KEY_ID');
    const secretAccessKey = this.configService.get<string>('S3_SECRET_ACCESS_KEY');

    // Validate all required environment variables
    if (!region || !endpoint || !bucketName) {
      throw new Error(
        'S3_REGION, S3_BUCKET_NAME, and S3_ENDPOINT are required in environment variables.',
      );
    }

    if (!accessKeyId || !secretAccessKey) {
      throw new Error(
        'S3 credentials are required. Please set S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY in environment variables.',
      );
    }

    this.region = region;
    this.bucketName = bucketName;

    this.s3Client = new S3Client({
      endpoint,
      region: this.region,
      forcePathStyle: true,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
  }

  destroy() {
    this.s3Client.destroy();
  }

  async initialize(): Promise<void> {
    try {
      await this.pingBucket();
      this.lastHealthyAt = Date.now();
    } catch (error) {
      this.logger.warn(
        `Initial S3 bucket check failed for "${this.bucketName}"; continuing startup and retrying on demand: ${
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
      this.inFlightHealthCheck = this.pingBucket()
        .then(() => {
          this.lastHealthyAt = Date.now();
        })
        .finally(() => {
          this.inFlightHealthCheck = null;
        });
    }
    await this.inFlightHealthCheck;
  }

  private async pingBucket(): Promise<void> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);
    try {
      await this.s3Client.send(new HeadBucketCommand({ Bucket: this.bucketName }), {
        abortSignal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  async upload(file: Buffer, key: string, mimetype: string): Promise<string> {
    // Validate key format
    if (!key || key.trim() === '') throw new Error('Storage key cannot be empty');

    if (key.includes('..')) throw new Error('Storage key cannot contain path traversal');

    try {
      const command = new PutObjectCommand({
        Key: key,
        Body: file,
        ContentType: mimetype,
        Bucket: this.bucketName,
      });

      await this.s3Client.send(command);

      // Return raw storage key so delete(key) matches PutObjectCommand Key verbatim.
      // Public URLs are constructed via buildAvatarUrl() in src/common/utils/avatar.util.ts.
      return key;
    } catch (error) {
      this.logger.error(
        `Failed to upload file to S3: ${error instanceof Error ? error.message : String(error)}`,
        {
          key,
          region: this.region,
          bucketName: this.bucketName,
          stack: error instanceof Error ? error.stack : undefined,
        },
      );

      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    try {
      const command = new DeleteObjectCommand({
        Key: key,
        Bucket: this.bucketName,
      });

      await this.s3Client.send(command);
    } catch (error) {
      this.logger.warn(
        `Failed to delete file from S3: ${error instanceof Error ? error.message : String(error)}`,
        {
          key,
          region: this.region,
          bucketName: this.bucketName,
        },
      );
    }
  }

  async getObjectStream(key: string): Promise<StorageObjectStream> {
    if (!key || key.trim() === '' || key.includes('..')) {
      throw new Error('Invalid storage key');
    }
    const response = await this.s3Client.send(
      new GetObjectCommand({
        Key: key,
        Bucket: this.bucketName,
      }),
    );
    if (!response.Body) {
      throw new Error(`Empty response body for storage key "${key}"`);
    }
    return {
      contentType: response.ContentType,
      contentLength: response.ContentLength,
      stream: response.Body as unknown as NodeJS.ReadableStream,
    };
  }
}
