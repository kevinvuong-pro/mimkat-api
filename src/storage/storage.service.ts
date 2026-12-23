import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import { Logger, Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';

import type {
  IStorageProvider,
  StorageObjectStream,
  StorageProviderType,
  DestroyableStorageProvider,
} from '@/storage/storage.interface';
import { S3Service } from '@/storage/providers/s3.service';
import { CloudinaryService } from '@/storage/providers/cloudinary.service';

const SUPPORTED_PROVIDERS: ReadonlySet<string> = new Set<StorageProviderType>(['s3', 'cloudinary']);

@Injectable()
export class StorageService implements IStorageProvider, OnModuleInit, OnModuleDestroy {
  private readonly folder: string;
  private readonly logger = new Logger(StorageService.name);
  private readonly providerType: StorageProviderType;
  private readonly provider: DestroyableStorageProvider;

  constructor(private readonly configService: ConfigService) {
    const rawProvider = (this.configService.get<string>('STORAGE_PROVIDER') ?? 's3')
      .trim()
      .toLowerCase();

    if (!SUPPORTED_PROVIDERS.has(rawProvider)) {
      throw new Error(
        `Unsupported STORAGE_PROVIDER "${rawProvider}". Supported providers: s3, cloudinary.`,
      );
    }

    const rawFolder = (this.configService.get<string>('STORAGE_FOLDER') ?? '').trim();
    if (rawFolder.includes('..')) {
      throw new Error('STORAGE_FOLDER cannot contain path traversal ("..")');
    }

    this.folder = rawFolder.replace(/^\/+|\/+$/g, '');
    this.providerType = rawProvider as StorageProviderType;
    this.provider =
      this.providerType === 'cloudinary'
        ? new CloudinaryService(this.configService)
        : new S3Service(this.configService);

    this.logger.log(`Using storage provider: ${this.providerType}`);
  }

  getProviderType(): StorageProviderType {
    return this.providerType;
  }

  async onModuleInit(): Promise<void> {
    await this.initialize();
  }

  onModuleDestroy(): void {
    this.provider.destroy?.();
  }

  async initialize(): Promise<void> {
    await this.provider.initialize();
  }

  async healthCheck(): Promise<void> {
    await this.provider.healthCheck();
  }

  async upload(file: Buffer, key: string, mimetype: string): Promise<string> {
    if (!key || key.trim() === '') throw new Error('Storage key cannot be empty');
    if (key.includes('..')) throw new Error('Storage key cannot contain path traversal');

    const normalizedKey = key.trim().replace(/^\/+/, '');
    const resolvedKey = this.folder ? `${this.folder}/${normalizedKey}` : normalizedKey;

    return this.provider.upload(file, resolvedKey, mimetype);
  }

  async delete(key: string): Promise<void> {
    await this.provider.delete(key);
  }

  async getObjectStream(key: string): Promise<StorageObjectStream> {
    if (!key || key.trim() === '' || key.includes('..')) {
      throw new Error('Invalid storage key');
    }
    if (!this.provider.getObjectStream) {
      throw new Error(
        `Storage provider "${this.providerType}" does not support private stream proxy`,
      );
    }
    return this.provider.getObjectStream(key);
  }

  private getSigningSecret(): string {
    const secret =
      this.configService.get<string>('MEDIA_SIGNING_SECRET') ||
      this.configService.get<string>('JWT_SECRET');
    if (secret) return secret;
    if (this.configService.get<string>('NODE_ENV') === 'production') {
      throw new Error('MEDIA_SIGNING_SECRET or JWT_SECRET is required in production');
    }
    return 'gia-pha-dev-media-secret';
  }

  createSignedMediaToken(
    mediaId: string,
    userId: string,
    ttlSeconds = 300,
  ): {
    token: string;
    expiresAt: string;
  } {
    const exp = Math.floor(Date.now() / 1000) + Math.min(Math.max(ttlSeconds, 30), 3600);
    const payload = Buffer.from(JSON.stringify({ exp, uid: userId, mid: mediaId })).toString(
      'base64url',
    );
    const sig = createHmac('sha256', this.getSigningSecret()).update(payload).digest('base64url');
    return {
      token: `${payload}.${sig}`,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  verifySignedMediaToken(token: string): null | { userId: string; mediaId: string } {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, sig] = parts;
    const expected = createHmac('sha256', this.getSigningSecret())
      .update(payload)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;

    try {
      const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
        exp?: number;
        mid?: string;
        uid?: string;
      };
      if (!parsed.mid || !parsed.uid || !parsed.exp) return null;
      if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
      return { userId: parsed.uid, mediaId: parsed.mid };
    } catch {
      return null;
    }
  }
}
