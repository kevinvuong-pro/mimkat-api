export type StorageProviderType = 's3' | 'cloudinary';

export interface StorageObjectStream {
  contentType?: string;
  contentLength?: number;
  stream: NodeJS.ReadableStream;
}

export interface IStorageProvider {
  initialize(): Promise<void>;
  healthCheck(): Promise<void>;
  delete(key: string): Promise<void>;
  getObjectStream?(key: string): Promise<StorageObjectStream>;
  upload(file: Buffer, key: string, mimetype: string): Promise<string>;
}

export interface DestroyableStorageProvider extends IStorageProvider {
  destroy?(): void;
}
