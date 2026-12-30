import { IsString, IsOptional } from 'class-validator';
import { Get, Query, Controller } from '@nestjs/common';

import { AuditService } from '@/audit/audit.service';
import { RequirePermission } from '@/common/decorators';
import { getPaginationParams } from '@/common/utils/pagination.util';

export class QuerySystemAuditLogsDto {
  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  limit?: string;
}

@Controller('admin/audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermission('audit', 'read')
  listSystemLogs(@Query() query: QuerySystemAuditLogsDto) {
    return this.auditService.listSystemLogs(getPaginationParams(query.page, query.limit));
  }
}
