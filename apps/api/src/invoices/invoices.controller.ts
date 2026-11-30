import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  PERMISSIONS,
  invoiceCancelSchema,
  invoiceListQuerySchema,
  paymentCreateSchema,
  type InvoiceCancel,
  type InvoiceDto,
  type InvoiceListQuery,
  type InvoiceSummaryDto,
  type Paginated,
  type PaymentCreate,
} from '@fitflow/shared';
import { RequirePermissions } from '../auth/decorators';
import { ApiZodBody, ApiZodQuery, ZodPipe } from '../common/zod';
import { InvoicesService } from './invoices.service';

@ApiTags('invoices')
@ApiBearerAuth()
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.BILLING_READ)
  @ApiZodQuery(invoiceListQuerySchema)
  list(
    @Query(new ZodPipe(invoiceListQuerySchema)) query: InvoiceListQuery,
  ): Promise<Paginated<InvoiceSummaryDto>> {
    return this.invoices.list(query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.BILLING_READ)
  get(@Param('id') id: string): Promise<InvoiceDto> {
    return this.invoices.get(id);
  }

  @Post(':id/payments')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.BILLING_WRITE)
  @ApiZodBody(paymentCreateSchema)
  recordPayment(
    @Param('id') id: string,
    @Body(new ZodPipe(paymentCreateSchema)) body: PaymentCreate,
  ): Promise<InvoiceDto> {
    return this.invoices.recordPayment(id, body);
  }

  /** Owner/manager only: cancelling issued invoices is where cash fraud would hide. */
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(PERMISSIONS.BILLING_REFUND)
  @ApiZodBody(invoiceCancelSchema)
  cancel(
    @Param('id') id: string,
    @Body(new ZodPipe(invoiceCancelSchema)) body: InvoiceCancel,
  ): Promise<InvoiceDto> {
    return this.invoices.cancel(id, body);
  }
}
