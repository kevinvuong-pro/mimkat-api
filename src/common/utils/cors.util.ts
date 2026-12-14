export function parseOriginList(rawOrigin: string | undefined = process.env.CORS_ORIGIN): string[] {
  if (!rawOrigin) return [];

  return rawOrigin
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function parseCorsOrigin(
  rawOrigin: string | undefined = process.env.CORS_ORIGIN,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): string | boolean | string[] {
  const origins = parseOriginList(rawOrigin);

  if (origins.includes('*')) {
    return nodeEnv === 'production' ? false : '*';
  }

  if (origins.length > 0) {
    return origins;
  }

  return nodeEnv === 'production' ? false : '*';
}
