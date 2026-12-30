export type StorageProviderType = 's3' | 'cloudinary';

export type StorageVisibility = 'public' | 'private';

export interface StorageObjectOptions {
  mimetype?: string;
  visibility?: StorageVisibility;
}

export interface IStorageProvider {
  initialize(): Promise<void>;
  healthCheck(): Promise<void>;
  getPrivateUrl?(key: string, mimetype?: string): Promise<string>;
  delete(key: string, options?: StorageObjectOptions): Promise<void>;
  download?(key: string, options?: StorageObjectOptions): Promise<Buffer>;
  upload(
    file: Buffer,
    key: string,
    mimetype: string,
    options?: StorageObjectOptions,
  ): Promise<string>;
}

export interface DestroyableStorageProvider extends IStorageProvider {
  destroy?(): void;
}
