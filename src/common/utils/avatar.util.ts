import type { ConfigService } from '@nestjs/config';

export interface AvatarUrlOptions {
  storageProvider?: string;
  cloudinaryCloudName?: string;
}

export function buildAvatarUrl(
  avatarKey: null | string,
  s3Endpoint: string | undefined = process.env.S3_ENDPOINT,
  s3BucketName: string | undefined = process.env.S3_BUCKET_NAME,
  options?: AvatarUrlOptions,
): null | string {
  if (!avatarKey) return null;

  // Preserve full URLs (e.g., Google OAuth avatars)
  if (/^https?:\/\//.test(avatarKey)) return avatarKey;

  const provider = (options?.storageProvider ?? process.env.STORAGE_PROVIDER ?? 's3')
    .trim()
    .toLowerCase();

  if (provider === 'cloudinary') {
    const cloudName = (options?.cloudinaryCloudName ?? process.env.CLOUDINARY_CLOUD_NAME)?.trim();
    if (!cloudName) return avatarKey;

    const cleanKey = avatarKey.trim().replace(/^\/+/, '');
    return `https://res.cloudinary.com/${cloudName}/image/upload/${cleanKey}`;
  }

  const endpoint = s3Endpoint?.trim().replace(/\/+$/, '');
  const bucket = s3BucketName?.trim().replace(/^\/+|\/+$/g, '');
  if (!endpoint || !bucket) return avatarKey;

  return `${endpoint}/${bucket}/${avatarKey}`;
}

export function resolveAvatarFromConfig(
  avatarKey: null | string | undefined,
  config?: ConfigService,
): null | string {
  if (!avatarKey) return null;
  const s3Endpoint = config?.get<string>('S3_ENDPOINT') ?? process.env.S3_ENDPOINT;
  const s3BucketName = config?.get<string>('S3_BUCKET_NAME') ?? process.env.S3_BUCKET_NAME;
  const storageProvider = config?.get<string>('STORAGE_PROVIDER') ?? process.env.STORAGE_PROVIDER;
  const cloudinaryCloudName =
    config?.get<string>('CLOUDINARY_CLOUD_NAME') ?? process.env.CLOUDINARY_CLOUD_NAME;

  return buildAvatarUrl(avatarKey, s3Endpoint, s3BucketName, {
    storageProvider,
    cloudinaryCloudName,
  });
}

export function resolveUserAvatar<T extends { avatar?: null | string }>(
  user: T,
  config?: ConfigService,
): T;
export function resolveUserAvatar(user: null | undefined, config?: ConfigService): null;
export function resolveUserAvatar<T extends { avatar?: null | string }>(
  user: T | null | undefined,
  config?: ConfigService,
): T | null;
export function resolveUserAvatar<T extends { avatar?: null | string }>(
  user: T | null | undefined,
  config?: ConfigService,
): T | null {
  if (!user) return null;
  if (!('avatar' in user)) return user;
  return {
    ...user,
    avatar: resolveAvatarFromConfig(user.avatar, config),
  };
}
