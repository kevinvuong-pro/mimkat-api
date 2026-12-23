import { ConfigService } from '@nestjs/config';
import { cert, getApps, type App, initializeApp } from 'firebase-admin/app';
import { Logger, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { getMessaging, type Message, type Messaging } from 'firebase-admin/messaging';

interface FirebaseServiceAccount {
  projectId: string;
  privateKey: string;
  clientEmail: string;
}

@Injectable()
export class FirebaseMessagingService {
  private app?: App;
  private loggedPartialConfigWarning = false;
  private readonly logger = new Logger(FirebaseMessagingService.name);

  constructor(private readonly configService: ConfigService) {}

  isConfigured(): boolean {
    const projectId = this.configService.get<string>('FIREBASE_PROJECT_ID');
    const privateKey = this.configService.get<string>('FIREBASE_PRIVATE_KEY');
    const clientEmail = this.configService.get<string>('FIREBASE_CLIENT_EMAIL');

    if (!projectId && !clientEmail && !privateKey) return false;
    if (!projectId || !clientEmail || !privateKey) {
      if (!this.loggedPartialConfigWarning) {
        this.loggedPartialConfigWarning = true;
        this.logger.warn(
          'Firebase Cloud Messaging is partially configured; FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY must all be set.',
        );
      }
      return false;
    }

    return true;
  }

  send(message: Message): Promise<string> {
    return this.getMessaging().send(message);
  }

  private getMessaging(): Messaging {
    const serviceAccount = this.getServiceAccount();
    if (!serviceAccount) {
      throw new ServiceUnavailableException('Firebase Cloud Messaging is not configured');
    }

    if (!this.app) {
      this.app =
        getApps().find((app) => app.name === 'gia-pha-notifications') ??
        initializeApp({ credential: cert(serviceAccount) }, 'gia-pha-notifications');
    }

    return getMessaging(this.app);
  }

  private getServiceAccount(): undefined | FirebaseServiceAccount {
    const projectId = this.configService.get<string>('FIREBASE_PROJECT_ID');
    const privateKey = this.configService.get<string>('FIREBASE_PRIVATE_KEY');
    const clientEmail = this.configService.get<string>('FIREBASE_CLIENT_EMAIL');

    if (!projectId && !clientEmail && !privateKey) return undefined;
    if (!projectId || !clientEmail || !privateKey) {
      throw new ServiceUnavailableException(
        'FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY must all be configured',
      );
    }

    return {
      projectId,
      clientEmail,
      privateKey: privateKey.replace(/\\n/g, '\n'),
    };
  }
}
