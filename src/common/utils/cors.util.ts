export function parseCorsOrigin(
  rawOrigin: string | undefined = process.env.CORS_ORIGIN,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): string | boolean | string[] {
  if (rawOrigin) {
    const origins = rawOrigin
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean);

    if (origins.includes('*')) {
      return nodeEnv === 'production' ? false : '*';
    }

    if (origins.length > 0) {
      return origins;
    }
  }

  return nodeEnv === 'production' ? false : '*';
}
