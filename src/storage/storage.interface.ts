export type StorageProviderType = 's3' | 'cloudinary';

export interface IStorageProvider {
  initialize(): Promise<void>;
  healthCheck(): Promise<void>;
  delete(key: string): Promise<void>;
  upload(file: Buffer, key: string, mimetype: string): Promise<string>;
}

export interface DestroyableStorageProvider extends IStorageProvider {
  destroy?(): void;
}
