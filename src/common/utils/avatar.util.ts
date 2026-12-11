export function buildAvatarUrl(
  avatarKey: null | string,
  awsEndpoint: string | undefined = process.env.AWS_ENDPOINT,
  awsBucketName: string | undefined = process.env.AWS_BUCKET_NAME,
): null | string {
  if (!avatarKey) return null;

  // Preserve full URLs (e.g., Google OAuth avatars)
  if (/^https?:\/\//.test(avatarKey)) return avatarKey;

  const endpoint = awsEndpoint?.trim().replace(/\/+$/, '');
  const bucket = awsBucketName?.trim().replace(/^\/+|\/+$/g, '');
  if (!endpoint || !bucket) return avatarKey;

  return `${endpoint}/${bucket}/${avatarKey}`;
}
