import { Module } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { RbacGuard } from '@/common/guards/rbac.guard';
import { RbacController } from '@/rbac/rbac.controller';

@Module({
  controllers: [RbacController],
  exports: [RbacService, RbacGuard],
  providers: [RbacService, RbacGuard],
})
export class RbacModule {}
