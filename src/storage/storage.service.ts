import { ConfigService } from '@nestjs/config';
import { Logger, Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';

import type {
  IStorageProvider,
  StorageProviderType,
  StorageObjectOptions,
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

  async upload(
    file: Buffer,
    key: string,
    mimetype: string,
    options?: StorageObjectOptions,
  ): Promise<string> {
    if (!key || key.trim() === '') throw new Error('Storage key cannot be empty');
    if (key.includes('..')) throw new Error('Storage key cannot contain path traversal');

    const normalizedKey = key.trim().replace(/^\/+/, '');
    const resolvedKey = this.folder ? `${this.folder}/${normalizedKey}` : normalizedKey;

    if (options) {
      return this.provider.upload(file, resolvedKey, mimetype, options);
    }
    return this.provider.upload(file, resolvedKey, mimetype);
  }

  async delete(key: string, options?: StorageObjectOptions): Promise<void> {
    if (options) {
      await this.provider.delete(key, options);
      return;
    }
    await this.provider.delete(key);
  }

  async download(key: string, options?: StorageObjectOptions): Promise<Buffer> {
    if (!key || key.trim() === '') throw new Error('Storage key cannot be empty');
    if (key.includes('..')) throw new Error('Storage key cannot contain path traversal');
    if (!this.provider.download) {
      throw new Error(`Storage provider "${this.providerType}" does not support download`);
    }
    const normalizedKey = key.trim().replace(/^\/+/, '');
    return options
      ? this.provider.download(normalizedKey, options)
      : this.provider.download(normalizedKey);
  }

  async getPrivateUrl(key: string, mimetype?: string): Promise<string> {
    if (!key || key.trim() === '') throw new Error('Storage key cannot be empty');
    if (key.includes('..')) throw new Error('Storage key cannot contain path traversal');
    if (!this.provider.getPrivateUrl) {
      throw new Error(`Storage provider "${this.providerType}" does not support signed URLs`);
    }
    return this.provider.getPrivateUrl(key.trim().replace(/^\/+/, ''), mimetype);
  }
}
