import { ConfigService } from '@nestjs/config';

import { StorageService } from '@/storage/storage.service';

jest.mock('@/storage/providers/s3.service', () => ({
  S3Service: jest.fn().mockImplementation(() => ({
    delete: jest.fn(),
    upload: jest.fn(),
    destroy: jest.fn(),
    initialize: jest.fn(),
    healthCheck: jest.fn(),
  })),
}));

jest.mock('@/storage/providers/cloudinary.service', () => ({
  CloudinaryService: jest.fn().mockImplementation(() => ({
    delete: jest.fn(),
    upload: jest.fn(),
    initialize: jest.fn(),
    healthCheck: jest.fn(),
  })),
}));

describe('StorageService', () => {
  const makeConfigService = (env: Record<string, string | undefined>) =>
    ({
      get: jest.fn((key: string) => env[key]),
    }) as unknown as ConfigService;

  it('defaults to s3 when STORAGE_PROVIDER is unset', () => {
    const service = new StorageService(makeConfigService({}));
    expect(service.getProviderType()).toBe('s3');
  });

  it('selects cloudinary when STORAGE_PROVIDER is cloudinary', () => {
    const service = new StorageService(makeConfigService({ STORAGE_PROVIDER: 'CLOUDINARY' }));
    expect(service.getProviderType()).toBe('cloudinary');
  });

  it('throws on unsupported STORAGE_PROVIDER values', () => {
    expect(() => new StorageService(makeConfigService({ STORAGE_PROVIDER: 'azure' }))).toThrow(
      'Unsupported STORAGE_PROVIDER',
    );
  });

  it('throws when STORAGE_FOLDER contains path traversal', () => {
    expect(() => new StorageService(makeConfigService({ STORAGE_FOLDER: '../secret' }))).toThrow(
      'path traversal',
    );
  });

  it('prepends normalized STORAGE_FOLDER on upload and leaves delete key untouched', async () => {
    const service = new StorageService(makeConfigService({ STORAGE_FOLDER: ' /gia-pha/ ' }));
    const provider = service['provider'] as unknown as {
      delete: jest.Mock;
      upload: jest.Mock;
    };
    provider.upload.mockResolvedValue('gia-pha/avatars/user-1.webp');
    const buffer = Buffer.from('img');

    const result = await service.upload(buffer, '/avatars/user-1.webp', 'image/webp');
    expect(provider.upload).toHaveBeenCalledWith(
      buffer,
      'gia-pha/avatars/user-1.webp',
      'image/webp',
    );
    expect(result).toBe('gia-pha/avatars/user-1.webp');

    await service.delete('old-prefix/avatars/user-1.webp');
    expect(provider.delete).toHaveBeenCalledWith('old-prefix/avatars/user-1.webp');
  });

  it('uploads normalized key without prefix when STORAGE_FOLDER is empty', async () => {
    const service = new StorageService(makeConfigService({ STORAGE_FOLDER: '  ' }));
    const provider = service['provider'] as unknown as { upload: jest.Mock };
    provider.upload.mockResolvedValue('avatars/user-1.webp');
    const buffer = Buffer.from('img');

    await service.upload(buffer, '/avatars/user-1.webp', 'image/webp');
    expect(provider.upload).toHaveBeenCalledWith(buffer, 'avatars/user-1.webp', 'image/webp');
  });
});
