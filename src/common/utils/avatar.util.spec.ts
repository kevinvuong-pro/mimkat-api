import { buildAvatarUrl } from './avatar.util';

describe('buildAvatarUrl', () => {
  it('returns null for empty avatar keys', () => {
    expect(buildAvatarUrl(null, 'https://s3.example.com', 'bucket')).toBeNull();
    expect(buildAvatarUrl('', 'https://s3.example.com', 'bucket')).toBeNull();
  });

  it('preserves absolute HTTP(S) URLs unchanged', () => {
    expect(
      buildAvatarUrl('https://lh3.googleusercontent.com/avatar.png', 'https://s3.example.com', 'b'),
    ).toBe('https://lh3.googleusercontent.com/avatar.png');
  });

  it('resolves relative S3 object keys to full URLs', () => {
    expect(
      buildAvatarUrl('general/avatars/user-1.webp', 'https://s3.example.com/', '/gia-pha/'),
    ).toBe('https://s3.example.com/gia-pha/general/avatars/user-1.webp');
  });

  it('returns the original key if storage config is missing', () => {
    expect(buildAvatarUrl('general/avatars/user-1.webp', '', '')).toBe(
      'general/avatars/user-1.webp',
    );
  });

  it('resolves Cloudinary keys to Cloudinary CDN URLs when provider is cloudinary', () => {
    expect(
      buildAvatarUrl('gia-pha/general/avatars/user-1.webp', '', '', {
        cloudinaryCloudName: 'demo',
        storageProvider: 'cloudinary',
      }),
    ).toBe('https://res.cloudinary.com/demo/image/upload/gia-pha/general/avatars/user-1.webp');
  });

  it('returns the original key when provider is cloudinary and cloud name is missing', () => {
    expect(
      buildAvatarUrl('general/avatars/user-1.webp', '', '', {
        cloudinaryCloudName: '',
        storageProvider: 'cloudinary',
      }),
    ).toBe('general/avatars/user-1.webp');
  });

  it('prefers STORAGE_PROVIDER env over legacy S3 endpoint/bucket when options.storageProvider is omitted', () => {
    const prevProvider = process.env.STORAGE_PROVIDER;
    const prevCloudName = process.env.CLOUDINARY_CLOUD_NAME;
    process.env.STORAGE_PROVIDER = 'cloudinary';
    process.env.CLOUDINARY_CLOUD_NAME = 'env-demo';
    try {
      expect(
        buildAvatarUrl('general/avatars/user-1.webp', 'https://s3.example.com', 'legacy-bucket'),
      ).toBe('https://res.cloudinary.com/env-demo/image/upload/general/avatars/user-1.webp');
    } finally {
      if (prevProvider === undefined) delete process.env.STORAGE_PROVIDER;
      else process.env.STORAGE_PROVIDER = prevProvider;
      if (prevCloudName === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
      else process.env.CLOUDINARY_CLOUD_NAME = prevCloudName;
    }
  });
});
