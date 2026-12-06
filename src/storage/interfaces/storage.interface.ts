interface IStorageService {
  initialize(): Promise<void>;
  healthCheck(): Promise<void>;
  delete(key: string): Promise<void>;
  upload(file: Buffer, key: string, mimetype: string): Promise<string>;
}

export type { IStorageService };
