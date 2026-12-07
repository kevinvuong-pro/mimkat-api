import { Queue } from 'bullmq';
import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';

import {
  MAIL_QUEUE_NAME,
  SEND_VERIFICATION_EMAIL_JOB,
  SEND_PASSWORD_RESET_EMAIL_JOB,
} from './mail-queue.constants';
import {
  type MailJobData,
  type SendVerificationEmailJobData,
  type SendPasswordResetEmailJobData,
} from './mail-queue.types';

const DEFAULT_MAIL_JOB_OPTIONS = {
  attempts: 5,
  removeOnComplete: true,
  backoff: {
    delay: 3000,
    type: 'exponential',
  },
  removeOnFail: {
    count: 100,
    age: 24 * 60 * 60,
  },
} as const;

@Injectable()
export class MailQueueService {
  constructor(
    @InjectQueue(MAIL_QUEUE_NAME)
    private readonly mailQueue: Queue<MailJobData>,
  ) {}

  async enqueueVerificationEmail(data: SendVerificationEmailJobData) {
    await this.mailQueue.add(SEND_VERIFICATION_EMAIL_JOB, data, DEFAULT_MAIL_JOB_OPTIONS);
  }

  async enqueuePasswordResetEmail(data: SendPasswordResetEmailJobData) {
    await this.mailQueue.add(SEND_PASSWORD_RESET_EMAIL_JOB, data, DEFAULT_MAIL_JOB_OPTIONS);
  }
}
