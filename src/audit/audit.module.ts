import { Global, Module } from '@nestjs/common';

import { AuditService } from '@/audit/audit.service';
import { AuditController } from '@/audit/audit.controller';

@Global()
@Module({
  exports: [AuditService],
  providers: [AuditService],
  controllers: [AuditController],
})
export class AuditModule {}
