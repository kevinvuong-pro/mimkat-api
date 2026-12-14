import dotenv from 'dotenv';
import path from 'node:path';
import { env, defineConfig } from 'prisma/config';

dotenv.config({
  quiet: true,
  path: path.join(__dirname, '.env'),
});

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: env('DATABASE_URL'),
  },
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
});
