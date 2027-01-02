import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';

import {
  type ReceivePoVehiclesDto,
  type CreatePurchaseOrderDto,
} from '@/erp/procurement/dto/procurement.dto';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { ErpInventoryService } from '@/erp/inventory/inventory.service';
import { DocumentSequenceService } from '@/erp/common/document-sequence.service';
import { AuditScope, type Prisma, PurchaseOrderStatus } from '@/generated/prisma/client';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { decimalToNumber, withSerializableTransaction } from '@/erp/common/erp-transaction.util';

function serializePo<
  T extends {
    totalAmount: Prisma.Decimal;
    items: { unitCost: Prisma.Decimal; lineTotal: Prisma.Decimal }[];
  },
>(po: T) {
  return {
    ...po,
    totalAmount: decimalToNumber(po.totalAmount),
    items: po.items.map((item) => ({
      ...item,
      unitCost: decimalToNumber(item.unitCost),
      lineTotal: decimalToNumber(item.lineTotal),
    })),
  };
}

@Injectable()
export class ErpProcurementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly sequences: DocumentSequenceService,
    private readonly inventoryService: ErpInventoryService,
  ) {}

  async listPurchaseOrders(pagination: PaginationParams, status?: PurchaseOrderStatus) {
    const where: Prisma.PurchaseOrderWhereInput = status ? { status } : {};
    const [rows, total] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: 'desc' }],
        include: {
          supplier: { select: { id: true, name: true, supplierCode: true } },
          items: {
            include: {
              version: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  model: { select: { name: true, brand: { select: { name: true } } } },
                },
              },
            },
          },
        },
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);

    return createPaginatedData(rows.map(serializePo), total, pagination.page, pagination.limit);
  }

  async createPurchaseOrder(actorId: string, dto: CreatePurchaseOrderDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const supplier = await tx.supplier.findUnique({ where: { id: dto.supplierId } });
      if (!supplier) throw new NotFoundException('Không tìm thấy nhà cung cấp');
      if (supplier.isActive === false) {
        throw new BadRequestException('Nhà cung cấp đã ngừng hoạt động, không thể tạo đơn mua');
      }

      const orderCode = await this.sequences.nextCode('PO', tx);
      const itemData = dto.items.map((item) => ({
        quantity: item.quantity,
        unitCost: item.unitCost,
        versionId: item.versionId,
        lineTotal: item.quantity * item.unitCost,
      }));
      const totalAmount = itemData.reduce((sum, i) => sum + i.lineTotal, 0);

      const po = await tx.purchaseOrder.create({
        include: {
          items: true,
          supplier: { select: { id: true, name: true, supplierCode: true } },
        },
        data: {
          orderCode,
          totalAmount,
          requestedById: actorId,
          notes: dto.notes ?? null,
          supplierId: dto.supplierId,
          items: { create: itemData },
          status: PurchaseOrderStatus.PURCHASE_REQUEST,
          expectedDate: dto.expectedDate ? new Date(dto.expectedDate) : null,
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: po.id,
          action: 'PO_CREATED',
          scope: AuditScope.ERP,
          entityType: 'PurchaseOrder',
          metadata: { totalAmount, orderCode: po.orderCode },
        },
        tx,
      );

      return serializePo(po);
    });
  }

  async submitForApproval(actorId: string, id: string) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { items: true } });
      if (!po) throw new NotFoundException('Không tìm thấy đơn mua hàng');
      if (po.status !== PurchaseOrderStatus.PURCHASE_REQUEST) {
        throw new BadRequestException(
          'Chỉ đề nghị mua hàng (PURCHASE_REQUEST) mới có thể gửi duyệt',
        );
      }
      const updated = await tx.purchaseOrder.update({
        where: { id },
        include: { items: true },
        data: { status: PurchaseOrderStatus.APPROVAL },
      });
      await this.auditService.log(
        {
          actorId,
          entityId: id,
          scope: AuditScope.ERP,
          action: 'PO_SUBMITTED',
          entityType: 'PurchaseOrder',
          metadata: { orderCode: po.orderCode },
        },
        tx,
      );
      return serializePo(updated);
    });
  }

  async approveOrder(actorId: string, id: string) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { items: true } });
      if (!po) throw new NotFoundException('Không tìm thấy đơn mua hàng');
      if (po.status !== PurchaseOrderStatus.APPROVAL) {
        throw new BadRequestException('Đơn mua hàng không ở trạng thái chờ duyệt (APPROVAL)');
      }
      const updated = await tx.purchaseOrder.update({
        where: { id },
        include: { items: true },
        data: {
          approvedById: actorId,
          approvedAt: new Date(),
          status: PurchaseOrderStatus.PURCHASE_ORDER,
        },
      });
      await this.auditService.log(
        {
          actorId,
          entityId: id,
          action: 'PO_APPROVED',
          scope: AuditScope.ERP,
          entityType: 'PurchaseOrder',
          metadata: { orderCode: po.orderCode },
        },
        tx,
      );
      return serializePo(updated);
    });
  }

  async receiveVehicles(actorId: string, id: string, dto: ReceivePoVehiclesDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const po = await tx.purchaseOrder.findUnique({
        where: { id },
        include: { items: true },
      });
      if (!po) throw new NotFoundException('Không tìm thấy đơn mua hàng');
      if (
        po.status !== PurchaseOrderStatus.PURCHASE_ORDER &&
        po.status !== PurchaseOrderStatus.RECEIVING
      ) {
        throw new BadRequestException(
          'Chỉ có thể nhập xe cho đơn mua hàng đã duyệt (PURCHASE_ORDER / RECEIVING)',
        );
      }

      const itemById = new Map(po.items.map((item) => [item.id, item]));
      const receivedCounts = new Map<string, number>();

      for (const v of dto.vehicles) {
        const poItem = itemById.get(v.purchaseOrderItemId);
        if (!poItem) {
          throw new BadRequestException('Dòng đơn mua hàng không thuộc đơn mua hàng này');
        }
        const alreadyIncremented = receivedCounts.get(poItem.id) ?? 0;
        if (poItem.receivedQuantity + alreadyIncremented + 1 > poItem.quantity) {
          throw new BadRequestException('Số lượng xe nhập vượt quá số lượng đặt mua');
        }

        await this.inventoryService.receiveVehicle(
          actorId,
          {
            vin: v.vin,
            warehouseId: v.warehouseId,
            versionId: poItem.versionId,
            engineNumber: v.engineNumber,
            exteriorColorId: v.exteriorColorId,
            manufactureYear: v.manufactureYear,
            notes: `Nhập theo đơn mua hàng ${po.orderCode}`,
            purchasePrice: decimalToNumber(poItem.unitCost),
          },
          { id: po.id, type: 'PURCHASE_ORDER' },
          tx,
        );

        receivedCounts.set(poItem.id, alreadyIncremented + 1);
      }

      for (const [itemId, delta] of receivedCounts.entries()) {
        await tx.purchaseOrderItem.update({
          where: { id: itemId },
          data: { receivedQuantity: { increment: delta } },
        });
      }

      const updatedItems = await tx.purchaseOrderItem.findMany({ where: { purchaseOrderId: id } });
      const allReceived = updatedItems.every((i) => i.receivedQuantity >= i.quantity);

      const updatedPo = await tx.purchaseOrder.update({
        where: { id },
        data: {
          status: allReceived ? PurchaseOrderStatus.COMPLETED : PurchaseOrderStatus.RECEIVING,
        },
        include: {
          items: true,
          supplier: { select: { id: true, name: true, supplierCode: true } },
        },
      });

      return serializePo(updatedPo);
    });
  }
}
