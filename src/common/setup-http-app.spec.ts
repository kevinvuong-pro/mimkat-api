import { of, lastValueFrom } from 'rxjs';
import { HttpException, ExecutionContext } from '@nestjs/common';

import { ResponseInterceptor } from '@/common/interceptors';
import { createAppValidationPipe } from '@/common/setup-http-app';
import { CreateNotificationDto } from '@/notifications/dto/create-notification.dto';

describe('HTTP Pipeline (ValidationPipe & ResponseInterceptor)', () => {
  it('strips/forbids non-whitelisted properties and rejects string booleans', async () => {
    const pipe = createAppValidationPipe();

    await expect(
      pipe.transform(
        {
          title: 'Title',
          type: 'notice',
          body: 'Message',
          sendToAll: 'false',
          extraField: 'injected',
        },
        { type: 'body', metatype: CreateNotificationDto },
      ),
    ).rejects.toBeInstanceOf(HttpException);
  });

  it('redacts sensitive query parameters in ResponseInterceptor path and differentiates 201 vs 200 POST messages', async () => {
    const interceptor = new ResponseInterceptor();
    const createCtx = (method: string, statusCode: number, url: string) =>
      ({
        getType: () => 'http',
        switchToHttp: () => ({
          getRequest: () => ({ url, method }),
          getResponse: () => ({ statusCode }),
        }),
      }) as unknown as ExecutionContext;

    const post200 = await lastValueFrom(
      interceptor.intercept(
        createCtx('POST', 200, '/verification/email?token=super-secret-token'),
        { handle: () => of({ ok: true }) },
      ),
    );
    expect(post200.path).toBe('/verification/email?token=%5BREDACTED%5D');
    expect(post200.message).toBe('Operation completed successfully');

    const post201 = await lastValueFrom(
      interceptor.intercept(createCtx('POST', 201, '/auth/register'), {
        handle: () => of(null),
      }),
    );
    expect(post201.message).toBe('Resource created successfully');
  });
});
