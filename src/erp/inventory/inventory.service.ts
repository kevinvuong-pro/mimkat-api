import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';

import {
  AuditScope,
  type Prisma,
  VehicleStatus,
  VehicleTransferStatus,
  VehicleTransactionType,
} from '@/generated/prisma/client';
import {
  type CreateTransferDto,
  type ReceiveVehicleUnitDto,
  type AdjustVehicleStatusDto,
} from '@/erp/inventory/dto/inventory.dto';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { DocumentSequenceService } from '@/erp/common/document-sequence.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { decimalToNumber, withSerializableTransaction } from '@/erp/common/erp-transaction.util';

function serializeUnit<T extends { purchasePrice: Prisma.Decimal }>(u: T) {
  return {
    ...u,
    purchasePrice: decimalToNumber(u.purchasePrice),
  };
}

@Injectable()
export class ErpInventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly sequences: DocumentSequenceService,
  ) {}

  async listVehicles(
    pagination: PaginationParams,
    filters?: { search?: string; versionId?: string; warehouseId?: string; status?: VehicleStatus },
  ) {
    const query = filters?.search?.trim();
    const where: Prisma.VehicleUnitWhereInput = {
      ...(filters?.status ? { status: filters.status } : {}),
      ...(filters?.warehouseId ? { warehouseId: filters.warehouseId } : {}),
      ...(filters?.versionId ? { versionId: filters.versionId } : {}),
      ...(query
        ? {
            OR: [
              { vin: { contains: query, mode: 'insensitive' } },
              { engineNumber: { contains: query, mode: 'insensitive' } },
              { version: { name: { contains: query, mode: 'insensitive' } } },
              { version: { model: { name: { contains: query, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.vehicleUnit.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ receivedAt: 'desc' }, { id: 'asc' }],
        include: {
          warehouse: { select: { id: true, code: true, name: true } },
          exteriorColor: { select: { id: true, name: true, hexCode: true } },
          version: {
            select: {
              id: true,
              code: true,
              name: true,
              listPrice: true,
              modelYear: true,
              model: { select: { name: true, brand: { select: { name: true } } } },
            },
          },
        },
      }),
      this.prisma.vehicleUnit.count({ where }),
    ]);

    return createPaginatedData(
      rows.map((r) => ({
        ...serializeUnit(r),
        version: { ...r.version, listPrice: decimalToNumber(r.version.listPrice) },
      })),
      total,
      pagination.page,
      pagination.limit,
    );
  }

  async receiveVehicle(
    actorId: string,
    dto: ReceiveVehicleUnitDto,
    reference?: { id: string; type: string },
    externalTx?: Prisma.TransactionClient,
  ) {
    const run = async (tx: Prisma.TransactionClient) => {
      const normalizedVin = dto.vin.trim().toUpperCase();
      const dupVin = await tx.vehicleUnit.findUnique({ where: { vin: normalizedVin } });
      if (dupVin) {
        throw new ConflictException(`Số VIN ${normalizedVin} đã tồn tại trong hệ thống`);
      }

      const warehouse = await tx.warehouse.findUnique({ where: { id: dto.warehouseId } });
      if (!warehouse) throw new NotFoundException('Không tìm thấy kho nhập xe');
      if (warehouse.isActive === false) {
        throw new BadRequestException('Kho nhập xe đã ngừng hoạt động');
      }
      if (warehouse.type === 'SPARE_PARTS') {
        throw new BadRequestException('Không thể nhập xe vào kho phụ tùng');
      }

      const version = await tx.vehicleVersion.findUnique({ where: { id: dto.versionId } });
      if (!version) throw new NotFoundException('Không tìm thấy phiên bản xe');

      const unit = await tx.vehicleUnit.create({
        data: {
          vin: normalizedVin,
          notes: dto.notes ?? null,
          versionId: dto.versionId,
          warehouseId: dto.warehouseId,
          status: VehicleStatus.IN_STOCK,
          purchasePrice: dto.purchasePrice,
          manufactureYear: dto.manufactureYear,
          exteriorColorId: dto.exteriorColorId ?? null,
          engineNumber: dto.engineNumber ? dto.engineNumber.trim().toUpperCase() : null,
        },
      });

      const txCode = await this.sequences.nextCode('GDK', tx);
      await tx.vehicleInventoryTransaction.create({
        data: {
          actorId,
          fromStatus: null,
          vehicleUnitId: unit.id,
          transactionCode: txCode,
          warehouseId: dto.warehouseId,
          toStatus: VehicleStatus.IN_STOCK,
          referenceId: reference?.id ?? null,
          note: dto.notes ?? 'Nhập kho xe mới',
          type: VehicleTransactionType.RECEIPT,
          referenceType: reference?.type ?? 'MANUAL_RECEIPT',
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: unit.id,
          scope: AuditScope.ERP,
          entityType: 'VehicleUnit',
          action: 'VEHICLE_RECEIVED',
          metadata: { vin: unit.vin, warehouseCode: warehouse.code },
        },
        tx,
      );

      return serializeUnit(unit);
    };

    return externalTx ? run(externalTx) : withSerializableTransaction(this.prisma, run);
  }

  async adjustStatus(actorId: string, vehicleUnitId: string, dto: AdjustVehicleStatusDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const unit = await tx.vehicleUnit.findUnique({ where: { id: vehicleUnitId } });
      if (!unit) throw new NotFoundException('Không tìm thấy xe theo VIN/ID');

      if (unit.status === VehicleStatus.DELIVERED) {
        throw new BadRequestException('Không thể điều chỉnh trạng thái xe đã bàn giao');
      }
      if (unit.reservedByOrder && dto.status !== VehicleStatus.PRE_DELIVERY) {
        throw new BadRequestException(
          `Xe đang được giữ cho đơn hàng ${unit.reservedByOrder}. Vui lòng hủy đơn hàng nếu muốn giải phóng xe.`,
        );
      }

      const updated = await tx.vehicleUnit.update({
        data: { status: dto.status },
        where: { id: vehicleUnitId },
      });

      const txCode = await this.sequences.nextCode('GDK', tx);
      await tx.vehicleInventoryTransaction.create({
        data: {
          actorId,
          note: dto.note,
          toStatus: dto.status,
          vehicleUnitId: unit.id,
          fromStatus: unit.status,
          transactionCode: txCode,
          warehouseId: unit.warehouseId,
          type: VehicleTransactionType.ADJUSTMENT,
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: unit.id,
          scope: AuditScope.ERP,
          entityType: 'VehicleUnit',
          action: 'VEHICLE_STATUS_ADJUSTED',
          metadata: { vin: unit.vin, note: dto.note, to: dto.status, from: unit.status },
        },
        tx,
      );

      return serializeUnit(updated);
    });
  }

  async listTransactions(pagination: PaginationParams, vehicleUnitId?: string) {
    const where: Prisma.VehicleInventoryTransactionWhereInput = vehicleUnitId
      ? { vehicleUnitId }
      : {};
    const [items, total] = await Promise.all([
      this.prisma.vehicleInventoryTransaction.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: 'desc' }],
        include: {
          vehicleUnit: { select: { id: true, vin: true } },
          warehouse: { select: { id: true, code: true, name: true } },
        },
      }),
      this.prisma.vehicleInventoryTransaction.count({ where }),
    ]);
    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  // ---------------- INTERNAL TRANSFERS ----------------

  async listTransfers(pagination: PaginationParams) {
    const [items, total] = await Promise.all([
      this.prisma.vehicleTransfer.findMany({
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: 'desc' }],
        include: {
          toWarehouse: { select: { id: true, code: true, name: true } },
          fromWarehouse: { select: { id: true, code: true, name: true } },
          vehicleUnit: {
            select: {
              id: true,
              vin: true,
              status: true,
              version: { select: { name: true, model: { select: { name: true } } } },
            },
          },
        },
      }),
      this.prisma.vehicleTransfer.count(),
    ]);
    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async requestTransfer(actorId: string, dto: CreateTransferDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const unit = await tx.vehicleUnit.findUnique({ where: { id: dto.vehicleUnitId } });
      if (!unit) throw new NotFoundException('Không tìm thấy xe');
      if (unit.status !== VehicleStatus.IN_STOCK) {
        throw new BadRequestException('Chỉ có thể điều chuyển xe đang ở trạng thái IN_STOCK');
      }
      if (unit.warehouseId === dto.toWarehouseId) {
        throw new BadRequestException('Kho đích phải khác kho hiện tại');
      }

      const transferCode = await this.sequences.nextCode('DCK', tx);
      return tx.vehicleTransfer.create({
        data: {
          transferCode,
          requestedById: actorId,
          vehicleUnitId: unit.id,
          reason: dto.reason ?? null,
          toWarehouseId: dto.toWarehouseId,
          fromWarehouseId: unit.warehouseId,
          status: VehicleTransferStatus.REQUESTED,
        },
      });
    });
  }

  async approveTransfer(actorId: string, id: string) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const transfer = await tx.vehicleTransfer.findUnique({ where: { id } });
      if (!transfer) throw new NotFoundException('Không tìm thấy phiếu điều chuyển');
      if (transfer.status !== VehicleTransferStatus.REQUESTED) {
        throw new BadRequestException('Phiếu điều chuyển không ở trạng thái chờ duyệt');
      }
      return tx.vehicleTransfer.update({
        where: { id },
        data: { approvedById: actorId, status: VehicleTransferStatus.APPROVED },
      });
    });
  }

  async dispatchTransfer(actorId: string, id: string) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const transfer = await tx.vehicleTransfer.findUnique({ where: { id } });
      if (!transfer) throw new NotFoundException('Không tìm thấy phiếu điều chuyển');
      if (transfer.status !== VehicleTransferStatus.APPROVED) {
        throw new BadRequestException('Phiếu điều chuyển cần được phê duyệt trước khi xuất kho');
      }

      const unit = await tx.vehicleUnit.findUnique({ where: { id: transfer.vehicleUnitId } });
      if (!unit || unit.status !== VehicleStatus.IN_STOCK) {
        throw new BadRequestException('Xe không sẵn sàng để xuất điều chuyển');
      }

      await tx.vehicleUnit.update({
        where: { id: unit.id },
        data: { status: VehicleStatus.IN_TRANSIT },
      });

      const txCode = await this.sequences.nextCode('GDK', tx);
      await tx.vehicleInventoryTransaction.create({
        data: {
          actorId,
          vehicleUnitId: unit.id,
          transactionCode: txCode,
          referenceId: transfer.id,
          referenceType: 'VEHICLE_TRANSFER',
          fromStatus: VehicleStatus.IN_STOCK,
          toStatus: VehicleStatus.IN_TRANSIT,
          warehouseId: transfer.fromWarehouseId,
          type: VehicleTransactionType.TRANSFER_OUT,
          note: `Xuất điều chuyển ${transfer.transferCode}`,
        },
      });

      return tx.vehicleTransfer.update({
        where: { id },
        data: { dispatchedAt: new Date(), status: VehicleTransferStatus.IN_TRANSIT },
      });
    });
  }

  async receiveTransfer(actorId: string, id: string) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const transfer = await tx.vehicleTransfer.findUnique({ where: { id } });
      if (!transfer) throw new NotFoundException('Không tìm thấy phiếu điều chuyển');
      if (transfer.status !== VehicleTransferStatus.IN_TRANSIT) {
        throw new BadRequestException('Phiếu điều chuyển chưa ở trạng thái đang vận chuyển');
      }

      await tx.vehicleUnit.update({
        where: { id: transfer.vehicleUnitId },
        data: { status: VehicleStatus.IN_STOCK, warehouseId: transfer.toWarehouseId },
      });

      const txCode = await this.sequences.nextCode('GDK', tx);
      await tx.vehicleInventoryTransaction.create({
        data: {
          actorId,
          transactionCode: txCode,
          referenceId: transfer.id,
          toStatus: VehicleStatus.IN_STOCK,
          referenceType: 'VEHICLE_TRANSFER',
          warehouseId: transfer.toWarehouseId,
          fromStatus: VehicleStatus.IN_TRANSIT,
          vehicleUnitId: transfer.vehicleUnitId,
          type: VehicleTransactionType.TRANSFER_IN,
          note: `Nhận điều chuyển ${transfer.transferCode}`,
        },
      });

      return tx.vehicleTransfer.update({
        where: { id },
        data: { receivedAt: new Date(), status: VehicleTransferStatus.COMPLETED },
      });
    });
  }
}
