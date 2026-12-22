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

  const provider = (
    options?.storageProvider ??
    (s3Endpoint || s3BucketName ? 's3' : process.env.STORAGE_PROVIDER) ??
    's3'
  )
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
