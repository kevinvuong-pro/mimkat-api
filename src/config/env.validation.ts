const REQUIRED_ENV_VARS = [
  'DATABASE_URL',
  'JWT_SECRET',
  'JWT_REFRESH_SECRET',
  'REDIS_URL',
] as const;

const FIREBASE_ENV_VARS = [
  'FIREBASE_PROJECT_ID',
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
] as const;

const CLOUDINARY_ENV_VARS = [
  'CLOUDINARY_CLOUD_NAME',
  'CLOUDINARY_API_KEY',
  'CLOUDINARY_API_SECRET',
] as const;

const SUPPORTED_STORAGE_PROVIDERS = new Set(['s3', 'cloudinary']);

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  if (config.NODE_ENV === 'test') {
    return config;
  }

  const missing = REQUIRED_ENV_VARS.filter((key) => {
    const value = config[key];
    return typeof value !== 'string' || value.trim().length === 0;
  });

  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  const jwtSecret = String(config.JWT_SECRET).trim();
  const jwtRefreshSecret = String(config.JWT_REFRESH_SECRET).trim();

  if (jwtSecret.length < 32 || jwtRefreshSecret.length < 32) {
    throw new Error('JWT_SECRET and JWT_REFRESH_SECRET must each be at least 32 characters long');
  }

  if (jwtSecret === jwtRefreshSecret) {
    throw new Error('JWT_SECRET and JWT_REFRESH_SECRET must be distinct values');
  }

  const normalizedConfig: Record<string, unknown> = {
    ...config,
    JWT_SECRET: jwtSecret,
    JWT_REFRESH_SECRET: jwtRefreshSecret,
  };

  if (
    config.PORT !== undefined &&
    (typeof config.PORT === 'string' || typeof config.PORT === 'number') &&
    String(config.PORT).trim() !== ''
  ) {
    const port = Number(String(config.PORT).trim());
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('PORT must be an integer between 1 and 65535');
    }
  }

  if (config.NODE_ENV === 'production') {
    const corsOrigin = typeof config.CORS_ORIGIN === 'string' ? config.CORS_ORIGIN.trim() : '';
    if (!corsOrigin || corsOrigin === '*') {
      throw new Error('CORS_ORIGIN must be configured with explicit origin(s) in production');
    }
  }

  const presentFirebaseVars = FIREBASE_ENV_VARS.filter((key) => {
    const value = config[key];
    return typeof value === 'string' && value.trim().length > 0;
  });

  if (presentFirebaseVars.length > 0 && presentFirebaseVars.length < FIREBASE_ENV_VARS.length) {
    const missingFirebase = FIREBASE_ENV_VARS.filter((key) => !presentFirebaseVars.includes(key));
    throw new Error(`Incomplete Firebase configuration; missing: ${missingFirebase.join(', ')}`);
  }

  const rawStorageProvider =
    typeof config.STORAGE_PROVIDER === 'string' && config.STORAGE_PROVIDER.trim() !== ''
      ? config.STORAGE_PROVIDER.trim().toLowerCase()
      : 's3';

  if (!SUPPORTED_STORAGE_PROVIDERS.has(rawStorageProvider)) {
    throw new Error(
      `Unsupported STORAGE_PROVIDER "${rawStorageProvider}". Supported providers: s3, cloudinary`,
    );
  }

  normalizedConfig.STORAGE_PROVIDER = rawStorageProvider;

  if (typeof config.STORAGE_FOLDER === 'string' && config.STORAGE_FOLDER.includes('..')) {
    throw new Error('STORAGE_FOLDER cannot contain path traversal ("..")');
  }

  const presentCloudinaryVars = CLOUDINARY_ENV_VARS.filter((key) => {
    const value = config[key];
    return typeof value === 'string' && value.trim().length > 0;
  });

  if (
    (rawStorageProvider === 'cloudinary' || presentCloudinaryVars.length > 0) &&
    presentCloudinaryVars.length < CLOUDINARY_ENV_VARS.length
  ) {
    const missingCloudinary = CLOUDINARY_ENV_VARS.filter(
      (key) => !presentCloudinaryVars.includes(key),
    );
    throw new Error(
      `Incomplete Cloudinary configuration; missing: ${missingCloudinary.join(', ')}`,
    );
  }

  return normalizedConfig;
}
