import { validateEnv } from './env.validation';

describe('validateEnv', () => {
  const validConfig = {
    NODE_ENV: 'production',
    JWT_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
    REDIS_URL: 'redis://localhost:6379',
    CORS_ORIGIN: 'https://admin.example.com',
    DATABASE_URL: 'postgresql://localhost:5432/gia-pha',
  };

  it('accepts a valid production environment configuration and trims JWT secrets', () => {
    const result = validateEnv({
      ...validConfig,
      JWT_SECRET: `  ${validConfig.JWT_SECRET}  `,
    });
    expect(result.JWT_SECRET).toBe(validConfig.JWT_SECRET);
  });

  it('rejects wildcard or missing CORS_ORIGIN in production and invalid PORT', () => {
    expect(() => validateEnv({ ...validConfig, CORS_ORIGIN: '*' })).toThrow('CORS_ORIGIN');
    expect(() => validateEnv({ ...validConfig, PORT: '70000' })).toThrow('PORT');
  });

  it('rejects short or identical JWT secrets outside test mode', () => {
    expect(() => validateEnv({ ...validConfig, JWT_SECRET: 'short' })).toThrow(
      'at least 32 characters',
    );
    expect(() =>
      validateEnv({ ...validConfig, JWT_REFRESH_SECRET: validConfig.JWT_SECRET }),
    ).toThrow('distinct values');
  });

  it('rejects partially configured Firebase variables', () => {
    expect(() => validateEnv({ ...validConfig, FIREBASE_PROJECT_ID: 'proj-1' })).toThrow(
      'Incomplete Firebase configuration',
    );
  });

  it('defaults STORAGE_PROVIDER to s3 and rejects unsupported values', () => {
    expect(validateEnv(validConfig).STORAGE_PROVIDER).toBe('s3');
    expect(() => validateEnv({ ...validConfig, STORAGE_PROVIDER: 'gcs' })).toThrow(
      'Unsupported STORAGE_PROVIDER',
    );
  });

  it('validates Cloudinary variables when STORAGE_PROVIDER is cloudinary or partially set', () => {
    expect(() => validateEnv({ ...validConfig, STORAGE_PROVIDER: 'cloudinary' })).toThrow(
      'Incomplete Cloudinary configuration',
    );
    expect(() => validateEnv({ ...validConfig, CLOUDINARY_CLOUD_NAME: 'demo' })).toThrow(
      'Incomplete Cloudinary configuration',
    );
    const result = validateEnv({
      ...validConfig,
      CLOUDINARY_API_KEY: 'key',
      CLOUDINARY_CLOUD_NAME: 'demo',
      STORAGE_PROVIDER: 'CLOUDINARY',
      CLOUDINARY_API_SECRET: 'secret',
    });
    expect(result.STORAGE_PROVIDER).toBe('cloudinary');
  });

  it('rejects path traversal in STORAGE_FOLDER', () => {
    expect(() => validateEnv({ ...validConfig, STORAGE_FOLDER: '../escape' })).toThrow(
      'STORAGE_FOLDER',
    );
  });
});
