import { ConfigService } from '@nestjs/config';
import type { ServerOptions } from 'socket.io';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { INestApplicationContext } from '@nestjs/common';

import { parseCorsOrigin } from '@/common/utils';

export class ConfigurableSocketIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly configService: ConfigService,
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: ServerOptions): unknown {
    const corsOrigin = parseCorsOrigin(
      this.configService.get<string>('CORS_ORIGIN'),
      this.configService.get<string>('NODE_ENV'),
    );
    return super.createIOServer(port, {
      ...options,
      cors: {
        credentials: false,
        origin: corsOrigin,
      },
    });
  }
}
