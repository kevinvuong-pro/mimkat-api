import { Get, Query, Controller } from '@nestjs/common';

import { AuditService } from '@/audit/audit.service';
import { RequirePermission } from '@/common/decorators';
import { getPaginationParams } from '@/common/utils/pagination.util';

@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermission('audit', 'read')
  list(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('genealogyId') genealogyId?: string,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
    @Query('actorId') actorId?: string,
  ) {
    return this.auditService.list(getPaginationParams(page, limit), {
      actorId,
      entityId,
      entityType,
      genealogyId,
    });
  }
}
