import { Global, Module } from '@nestjs/common';

import { RbacModule } from '@/rbac/rbac.module';
import { MembershipsService } from '@/memberships/memberships.service';
import { MembershipsController } from '@/memberships/memberships.controller';

@Global()
@Module({
  imports: [RbacModule],
  exports: [MembershipsService],
  providers: [MembershipsService],
  controllers: [MembershipsController],
})
export class MembershipsModule {}
