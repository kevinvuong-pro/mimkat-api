import { Module } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { PrismaModule } from '@/prisma/prisma.module';
import { RbacGuard } from '@/common/guards/rbac.guard';
import { RbacController } from '@/rbac/rbac.controller';

@Module({
  exports: [RbacService, RbacGuard],
  imports: [PrismaModule],
  controllers: [RbacController],
  providers: [RbacService, RbacGuard],
})
export class RbacModule {}
