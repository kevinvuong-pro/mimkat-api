import { Global, Module } from '@nestjs/common';

import { RbacModule } from '@/rbac/rbac.module';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';

@Global()
@Module({
  imports: [RbacModule],
  exports: [ScopedAuthorizationService],
  providers: [ScopedAuthorizationService],
})
export class ScopedAuthzModule {}
