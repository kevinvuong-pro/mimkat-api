import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';

import {
  AuditScope,
  type Prisma,
  RepairOrderStatus,
  PartTransactionType,
  RepairOrderItemType,
} from '@/generated/prisma/client';
import {
  type CreateRepairOrderDto,
  type AddRepairOrderItemDto,
  type CreateServiceAppointmentDto,
  type TransitionRepairOrderStatusDto,
} from '@/erp/service/dto/service.dto';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ErpPartsService } from '@/erp/parts/parts.service';
import { DocumentSequenceService } from '@/erp/common/document-sequence.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { decimalToNumber, withSerializableTransaction } from '@/erp/common/erp-transaction.util';

export const ALLOWED_RO_TRANSITIONS: Record<RepairOrderStatus, RepairOrderStatus[]> = {
  CANCELLED: [],
  DELIVERED: [],
  COMPLETED: [RepairOrderStatus.DELIVERED],
  RECEIVED: [RepairOrderStatus.INSPECTING, RepairOrderStatus.CANCELLED],
  IN_PROGRESS: [RepairOrderStatus.COMPLETED, RepairOrderStatus.CANCELLED],
  INSPECTING: [RepairOrderStatus.WAITING_APPROVAL, RepairOrderStatus.CANCELLED],
  WAITING_APPROVAL: [RepairOrderStatus.IN_PROGRESS, RepairOrderStatus.CANCELLED],
};

function serializeRo<
  T extends {
    laborTotal: Prisma.Decimal;
    paidAmount: Prisma.Decimal;
    partsTotal: Prisma.Decimal;
    totalAmount: Prisma.Decimal;
    remainingAmount: Prisma.Decimal;
    items?: { lineTotal: Prisma.Decimal; unitPrice: Prisma.Decimal }[];
  },
>(ro: T) {
  return {
    ...ro,
    laborTotal: decimalToNumber(ro.laborTotal),
    paidAmount: decimalToNumber(ro.paidAmount),
    partsTotal: decimalToNumber(ro.partsTotal),
    totalAmount: decimalToNumber(ro.totalAmount),
    remainingAmount: decimalToNumber(ro.remainingAmount),
    ...(ro.items
      ? {
          items: ro.items.map((i) => ({
            ...i,
            lineTotal: decimalToNumber(i.lineTotal),
            unitPrice: decimalToNumber(i.unitPrice),
          })),
        }
      : {}),
  };
}

@Injectable()
export class ErpServiceOpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly sequences: DocumentSequenceService,
    private readonly partsService: ErpPartsService,
  ) {}

  async listAppointments(pagination: PaginationParams) {
    const [items, total] = await Promise.all([
      this.prisma.serviceAppointment.findMany({
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ scheduledAt: 'desc' }],
        include: {
          customer: { select: { id: true, phone: true, fullName: true, customerCode: true } },
        },
      }),
      this.prisma.serviceAppointment.count(),
    ]);
    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async createAppointment(actorId: string, dto: CreateServiceAppointmentDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: dto.customerId } });
      if (!customer) throw new NotFoundException('Không tìm thấy khách hàng');
      const code = await this.sequences.nextCode('LHD', tx);
      return tx.serviceAppointment.create({
        data: {
          createdById: actorId,
          appointmentCode: code,
          notes: dto.notes ?? null,
          customerId: dto.customerId,
          serviceType: dto.serviceType,
          vehicleInfo: dto.vehicleInfo,
          scheduledAt: new Date(dto.scheduledAt),
          plateNumber: dto.plateNumber.toUpperCase(),
        },
      });
    });
  }

  async listRepairOrders(pagination: PaginationParams, status?: RepairOrderStatus) {
    const where: Prisma.RepairOrderWhereInput = status ? { status } : {};
    const [rows, total] = await Promise.all([
      this.prisma.repairOrder.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: 'desc' }],
        include: {
          items: { include: { part: { select: { id: true, sku: true, name: true } } } },
          customer: { select: { id: true, phone: true, fullName: true, customerCode: true } },
        },
      }),
      this.prisma.repairOrder.count({ where }),
    ]);
    return createPaginatedData(rows.map(serializeRo), total, pagination.page, pagination.limit);
  }

  async createRepairOrder(actorId: string, dto: CreateRepairOrderDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: dto.customerId } });
      if (!customer) throw new NotFoundException('Không tìm thấy khách hàng');
      const orderCode = await this.sequences.nextCode('RO', tx);
      const ro = await tx.repairOrder.create({
        include: { items: true },
        data: {
          orderCode,
          advisorId: actorId,
          customerId: dto.customerId,
          vehicleInfo: dto.vehicleInfo,
          complaint: dto.complaint ?? null,
          mileageKm: dto.mileageKm ?? null,
          status: RepairOrderStatus.RECEIVED,
          plateNumber: dto.plateNumber.toUpperCase(),
        },
      });
      await this.auditService.log(
        {
          actorId,
          entityId: ro.id,
          scope: AuditScope.ERP,
          entityType: 'RepairOrder',
          action: 'REPAIR_ORDER_CREATED',
          metadata: { orderCode, plateNumber: ro.plateNumber },
        },
        tx,
      );
      return serializeRo(ro);
    });
  }

  async addItem(actorId: string, repairOrderId: string, dto: AddRepairOrderItemDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const ro = await tx.repairOrder.findUnique({ where: { id: repairOrderId } });
      if (!ro) throw new NotFoundException('Không tìm thấy lệnh sửa chữa');
      if (ro.status === RepairOrderStatus.DELIVERED || ro.status === RepairOrderStatus.CANCELLED) {
        throw new BadRequestException('Không thể thêm hạng mục vào lệnh sửa chữa đã đóng');
      }

      if (dto.type === RepairOrderItemType.PART) {
        if (!dto.partId || !dto.warehouseId) {
          throw new BadRequestException('Cần chọn phụ tùng và kho xuất khi thêm vật tư phụ tùng');
        }
        await this.partsService.deductStock(
          actorId,
          {
            partId: dto.partId,
            referenceId: ro.id,
            quantity: dto.quantity,
            warehouseId: dto.warehouseId,
            referenceType: 'REPAIR_ORDER',
            type: PartTransactionType.REPAIR_CONSUMPTION,
            note: `Xuất phụ tùng cho lệnh sửa chữa ${ro.orderCode}`,
          },
          tx,
        );
      }

      const lineTotal = dto.quantity * dto.unitPrice;
      await tx.repairOrderItem.create({
        data: {
          lineTotal,
          repairOrderId,
          type: dto.type,
          quantity: dto.quantity,
          unitPrice: dto.unitPrice,
          partId: dto.partId ?? null,
          description: dto.description,
        },
      });

      const items = await tx.repairOrderItem.findMany({ where: { repairOrderId } });
      const laborTotal = items
        .filter((i) => i.type === RepairOrderItemType.LABOR)
        .reduce((sum, i) => sum + decimalToNumber(i.lineTotal), 0);
      const partsTotal = items
        .filter((i) => i.type === RepairOrderItemType.PART)
        .reduce((sum, i) => sum + decimalToNumber(i.lineTotal), 0);
      const totalAmount = laborTotal + partsTotal;
      const paidAmount = decimalToNumber(ro.paidAmount);

      const updated = await tx.repairOrder.update({
        include: { items: true },
        where: { id: repairOrderId },
        data: {
          laborTotal,
          partsTotal,
          totalAmount,
          remainingAmount: Math.max(0, totalAmount - paidAmount),
        },
      });

      return serializeRo(updated);
    });
  }

  async transitionStatus(actorId: string, id: string, dto: TransitionRepairOrderStatusDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const ro = await tx.repairOrder.findUnique({ where: { id } });
      if (!ro) throw new NotFoundException('Không tìm thấy lệnh sửa chữa');

      const allowed = ALLOWED_RO_TRANSITIONS[ro.status];
      if (!allowed.includes(dto.status)) {
        throw new BadRequestException(
          `Không thể chuyển trạng thái lệnh sửa chữa từ ${ro.status} sang ${dto.status}`,
        );
      }

      // Restore consumed spare parts back to stock when cancelling a Repair Order
      if (dto.status === RepairOrderStatus.CANCELLED) {
        const consumedTxs = await tx.partInventoryTransaction.findMany({
          where: {
            referenceId: ro.id,
            referenceType: 'REPAIR_ORDER',
            type: PartTransactionType.REPAIR_CONSUMPTION,
          },
        });
        for (const consumed of consumedTxs) {
          const restoreQty = Math.abs(consumed.quantityDelta);
          if (restoreQty <= 0) continue;
          const restoredStock = await tx.sparePartStock.upsert({
            update: { quantity: { increment: restoreQty } },
            create: {
              quantity: restoreQty,
              partId: consumed.partId,
              warehouseId: consumed.warehouseId,
            },
            where: {
              partId_warehouseId: {
                partId: consumed.partId,
                warehouseId: consumed.warehouseId,
              },
            },
          });
          const txCode = await this.sequences.nextCode('PTX', tx);
          await tx.partInventoryTransaction.create({
            data: {
              actorId,
              referenceId: ro.id,
              partId: consumed.partId,
              transactionCode: txCode,
              quantityDelta: restoreQty,
              referenceType: 'REPAIR_ORDER',
              warehouseId: consumed.warehouseId,
              balanceAfter: restoredStock.quantity,
              type: PartTransactionType.ADJUSTMENT,
              note: `Hoàn kho phụ tùng do hủy lệnh sửa chữa ${ro.orderCode}`,
            },
          });
        }
      }

      const updated = await tx.repairOrder.update({
        where: { id },
        include: { items: true },
        data: {
          status: dto.status,
          ...(dto.inspectionNotes !== undefined ? { inspectionNotes: dto.inspectionNotes } : {}),
          ...(dto.status === RepairOrderStatus.COMPLETED ? { completedAt: new Date() } : {}),
          ...(dto.status === RepairOrderStatus.DELIVERED ? { deliveredAt: new Date() } : {}),
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: id,
          scope: AuditScope.ERP,
          entityType: 'RepairOrder',
          action: 'REPAIR_ORDER_STATUS_CHANGED',
          metadata: { to: dto.status, from: ro.status, orderCode: ro.orderCode },
        },
        tx,
      );

      return serializeRo(updated);
    });
  }
}
