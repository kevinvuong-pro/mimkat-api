import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';

import { CreateNotificationDto } from './create-notification.dto';

describe('CreateNotificationDto (strict boolean conversion)', () => {
  it('rejects string "false" for sendToAll when enableImplicitConversion is disabled', async () => {
    const dto = plainToInstance(
      CreateNotificationDto,
      {
        title: 'Alert',
        type: 'notice',
        body: 'Message',
        sendToAll: 'false',
      },
      { enableImplicitConversion: false },
    );

    const errors = await validate(dto);
    expect(errors.map((e) => e.property)).toContain('sendToAll');
  });

  it('requires userIds when sendToAll is false', async () => {
    const dto = plainToInstance(
      CreateNotificationDto,
      {
        title: 'Alert',
        type: 'notice',
        body: 'Message',
        sendToAll: false,
      },
      { enableImplicitConversion: false },
    );

    const errors = await validate(dto);
    expect(errors.map((e) => e.property)).toContain('userIds');
  });

  it('rejects url containing tab/whitespace open-redirect bypasses and oversized metadata', async () => {
    const dto = plainToInstance(
      CreateNotificationDto,
      {
        title: 'Alert',
        type: 'notice',
        body: 'Message',
        sendToAll: true,
        url: '/\t/evil.com',
        metadata: { payload: 'x'.repeat(5000) },
      },
      { enableImplicitConversion: false },
    );

    const errors = await validate(dto);
    const props = errors.map((e) => e.property);
    expect(props).toContain('url');
    expect(props).toContain('metadata');
  });
});
