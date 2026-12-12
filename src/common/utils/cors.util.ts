export function parseCorsOrigin(
  rawOrigin: string | undefined = process.env.CORS_ORIGIN,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): string | boolean | string[] {
  if (rawOrigin) {
    return rawOrigin
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean);
  }

  return nodeEnv === 'production' ? false : '*';
}
