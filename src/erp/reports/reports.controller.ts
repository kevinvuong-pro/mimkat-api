import type { Response } from 'express';
import { Get, Res, Param, Query, Controller } from '@nestjs/common';

import { RequirePermission } from '@/common/decorators';
import { ErpReportsService } from '@/erp/reports/reports.service';

@Controller('erp/reports')
export class ErpReportsController {
  constructor(private readonly reportsService: ErpReportsService) {}

  @Get('dashboard')
  @RequirePermission('erp_reports', 'read')
  getDashboard() {
    return this.reportsService.getDashboard();
  }

  @Get(':type')
  @RequirePermission('erp_reports', 'read')
  getReport(@Param('type') type: string) {
    return this.reportsService.getReportRows(type);
  }

  @Get(':type/export')
  @RequirePermission('erp_reports', 'read')
  async exportReport(
    @Param('type') type: string,
    @Query('format') format: string = 'xlsx',
    @Res() res: Response,
  ) {
    if (format === 'csv') {
      const { content, filename } = await this.reportsService.exportCsv(type);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(content);
      return;
    }

    const { content, filename } = await this.reportsService.exportXlsx(type);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(content);
  }
}
