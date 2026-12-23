import { Get, Query, Controller } from '@nestjs/common';

import { AuditService } from '@/audit/audit.service';
import { CurrentUser, type UserPayload } from '@/common/decorators';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';

@Controller('audit-logs')
export class AuditController {
  constructor(
    private readonly auditService: AuditService,
    private readonly scopedAuthz: ScopedAuthorizationService,
  ) {}

  @Get()
  async list(
    @CurrentUser() user: UserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('genealogyId') genealogyId?: string,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
    @Query('actorId') actorId?: string,
  ) {
    const isSystemAdmin = await this.scopedAuthz.isSystemAdmin(user.id);
    if (genealogyId) {
      await this.scopedAuthz.assertGenealogyAccess(user.id, genealogyId, 'ADMIN');
    }
    const authorizedGenealogyIds = isSystemAdmin
      ? undefined
      : await this.scopedAuthz.getAdminGenealogyIds(user.id);

    return this.auditService.list(getPaginationParams(page, limit), {
      actorId,
      entityId,
      entityType,
      genealogyId,
      isSystemAdmin,
      authorizedGenealogyIds,
    });
  }
}
