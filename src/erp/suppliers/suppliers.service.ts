import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';

import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { withSerializableTransaction } from '@/erp/common/erp-transaction.util';
import { DocumentSequenceService } from '@/erp/common/document-sequence.service';
import { AuditScope, type Prisma, SupplierType } from '@/generated/prisma/client';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';
import { type CreateSupplierDto, type UpdateSupplierDto } from '@/erp/suppliers/dto/supplier.dto';

@Injectable()
export class ErpSuppliersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly sequences: DocumentSequenceService,
  ) {}

  async listSuppliers(
    pagination: PaginationParams,
    filters?: { search?: string; isActive?: boolean; type?: SupplierType },
  ) {
    const query = filters?.search?.trim();
    const where: Prisma.SupplierWhereInput = {
      ...(filters?.type ? { type: filters.type } : {}),
      ...(filters?.isActive !== undefined ? { isActive: filters.isActive } : {}),
      ...(query
        ? {
            OR: [
              { supplierCode: { contains: query, mode: 'insensitive' } },
              { name: { contains: query, mode: 'insensitive' } },
              { contactPerson: { contains: query, mode: 'insensitive' } },
              { phone: { contains: query, mode: 'insensitive' } },
              { taxCode: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.supplier.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.supplier.count({ where }),
    ]);

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async createSupplier(actorId: string, dto: CreateSupplierDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      if (dto.taxCode) {
        const dup = await tx.supplier.findUnique({ where: { taxCode: dto.taxCode } });
        if (dup) throw new ConflictException(`Mã số thuế ${dto.taxCode} đã tồn tại`);
      }

      const supplierCode = await this.sequences.nextCode('NCC', tx);

      const supplier = await tx.supplier.create({
        data: {
          supplierCode,
          name: dto.name,
          email: dto.email ?? null,
          notes: dto.notes ?? null,
          phone: dto.phone ?? null,
          address: dto.address ?? null,
          taxCode: dto.taxCode ?? null,
          bankName: dto.bankName ?? null,
          bankAccount: dto.bankAccount ?? null,
          contactPerson: dto.contactPerson ?? null,
          paymentTermsDays: dto.paymentTermsDays ?? 30,
          type: dto.type ?? SupplierType.VEHICLE_DISTRIBUTOR,
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: supplier.id,
          scope: AuditScope.ERP,
          entityType: 'Supplier',
          action: 'SUPPLIER_CREATED',
          metadata: { name: supplier.name, supplierCode: supplier.supplierCode },
        },
        tx,
      );

      return supplier;
    });
  }

  async updateSupplier(actorId: string, id: string, dto: UpdateSupplierDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const current = await tx.supplier.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Không tìm thấy nhà cung cấp');

      const supplier = await tx.supplier.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.type !== undefined ? { type: dto.type } : {}),
          ...(dto.contactPerson !== undefined ? { contactPerson: dto.contactPerson } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.email !== undefined ? { email: dto.email } : {}),
          ...(dto.taxCode !== undefined ? { taxCode: dto.taxCode } : {}),
          ...(dto.address !== undefined ? { address: dto.address } : {}),
          ...(dto.bankName !== undefined ? { bankName: dto.bankName } : {}),
          ...(dto.bankAccount !== undefined ? { bankAccount: dto.bankAccount } : {}),
          ...(dto.paymentTermsDays !== undefined ? { paymentTermsDays: dto.paymentTermsDays } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: supplier.id,
          scope: AuditScope.ERP,
          entityType: 'Supplier',
          action: 'SUPPLIER_UPDATED',
          metadata: { isActive: supplier.isActive, supplierCode: supplier.supplierCode },
        },
        tx,
      );

      return supplier;
    });
  }
}
