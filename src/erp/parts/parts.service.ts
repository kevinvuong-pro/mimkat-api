import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';

import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { DocumentSequenceService } from '@/erp/common/document-sequence.service';
import { AuditScope, type Prisma, PartTransactionType } from '@/generated/prisma/client';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { type CreateSparePartDto, type PartStockMovementDto } from '@/erp/parts/dto/parts.dto';
import { decimalToNumber, withSerializableTransaction } from '@/erp/common/erp-transaction.util';

function serializePart<T extends { costPrice: Prisma.Decimal; unitPrice: Prisma.Decimal }>(p: T) {
  return {
    ...p,
    costPrice: decimalToNumber(p.costPrice),
    unitPrice: decimalToNumber(p.unitPrice),
  };
}

@Injectable()
export class ErpPartsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly sequences: DocumentSequenceService,
  ) {}

  async listParts(pagination: PaginationParams, search?: string) {
    const query = search?.trim();
    const where: Prisma.SparePartWhereInput = query
      ? {
          OR: [
            { sku: { contains: query, mode: 'insensitive' } },
            { name: { contains: query, mode: 'insensitive' } },
          ],
        }
      : {};

    const [rows, total] = await Promise.all([
      this.prisma.sparePart.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ sku: 'asc' }],
        include: {
          supplier: { select: { id: true, name: true } },
          category: { select: { id: true, code: true, name: true } },
          stocks: {
            include: { warehouse: { select: { id: true, code: true, name: true } } },
          },
        },
      }),
      this.prisma.sparePart.count({ where }),
    ]);

    return createPaginatedData(
      rows.map((p) => {
        const totalStock = p.stocks.reduce((sum, s) => sum + s.quantity, 0);
        return {
          ...serializePart(p),
          totalStock,
          isLowStock: totalStock <= p.minStockLevel,
        };
      }),
      total,
      pagination.page,
      pagination.limit,
    );
  }

  async createPart(actorId: string, dto: CreateSparePartDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const sku = dto.sku.trim().toUpperCase();
      const dup = await tx.sparePart.findUnique({ where: { sku } });
      if (dup) throw new ConflictException(`Mã phụ tùng ${sku} đã tồn tại`);

      const part = await tx.sparePart.create({
        data: {
          sku,
          name: dto.name,
          unit: dto.unit ?? 'Cái',
          costPrice: dto.costPrice,
          unitPrice: dto.unitPrice,
          categoryId: dto.categoryId ?? null,
          supplierId: dto.supplierId ?? null,
          minStockLevel: dto.minStockLevel ?? 5,
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: part.id,
          metadata: { sku },
          scope: AuditScope.ERP,
          entityType: 'SparePart',
          action: 'SPARE_PART_CREATED',
        },
        tx,
      );

      return serializePart(part);
    });
  }

  async receiveStock(actorId: string, dto: PartStockMovementDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const part = await tx.sparePart.findUnique({ where: { id: dto.partId } });
      if (!part) throw new NotFoundException('Không tìm thấy phụ tùng');

      const stock = await tx.sparePartStock.upsert({
        update: { quantity: { increment: dto.quantity } },
        where: { partId_warehouseId: { partId: dto.partId, warehouseId: dto.warehouseId } },
        create: { partId: dto.partId, quantity: dto.quantity, warehouseId: dto.warehouseId },
      });

      const txCode = await this.sequences.nextCode('PTX', tx);
      await tx.partInventoryTransaction.create({
        data: {
          actorId,
          partId: dto.partId,
          transactionCode: txCode,
          quantityDelta: dto.quantity,
          balanceAfter: stock.quantity,
          warehouseId: dto.warehouseId,
          type: PartTransactionType.RECEIPT,
          note: dto.note ?? 'Nhập kho phụ tùng',
        },
      });

      return stock;
    });
  }

  async deductStock(
    actorId: string,
    params: {
      note?: string;
      partId: string;
      quantity: number;
      warehouseId: string;
      referenceId?: string;
      referenceType?: string;
      type: PartTransactionType;
    },
    externalTx?: Prisma.TransactionClient,
  ) {
    const run = async (tx: Prisma.TransactionClient) => {
      const part = await tx.sparePart.findUnique({ where: { id: params.partId } });
      if (!part) throw new NotFoundException('Không tìm thấy phụ tùng');

      const existing = await tx.sparePartStock.findUnique({
        where: { partId_warehouseId: { partId: params.partId, warehouseId: params.warehouseId } },
      });
      const currentQty = existing?.quantity ?? 0;

      if (currentQty < params.quantity) {
        throw new ConflictException(
          `Không đủ tồn kho phụ tùng ${part.sku} (tồn hiện tại: ${currentQty}, cần xuất: ${params.quantity})`,
        );
      }

      const updated = await tx.sparePartStock.update({
        data: { quantity: { decrement: params.quantity } },
        where: { partId_warehouseId: { partId: params.partId, warehouseId: params.warehouseId } },
      });

      const txCode = await this.sequences.nextCode('PTX', tx);
      await tx.partInventoryTransaction.create({
        data: {
          actorId,
          type: params.type,
          partId: params.partId,
          transactionCode: txCode,
          balanceAfter: updated.quantity,
          quantityDelta: -params.quantity,
          warehouseId: params.warehouseId,
          referenceId: params.referenceId ?? null,
          note: params.note ?? 'Xuất kho phụ tùng',
          referenceType: params.referenceType ?? null,
        },
      });

      return { stock: updated, part: serializePart(part) };
    };

    return externalTx ? run(externalTx) : withSerializableTransaction(this.prisma, run);
  }

  async listTransactions(pagination: PaginationParams) {
    const [items, total] = await Promise.all([
      this.prisma.partInventoryTransaction.findMany({
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: 'desc' }],
        include: {
          part: { select: { id: true, sku: true, name: true } },
          warehouse: { select: { id: true, code: true, name: true } },
        },
      }),
      this.prisma.partInventoryTransaction.count(),
    ]);
    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }
}
