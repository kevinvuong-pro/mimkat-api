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
      buildAvatarUrl('general/avatars/user-1.webp', 'https://s3.example.com/', '/mimkat/'),
    ).toBe('https://s3.example.com/mimkat/general/avatars/user-1.webp');
  });

  it('returns the original key if storage config is missing', () => {
    expect(buildAvatarUrl('general/avatars/user-1.webp', '', '')).toBe(
      'general/avatars/user-1.webp',
    );
  });
});
