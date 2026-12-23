import { Module } from '@nestjs/common';

import { ApprovalsService } from '@/approvals/approvals.service';
import { ApprovalsController } from '@/approvals/approvals.controller';

@Module({
  exports: [ApprovalsService],
  providers: [ApprovalsService],
  controllers: [ApprovalsController],
})
export class ApprovalsModule {}
