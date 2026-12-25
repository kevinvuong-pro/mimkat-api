import { Get, Query, Controller } from '@nestjs/common';

import { AuditService } from '@/audit/audit.service';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermission('audit', 'read')
  list(
    @CurrentUser() user: undefined | UserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('genealogyId') genealogyId?: string,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
    @Query('actorId') actorId?: string,
  ) {
    return this.auditService.list(
      getPaginationParams(page, limit),
      {
        actorId,
        entityId,
        entityType,
        genealogyId,
      },
      user?.id,
    );
  }
}
