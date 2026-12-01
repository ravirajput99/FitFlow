import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  paymentsExportQuerySchema,
  type PaymentsExportQuery,
  type ReportSummaryDto,
} from '@fitflow/shared';
import { RequirePermissions } from '../auth/decorators';
import { ZodPipe } from '../common/zod';
import { ReportsService } from './reports.service';

@ApiTags('reports')
@ApiBearerAuth()
@Controller('reports')
@RequirePermissions(PERMISSIONS.REPORTS_READ)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('summary')
  summary(): Promise<ReportSummaryDto> {
    return this.reports.summary();
  }

  @Get('payments.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  paymentsCsv(
    @Query(new ZodPipe(paymentsExportQuerySchema)) query: PaymentsExportQuery,
  ): Promise<string> {
    return this.reports.paymentsCsv(query);
  }
}
