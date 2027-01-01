import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';

import {
  type CreateWarehouseDto,
  type UpdateWarehouseDto,
} from '@/erp/warehouses/dto/warehouse.dto';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { withSerializableTransaction } from '@/erp/common/erp-transaction.util';
import { AuditScope, type Prisma, WarehouseType } from '@/generated/prisma/client';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

@Injectable()
export class ErpWarehousesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listWarehouses(
    pagination: PaginationParams,
    filters?: { search?: string; isActive?: boolean; type?: WarehouseType },
  ) {
    const query = filters?.search?.trim();
    const where: Prisma.WarehouseWhereInput = {
      ...(filters?.type ? { type: filters.type } : {}),
      ...(filters?.isActive !== undefined ? { isActive: filters.isActive } : {}),
      ...(query
        ? {
            OR: [
              { code: { contains: query, mode: 'insensitive' } },
              { name: { contains: query, mode: 'insensitive' } },
              { address: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.warehouse.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ code: 'asc' }, { id: 'asc' }],
        include: {
          manager: { select: { id: true, email: true, avatar: true, fullName: true } },
        },
      }),
      this.prisma.warehouse.count({ where }),
    ]);

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async createWarehouse(actorId: string, dto: CreateWarehouseDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const code = dto.code.toUpperCase();
      const dup = await tx.warehouse.findUnique({ where: { code } });
      if (dup) throw new ConflictException(`Mã kho ${code} đã tồn tại`);

      if (dto.managerId) {
        const manager = await tx.user.findUnique({ where: { id: dto.managerId } });
        if (!manager) throw new NotFoundException('Không tìm thấy thủ kho/người quản lý');
      }

      const warehouse = await tx.warehouse.create({
        include: {
          manager: { select: { id: true, email: true, avatar: true, fullName: true } },
        },
        data: {
          code,
          name: dto.name,
          address: dto.address ?? null,
          capacity: dto.capacity ?? null,
          managerId: dto.managerId ?? null,
          type: dto.type ?? WarehouseType.VEHICLE,
        },
      });

      await this.auditService.log(
        {
          actorId,
          scope: AuditScope.ERP,
          entityId: warehouse.id,
          entityType: 'Warehouse',
          action: 'WAREHOUSE_CREATED',
          metadata: { code: warehouse.code, name: warehouse.name, type: warehouse.type },
        },
        tx,
      );

      return warehouse;
    });
  }

  async updateWarehouse(actorId: string, id: string, dto: UpdateWarehouseDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const current = await tx.warehouse.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Không tìm thấy kho');

      if (dto.managerId) {
        const manager = await tx.user.findUnique({ where: { id: dto.managerId } });
        if (!manager) throw new NotFoundException('Không tìm thấy thủ kho/người quản lý');
      }

      const warehouse = await tx.warehouse.update({
        where: { id },
        include: {
          manager: { select: { id: true, email: true, avatar: true, fullName: true } },
        },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.type !== undefined ? { type: dto.type } : {}),
          ...(dto.address !== undefined ? { address: dto.address } : {}),
          ...(dto.managerId !== undefined ? { managerId: dto.managerId } : {}),
          ...(dto.capacity !== undefined ? { capacity: dto.capacity } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.auditService.log(
        {
          actorId,
          scope: AuditScope.ERP,
          entityId: warehouse.id,
          entityType: 'Warehouse',
          action: 'WAREHOUSE_UPDATED',
          metadata: { code: warehouse.code, isActive: warehouse.isActive },
        },
        tx,
      );

      return warehouse;
    });
  }
}
