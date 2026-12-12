import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { Injectable, OnModuleDestroy } from '@nestjs/common';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private client?: Redis;
  private connectionPromise?: Promise<void>;

  constructor(private readonly config: ConfigService) {}

  async ping(): Promise<void> {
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

    await this.client.ping();
  }

  onModuleDestroy(): void {
    this.connectionPromise = undefined;
    this.client?.disconnect();
  }
}
