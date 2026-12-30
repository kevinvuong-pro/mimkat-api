import { Transform } from 'class-transformer';
import { Get, Query, Controller } from '@nestjs/common';
import { IsUUID, IsString, MaxLength, IsOptional } from 'class-validator';

import { AuditService } from '@/audit/audit.service';
import { RequirePermission } from '@/common/decorators';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { emptyToUndefined } from '@/common/utils/dto-transforms.util';

export class QuerySystemAuditLogsDto {
  @IsOptional()
  @IsString()
  page?: string;

  @IsOptional()
  @IsString()
  limit?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(80)
  action?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(60)
  entityType?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID('4')
  actorId?: string;
}

@Controller('admin/audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @RequirePermission('audit', 'read')
  listSystemLogs(@Query() query: QuerySystemAuditLogsDto) {
    return this.auditService.listSystemLogs(getPaginationParams(query.page, query.limit), {
      action: query.action,
      actorId: query.actorId,
      entityType: query.entityType,
    });
  }
}
