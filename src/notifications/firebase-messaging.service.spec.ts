import { ConfigService } from '@nestjs/config';

import { FirebaseMessagingService } from '@/notifications/firebase-messaging.service';

describe('FirebaseMessagingService', () => {
  const values: Record<string, string | undefined> = {};
  let service: FirebaseMessagingService;

  beforeEach(() => {
    Object.keys(values).forEach((key) => delete values[key]);
    service = new FirebaseMessagingService(new ConfigService(values));
  });

  it('is not configured when no service-account fields are provided', () => {
    expect(service.isConfigured()).toBe(false);
  });

  it('is configured when all required service-account fields are provided', () => {
    values.FIREBASE_PROJECT_ID = 'gia-pha-project';
    values.FIREBASE_CLIENT_EMAIL = 'firebase-adminsdk@gia-pha-project.iam.gserviceaccount.com';
    values.FIREBASE_PRIVATE_KEY = 'private-key';

    expect(service.isConfigured()).toBe(true);
  });

  it('reports not configured and rejects send on partial service-account configuration', async () => {
    values.FIREBASE_PROJECT_ID = 'gia-pha-project';

    expect(service.isConfigured()).toBe(false);
    await expect(
      Promise.resolve().then(() => service.send({ token: 'device-token' })),
    ).rejects.toThrow(
      'FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY must all be configured',
    );
  });
});
