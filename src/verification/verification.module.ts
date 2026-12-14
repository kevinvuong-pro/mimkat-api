import { Module } from '@nestjs/common';

import { MailModule } from '@/mail/mail.module';
import { VerificationService } from '@/verification/verification.service';
import { VerificationController } from '@/verification/verification.controller';

@Module({
  imports: [MailModule],
  providers: [VerificationService],
  controllers: [VerificationController],
})
export class VerificationModule {}
