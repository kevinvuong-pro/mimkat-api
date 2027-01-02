import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';

import {
  type ReserveVehicleDto,
  type CreateQuotationDto,
  type CancelSalesOrderDto,
} from '@/erp/sales/dto/sales.dto';
import {
  AuditScope,
  type Prisma,
  VehicleStatus,
  ApprovalModule,
  QuotationStatus,
  SalesOrderStatus,
  VehicleTransactionType,
} from '@/generated/prisma/client';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { DocumentSequenceService } from '@/erp/common/document-sequence.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { decimalToNumber, withSerializableTransaction } from '@/erp/common/erp-transaction.util';

function serializeQuotation<
  T extends {
    otherFees: Prisma.Decimal;
    vatAmount: Prisma.Decimal;
    totalAmount: Prisma.Decimal;
    vehiclePrice: Prisma.Decimal;
    discountAmount: Prisma.Decimal;
    discountPercent: Prisma.Decimal;
    registrationFee: Prisma.Decimal;
    accessoriesTotal: Prisma.Decimal;
  },
>(q: T) {
  return {
    ...q,
    otherFees: decimalToNumber(q.otherFees),
    vatAmount: decimalToNumber(q.vatAmount),
    totalAmount: decimalToNumber(q.totalAmount),
    vehiclePrice: decimalToNumber(q.vehiclePrice),
    discountAmount: decimalToNumber(q.discountAmount),
    discountPercent: decimalToNumber(q.discountPercent),
    registrationFee: decimalToNumber(q.registrationFee),
    accessoriesTotal: decimalToNumber(q.accessoriesTotal),
  };
}

function serializeOrder<
  T extends {
    paidAmount: Prisma.Decimal;
    totalAmount: Prisma.Decimal;
    discountAmount: Prisma.Decimal;
    discountPercent: Prisma.Decimal;
    remainingAmount: Prisma.Decimal;
  },
>(o: T) {
  return {
    ...o,
    paidAmount: decimalToNumber(o.paidAmount),
    totalAmount: decimalToNumber(o.totalAmount),
    discountAmount: decimalToNumber(o.discountAmount),
    discountPercent: decimalToNumber(o.discountPercent),
    remainingAmount: decimalToNumber(o.remainingAmount),
  };
}

@Injectable()
export class ErpSalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly sequences: DocumentSequenceService,
  ) {}

  async listQuotations(pagination: PaginationParams, status?: QuotationStatus) {
    const where: Prisma.SalesQuotationWhereInput = status ? { status } : {};
    const [rows, total] = await Promise.all([
      this.prisma.salesQuotation.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: 'desc' }],
        include: {
          createdBy: { select: { id: true, email: true, fullName: true } },
          customer: { select: { id: true, phone: true, fullName: true, customerCode: true } },
          version: {
            select: {
              id: true,
              code: true,
              name: true,
              model: { select: { name: true, brand: { select: { name: true } } } },
            },
          },
        },
      }),
      this.prisma.salesQuotation.count({ where }),
    ]);

    return createPaginatedData(
      rows.map(serializeQuotation),
      total,
      pagination.page,
      pagination.limit,
    );
  }

  async createQuotation(actorId: string, dto: CreateQuotationDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: dto.customerId } });
      if (!customer) throw new NotFoundException('Không tìm thấy khách hàng');
      if (customer.isActive === false) {
        throw new BadRequestException('Khách hàng đã ngừng hoạt động, không thể tạo báo giá');
      }

      const version = await tx.vehicleVersion.findUnique({ where: { id: dto.versionId } });
      if (!version) throw new NotFoundException('Không tìm thấy phiên bản xe');
      if (version.isActive === false) {
        throw new BadRequestException('Phiên bản xe đã ngừng kinh doanh, không thể tạo báo giá');
      }

      const vehiclePrice = version.promoPrice
        ? decimalToNumber(version.promoPrice)
        : decimalToNumber(version.listPrice);

      let accessoriesTotal = 0;
      const accessoryItems: {
        quantity: number;
        lineTotal: number;
        unitPrice: number;
        accessoryId: string;
      }[] = [];

      if (dto.accessories?.length) {
        const ids = dto.accessories.map((a) => a.accessoryId);
        const found = await tx.accessory.findMany({ where: { id: { in: ids } } });
        const map = new Map(found.map((f) => [f.id, f]));
        for (const item of dto.accessories) {
          const acc = map.get(item.accessoryId);
          if (!acc) throw new NotFoundException(`Không tìm thấy phụ kiện ${item.accessoryId}`);
          const unitPrice = decimalToNumber(acc.unitPrice);
          const lineTotal = unitPrice * item.quantity;
          accessoriesTotal += lineTotal;
          accessoryItems.push({
            lineTotal,
            unitPrice,
            quantity: item.quantity,
            accessoryId: item.accessoryId,
          });
        }
      }

      const discountPercent = dto.discountPercent ?? 0;
      const subTotal = vehiclePrice + accessoriesTotal;
      const discountAmount = Math.round((subTotal * discountPercent) / 100);
      const taxable = Math.max(0, subTotal - discountAmount);
      const vatAmount = Math.round(taxable * 0.1);
      const registrationFee = dto.registrationFee ?? 0;
      const otherFees = dto.otherFees ?? 0;
      const totalAmount = taxable + vatAmount + registrationFee + otherFees;

      // Check configurable discount approval thresholds
      const rules = await tx.approvalRule.findMany({
        where: { isActive: true, module: ApprovalModule.SALES_DISCOUNT },
      });
      const minThreshold = rules.reduce<null | number>((min, rule) => {
        if (rule.thresholdPercent === null) return min;
        const val = decimalToNumber(rule.thresholdPercent);
        return min === null || val < min ? val : min;
      }, null);
      const requiresApproval = minThreshold !== null && discountPercent > minThreshold;

      const quotationCode = await this.sequences.nextCode('BG', tx);
      const validUntil = new Date();
      validUntil.setDate(validUntil.getDate() + 14);

      const quotation = await tx.salesQuotation.create({
        include: {
          version: { select: { id: true, code: true, name: true } },
          customer: { select: { id: true, fullName: true, customerCode: true } },
        },
        data: {
          otherFees,
          vatAmount,
          validUntil,
          totalAmount,
          vehiclePrice,
          quotationCode,
          discountAmount,
          discountPercent,
          registrationFee,
          accessoriesTotal,
          requiresApproval,
          createdById: actorId,
          notes: dto.notes ?? null,
          versionId: dto.versionId,
          customerId: dto.customerId,
          status: requiresApproval ? QuotationStatus.PENDING_APPROVAL : QuotationStatus.APPROVED,
          ...(accessoryItems.length ? { accessories: { create: accessoryItems } } : {}),
        },
      });

      await this.auditService.log(
        {
          actorId,
          scope: AuditScope.ERP,
          entityId: quotation.id,
          action: 'QUOTATION_CREATED',
          entityType: 'SalesQuotation',
          metadata: { totalAmount, quotationCode, discountPercent, requiresApproval },
        },
        tx,
      );

      return serializeQuotation(quotation);
    });
  }

  async approveQuotation(actorId: string, id: string) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const q = await tx.salesQuotation.findUnique({ where: { id } });
      if (!q) throw new NotFoundException('Không tìm thấy báo giá');
      if (q.status !== QuotationStatus.PENDING_APPROVAL && q.status !== QuotationStatus.DRAFT) {
        throw new BadRequestException('Báo giá không ở trạng thái có thể phê duyệt');
      }
      const updated = await tx.salesQuotation.update({
        where: { id },
        data: {
          approvedById: actorId,
          approvedAt: new Date(),
          status: QuotationStatus.APPROVED,
        },
      });
      await this.auditService.log(
        {
          actorId,
          entityId: id,
          scope: AuditScope.ERP,
          action: 'QUOTATION_APPROVED',
          entityType: 'SalesQuotation',
          metadata: { quotationCode: q.quotationCode },
        },
        tx,
      );
      return serializeQuotation(updated);
    });
  }

  async convertQuotationToOrder(actorId: string, quotationId: string) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const q = await tx.salesQuotation.findUnique({ where: { id: quotationId } });
      if (!q) throw new NotFoundException('Không tìm thấy báo giá');
      if (q.status !== QuotationStatus.APPROVED) {
        throw new BadRequestException(
          'Báo giá cần được phê duyệt (APPROVED) trước khi tạo đơn hàng',
        );
      }

      const orderCode = await this.sequences.nextCode('DH', tx);
      const totalAmount = decimalToNumber(q.totalAmount);

      const order = await tx.salesOrder.create({
        include: {
          customer: { select: { id: true, fullName: true, customerCode: true } },
        },
        data: {
          orderCode,
          totalAmount,
          paidAmount: 0,
          notes: q.notes,
          quotationId: q.id,
          customerId: q.customerId,
          remainingAmount: totalAmount,
          discountAmount: q.discountAmount,
          status: SalesOrderStatus.APPROVED,
          discountPercent: q.discountPercent,
          consultantId: q.createdById ?? actorId,
        },
      });

      await tx.salesQuotation.update({
        where: { id: quotationId },
        data: { status: QuotationStatus.CONVERTED },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: order.id,
          scope: AuditScope.ERP,
          entityType: 'SalesOrder',
          action: 'SALES_ORDER_CREATED',
          metadata: { orderCode, totalAmount, quotationCode: q.quotationCode },
        },
        tx,
      );

      return serializeOrder(order);
    });
  }

  async listOrders(pagination: PaginationParams, status?: SalesOrderStatus) {
    const where: Prisma.SalesOrderWhereInput = status ? { status } : {};
    const [rows, total] = await Promise.all([
      this.prisma.salesOrder.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: 'desc' }],
        include: {
          consultant: { select: { id: true, email: true, fullName: true } },
          customer: { select: { id: true, phone: true, fullName: true, customerCode: true } },
          vehicleUnit: {
            select: {
              id: true,
              vin: true,
              status: true,
              version: {
                select: {
                  name: true,
                  model: { select: { name: true, brand: { select: { name: true } } } },
                },
              },
            },
          },
        },
      }),
      this.prisma.salesOrder.count({ where }),
    ]);

    return createPaginatedData(rows.map(serializeOrder), total, pagination.page, pagination.limit);
  }

  async reserveVehicle(actorId: string, orderId: string, dto: ReserveVehicleDto) {
    return withSerializableTransaction(
      this.prisma,
      async (tx) => {
        const order = await tx.salesOrder.findUnique({ where: { id: orderId } });
        if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
        if (order.vehicleUnitId) {
          throw new BadRequestException('Đơn hàng này đã được gán xe vật lý (VIN)');
        }
        const canReserve =
          order.status === SalesOrderStatus.APPROVED ||
          order.status === SalesOrderStatus.PARTIALLY_PAID ||
          order.status === SalesOrderStatus.PAID;
        if (!canReserve) {
          throw new BadRequestException(
            'Chỉ đơn hàng đã duyệt hoặc đang thanh toán chưa gán xe mới có thể giữ xe',
          );
        }

        const unit = await tx.vehicleUnit.findUnique({ where: { id: dto.vehicleUnitId } });
        if (!unit) throw new NotFoundException('Không tìm thấy xe trong kho');
        if (unit.status !== VehicleStatus.IN_STOCK) {
          throw new ConflictException(
            `Xe VIN ${unit.vin} không sẵn sàng để giữ (trạng thái hiện tại: ${unit.status})`,
          );
        }

        await tx.vehicleUnit.update({
          where: { id: unit.id },
          data: { status: VehicleStatus.RESERVED, reservedByOrder: order.orderCode },
        });

        const txCode = await this.sequences.nextCode('GDK', tx);
        await tx.vehicleInventoryTransaction.create({
          data: {
            actorId,
            referenceId: order.id,
            vehicleUnitId: unit.id,
            transactionCode: txCode,
            referenceType: 'SALES_ORDER',
            warehouseId: unit.warehouseId,
            toStatus: VehicleStatus.RESERVED,
            fromStatus: VehicleStatus.IN_STOCK,
            type: VehicleTransactionType.RESERVE,
            note: `Giữ xe cho đơn hàng ${order.orderCode}`,
          },
        });

        const updated = await tx.salesOrder.update({
          where: { id: orderId },
          include: { vehicleUnit: { select: { id: true, vin: true, status: true } } },
          data: {
            vehicleUnitId: unit.id,
            status:
              order.status === SalesOrderStatus.APPROVED ? SalesOrderStatus.RESERVED : order.status,
          },
        });

        await this.auditService.log(
          {
            actorId,
            entityId: orderId,
            scope: AuditScope.ERP,
            entityType: 'SalesOrder',
            action: 'VEHICLE_RESERVED',
            metadata: { vin: unit.vin, orderCode: order.orderCode },
          },
          tx,
        );

        return serializeOrder(updated);
      },
      'Xung đột giữ xe đồng thời: xe này đang được thao tác bởi người dùng khác',
    );
  }

  async createContract(actorId: string, orderId: string) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const order = await tx.salesOrder.findUnique({ where: { id: orderId } });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
      if (order.contractNumber) {
        throw new BadRequestException('Đơn hàng này đã có hợp đồng');
      }
      const canContract =
        order.status === SalesOrderStatus.RESERVED ||
        order.status === SalesOrderStatus.PARTIALLY_PAID ||
        order.status === SalesOrderStatus.PAID;
      if (!canContract || !order.vehicleUnitId) {
        throw new BadRequestException('Đơn hàng phải được giữ xe (VIN) trước khi ký hợp đồng');
      }
      const contractNumber = await this.sequences.nextCode('HD', tx);
      const updated = await tx.salesOrder.update({
        where: { id: orderId },
        data: {
          contractNumber,
          contractedAt: new Date(),
          status:
            order.status === SalesOrderStatus.RESERVED ? SalesOrderStatus.CONTRACTED : order.status,
        },
      });
      await this.auditService.log(
        {
          actorId,
          entityId: orderId,
          scope: AuditScope.ERP,
          entityType: 'SalesOrder',
          action: 'SALES_CONTRACT_CREATED',
          metadata: { contractNumber, orderCode: order.orderCode },
        },
        tx,
      );
      return serializeOrder(updated);
    });
  }

  async deliverOrder(actorId: string, orderId: string) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const order = await tx.salesOrder.findUnique({ where: { id: orderId } });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
      if (order.status === SalesOrderStatus.DELIVERED) {
        throw new BadRequestException('Đơn hàng đã được bàn giao xe trước đó');
      }
      if (order.status === SalesOrderStatus.CANCELLED) {
        throw new BadRequestException('Không thể bàn giao đơn hàng đã hủy');
      }
      if (decimalToNumber(order.remainingAmount) > 0 && order.status !== SalesOrderStatus.PAID) {
        throw new BadRequestException('Đơn hàng phải thanh toán đủ (PAID) trước khi bàn giao xe');
      }
      if (!order.vehicleUnitId) {
        throw new BadRequestException('Đơn hàng chưa gắn xe vật lý (VIN)');
      }

      const unit = await tx.vehicleUnit.findUnique({ where: { id: order.vehicleUnitId } });
      if (!unit) throw new NotFoundException('Không tìm thấy xe vật lý');

      await tx.vehicleUnit.update({
        where: { id: unit.id },
        data: { status: VehicleStatus.DELIVERED },
      });

      const txCode = await this.sequences.nextCode('GDK', tx);
      await tx.vehicleInventoryTransaction.create({
        data: {
          actorId,
          referenceId: order.id,
          vehicleUnitId: unit.id,
          fromStatus: unit.status,
          transactionCode: txCode,
          referenceType: 'SALES_ORDER',
          warehouseId: unit.warehouseId,
          toStatus: VehicleStatus.DELIVERED,
          type: VehicleTransactionType.DELIVERY,
          note: `Bàn giao xe theo đơn ${order.orderCode}`,
        },
      });

      const updated = await tx.salesOrder.update({
        where: { id: orderId },
        data: { deliveredAt: new Date(), status: SalesOrderStatus.DELIVERED },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: orderId,
          scope: AuditScope.ERP,
          entityType: 'SalesOrder',
          action: 'VEHICLE_DELIVERED',
          metadata: { vin: unit.vin, orderCode: order.orderCode },
        },
        tx,
      );

      return serializeOrder(updated);
    });
  }

  async cancelOrder(actorId: string, orderId: string, dto: CancelSalesOrderDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const order = await tx.salesOrder.findUnique({ where: { id: orderId } });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng');
      if (order.status === SalesOrderStatus.DELIVERED) {
        throw new BadRequestException('Không thể hủy đơn hàng đã bàn giao xe');
      }
      if (order.status === SalesOrderStatus.CANCELLED) {
        throw new BadRequestException('Đơn hàng này đã bị hủy trước đó');
      }

      if (order.vehicleUnitId) {
        const unit = await tx.vehicleUnit.findUnique({ where: { id: order.vehicleUnitId } });
        if (
          unit &&
          unit.status !== VehicleStatus.IN_STOCK &&
          unit.status !== VehicleStatus.DELIVERED
        ) {
          await tx.vehicleUnit.update({
            where: { id: unit.id },
            data: { reservedByOrder: null, status: VehicleStatus.IN_STOCK },
          });
          const txCode = await this.sequences.nextCode('GDK', tx);
          await tx.vehicleInventoryTransaction.create({
            data: {
              actorId,
              referenceId: order.id,
              vehicleUnitId: unit.id,
              fromStatus: unit.status,
              transactionCode: txCode,
              referenceType: 'SALES_ORDER',
              warehouseId: unit.warehouseId,
              toStatus: VehicleStatus.IN_STOCK,
              type: VehicleTransactionType.CANCEL_RESTORE,
              note: `Hoàn kho do hủy đơn ${order.orderCode}: ${dto.reason}`,
            },
          });
        }
      }

      const updated = await tx.salesOrder.update({
        where: { id: orderId },
        data: {
          cancelledAt: new Date(),
          cancelReason: dto.reason,
          status: SalesOrderStatus.CANCELLED,
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: orderId,
          scope: AuditScope.ERP,
          entityType: 'SalesOrder',
          action: 'SALES_ORDER_CANCELLED',
          metadata: { reason: dto.reason, orderCode: order.orderCode },
        },
        tx,
      );

      return serializeOrder(updated);
    });
  }
}
