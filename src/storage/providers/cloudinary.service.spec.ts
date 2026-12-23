import { v2 as cloudinary } from 'cloudinary';
import { ConfigService } from '@nestjs/config';

import { CloudinaryService } from '@/storage/providers/cloudinary.service';

jest.mock('cloudinary', () => ({
  v2: {
    config: jest.fn(),
    api: {
      ping: jest.fn(),
    },
    uploader: {
      destroy: jest.fn(),
      upload_stream: jest.fn(),
    },
  },
}));

describe('CloudinaryService', () => {
  const baseEnv: Record<string, string> = {
    CLOUDINARY_API_KEY: '123456',
    CLOUDINARY_API_SECRET: 'secret',
    CLOUDINARY_CLOUD_NAME: 'demo-cloud',
  };

  const makeConfigService = (overrides: Record<string, string | undefined> = {}) => {
    const env = { ...baseEnv, ...overrides };
    return {
      get: jest.fn((key: string) => env[key]),
    } as unknown as ConfigService;
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('throws if required Cloudinary credentials are missing', () => {
    expect(() => new CloudinaryService(makeConfigService({ CLOUDINARY_API_SECRET: '' }))).toThrow(
      'CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are required',
    );
  });

  it('configures cloudinary SDK with secure mode', () => {
    new CloudinaryService(makeConfigService());
    expect(cloudinary.config).toHaveBeenCalledWith({
      secure: true,
      api_key: '123456',
      api_secret: 'secret',
      cloud_name: 'demo-cloud',
    });
  });

  it('uploads an image buffer and returns public_id with extension', async () => {
    const end = jest.fn();
    (cloudinary.uploader.upload_stream as jest.Mock).mockImplementation((_opts, cb) => {
      cb(null, { format: 'webp', public_id: 'general/avatars/user-1' });
      return { end };
    });

    const service = new CloudinaryService(makeConfigService());
    const buffer = Buffer.from('image-data');

    const key = await service.upload(buffer, 'general/avatars/user-1.webp', 'image/webp');

    expect(cloudinary.uploader.upload_stream).toHaveBeenCalledWith(
      expect.objectContaining({
        overwrite: true,
        invalidate: true,
        use_filename: false,
        resource_type: 'image',
        unique_filename: false,
        public_id: 'general/avatars/user-1',
      }),
      expect.any(Function),
    );
    expect(end).toHaveBeenCalledWith(buffer);
    expect(key).toBe('general/avatars/user-1.webp');
  });

  it('rejects empty keys and path traversal', async () => {
    const service = new CloudinaryService(makeConfigService());
    await expect(service.upload(Buffer.from('x'), '   ', 'image/webp')).rejects.toThrow(
      'Storage key cannot be empty',
    );
    await expect(service.upload(Buffer.from('x'), '../evil.webp', 'image/webp')).rejects.toThrow(
      'path traversal',
    );
  });

  it('deletes an image by stripping its extension for public_id', async () => {
    (cloudinary.uploader.destroy as jest.Mock).mockResolvedValue({ result: 'ok' });

    const service = new CloudinaryService(makeConfigService());
    await service.delete('gia-pha/general/avatars/user-1.webp');

    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith('gia-pha/general/avatars/user-1', {
      invalidate: true,
      resource_type: 'image',
    });
  });

  it('does not throw when delete fails', async () => {
    (cloudinary.uploader.destroy as jest.Mock).mockRejectedValue(new Error('network error'));

    const service = new CloudinaryService(makeConfigService());
    await expect(service.delete('general/avatars/user-1.webp')).resolves.toBeUndefined();
  });

  it('caches successful healthCheck pings', async () => {
    (cloudinary.api.ping as jest.Mock).mockResolvedValue({ status: 'ok' });

    const service = new CloudinaryService(makeConfigService());
    await service.healthCheck();
    await service.healthCheck();

    expect(cloudinary.api.ping).toHaveBeenCalledTimes(1);
  });
});
