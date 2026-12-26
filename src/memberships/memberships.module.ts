import { Global, Module } from '@nestjs/common';

import { RbacModule } from '@/rbac/rbac.module';
import { AuditModule } from '@/audit/audit.module';
import { MembershipsService } from '@/memberships/memberships.service';
import { MembershipsController } from '@/memberships/memberships.controller';

@Global()
@Module({
  exports: [MembershipsService],
  providers: [MembershipsService],
  imports: [AuditModule, RbacModule],
  controllers: [MembershipsController],
})
export class MembershipsModule {}
