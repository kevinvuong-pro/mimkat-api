import Redis from 'ioredis';
import { randomUUID } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { Injectable, OnModuleDestroy } from '@nestjs/common';

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

@Injectable()
export class RedisService implements OnModuleDestroy {
  private client?: Redis;
  private connectionPromise?: Promise<void>;

  constructor(private readonly config: ConfigService) {}

  private async ensureClient(): Promise<Redis> {
    if (!this.client || this.client.status === 'end' || this.client.status === 'close') {
      this.client?.disconnect();
      this.client = new Redis(this.config.getOrThrow<string>('REDIS_URL'), {
        lazyConnect: true,
        connectTimeout: 2000,
        maxRetriesPerRequest: 1,
        retryStrategy: () => null,
      });
      this.client.on('error', () => undefined);
      this.connectionPromise = undefined;
    }

    if (this.client.status === 'wait') {
      this.connectionPromise ??= this.client.connect();

      try {
        await this.connectionPromise;
      } catch (error) {
        this.connectionPromise = undefined;
        this.client.disconnect();
        throw error;
      }
    }

    return this.client;
  }

  async ping(): Promise<void> {
    const client = await this.ensureClient();
    await client.ping();
  }

  /**
   * Executes `task` under a best-effort distributed Redis lock.
   * Falls back to executing `task` directly if Redis is temporarily unreachable,
   * while skipping duplicate execution on peer replicas when the lock is held.
   */
  async withLock<T>(
    lockKey: string,
    ttlMs: number,
    task: () => Promise<T>,
  ): Promise<{ result?: T; acquired: boolean }> {
    const token = randomUUID();
    let client: Redis | undefined;

    try {
      client = await this.ensureClient();
      const res = await client.set(lockKey, token, 'PX', ttlMs, 'NX');
      if (res !== 'OK') {
        return { acquired: false };
      }
    } catch {
      // Redis unavailable: degrade gracefully to single-node execution rather than dropping scheduled maintenance
      const result = await task();
      return { result, acquired: true };
    }

    try {
      const result = await task();
      return { result, acquired: true };
    } finally {
      try {
        await client.eval(RELEASE_LOCK_LUA, 1, lockKey, token);
      } catch {
        // Lock expires automatically via PX TTL
      }
    }
  }

  onModuleDestroy(): void {
    this.connectionPromise = undefined;
    this.client?.disconnect();
  }
}
