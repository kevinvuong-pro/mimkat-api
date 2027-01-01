import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';

import {
  type CreateCustomerDto,
  type UpdateCustomerDto,
  type CreateCustomerSegmentDto,
} from '@/erp/customers/dto/customer.dto';
import {
  optionalDecimalToNumber,
  withSerializableTransaction,
} from '@/erp/common/erp-transaction.util';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { DocumentSequenceService } from '@/erp/common/document-sequence.service';
import { AuditScope, type Prisma, CustomerType } from '@/generated/prisma/client';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

function serializeCustomer<
  T extends { segment: null | { discountPercent: null | Prisma.Decimal } },
>(customer: T) {
  return {
    ...customer,
    segment: customer.segment
      ? {
          ...customer.segment,
          discountPercent: optionalDecimalToNumber(customer.segment.discountPercent),
        }
      : null,
  };
}

@Injectable()
export class ErpCustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly sequences: DocumentSequenceService,
  ) {}

  async listSegments() {
    const rows = await this.prisma.customerSegment.findMany({
      orderBy: [{ code: 'asc' }],
      include: { _count: { select: { customers: true } } },
    });
    return rows.map((row) => ({
      ...row,
      discountPercent: optionalDecimalToNumber(row.discountPercent),
    }));
  }

  async createSegment(dto: CreateCustomerSegmentDto) {
    const row = await this.prisma.customerSegment.create({
      data: {
        name: dto.name,
        code: dto.code.toUpperCase(),
        description: dto.description ?? null,
        discountPercent: dto.discountPercent ?? null,
      },
    });
    return {
      ...row,
      discountPercent: optionalDecimalToNumber(row.discountPercent),
    };
  }

  async findDuplicates(params: {
    email?: string;
    phone?: string;
    taxCode?: string;
    excludeId?: string;
    nationalId?: string;
  }) {
    const orConditions: Prisma.CustomerWhereInput[] = [];
    if (params.phone?.trim()) orConditions.push({ phone: params.phone.trim() });
    if (params.email?.trim()) {
      orConditions.push({ email: { mode: 'insensitive', equals: params.email.trim() } });
    }
    if (params.nationalId?.trim()) orConditions.push({ nationalId: params.nationalId.trim() });
    if (params.taxCode?.trim()) orConditions.push({ taxCode: params.taxCode.trim() });

    if (orConditions.length === 0) return [];

    return this.prisma.customer.findMany({
      take: 10,
      where: {
        OR: orConditions,
        ...(params.excludeId ? { id: { not: params.excludeId } } : {}),
      },
      select: {
        id: true,
        type: true,
        email: true,
        phone: true,
        taxCode: true,
        fullName: true,
        nationalId: true,
        customerCode: true,
      },
    });
  }

  async listCustomers(
    pagination: PaginationParams,
    filters?: {
      search?: string;
      isActive?: boolean;
      segmentId?: string;
      type?: CustomerType;
      assignedToId?: string;
    },
  ) {
    const query = filters?.search?.trim();
    const where: Prisma.CustomerWhereInput = {
      ...(filters?.type ? { type: filters.type } : {}),
      ...(filters?.segmentId ? { segmentId: filters.segmentId } : {}),
      ...(filters?.assignedToId ? { assignedToId: filters.assignedToId } : {}),
      ...(filters?.isActive !== undefined ? { isActive: filters.isActive } : {}),
      ...(query
        ? {
            OR: [
              { customerCode: { contains: query, mode: 'insensitive' } },
              { fullName: { contains: query, mode: 'insensitive' } },
              { companyName: { contains: query, mode: 'insensitive' } },
              { phone: { contains: query, mode: 'insensitive' } },
              { email: { contains: query, mode: 'insensitive' } },
              { nationalId: { contains: query, mode: 'insensitive' } },
              { taxCode: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        include: {
          assignedTo: { select: { id: true, email: true, avatar: true, fullName: true } },
          segment: { select: { id: true, code: true, name: true, discountPercent: true } },
        },
      }),
      this.prisma.customer.count({ where }),
    ]);

    return createPaginatedData(
      rows.map(serializeCustomer),
      total,
      pagination.page,
      pagination.limit,
    );
  }

  async getCustomer(id: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id },
      include: {
        assignedTo: { select: { id: true, email: true, avatar: true, fullName: true } },
        segment: { select: { id: true, code: true, name: true, discountPercent: true } },
      },
    });
    if (!customer) throw new NotFoundException('Không tìm thấy khách hàng');
    return serializeCustomer(customer);
  }

  async createCustomer(actorId: string, dto: CreateCustomerDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      if (dto.nationalId) {
        const dup = await tx.customer.findUnique({ where: { nationalId: dto.nationalId } });
        if (dup) throw new ConflictException(`CCCD/CMND ${dto.nationalId} đã tồn tại`);
      }
      if (dto.taxCode) {
        const dup = await tx.customer.findUnique({ where: { taxCode: dto.taxCode } });
        if (dup) throw new ConflictException(`Mã số thuế ${dto.taxCode} đã tồn tại`);
      }

      const customerCode = await this.sequences.nextCode('KH', tx);

      const customer = await tx.customer.create({
        include: {
          assignedTo: { select: { id: true, email: true, avatar: true, fullName: true } },
          segment: { select: { id: true, code: true, name: true, discountPercent: true } },
        },
        data: {
          customerCode,
          phone: dto.phone,
          fullName: dto.fullName,
          email: dto.email ?? null,
          notes: dto.notes ?? null,
          gender: dto.gender ?? null,
          address: dto.address ?? null,
          taxCode: dto.taxCode ?? null,
          province: dto.province ?? null,
          segmentId: dto.segmentId ?? null,
          nationalId: dto.nationalId ?? null,
          companyName: dto.companyName ?? null,
          assignedToId: dto.assignedToId ?? actorId,
          type: dto.type ?? CustomerType.INDIVIDUAL,
          dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null,
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: customer.id,
          scope: AuditScope.ERP,
          entityType: 'Customer',
          action: 'CUSTOMER_CREATED',
          metadata: { fullName: customer.fullName, customerCode: customer.customerCode },
        },
        tx,
      );

      return serializeCustomer(customer);
    });
  }

  async updateCustomer(actorId: string, id: string, dto: UpdateCustomerDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const current = await tx.customer.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Không tìm thấy khách hàng');

      const customer = await tx.customer.update({
        where: { id },
        include: {
          assignedTo: { select: { id: true, email: true, avatar: true, fullName: true } },
          segment: { select: { id: true, code: true, name: true, discountPercent: true } },
        },
        data: {
          ...(dto.type !== undefined ? { type: dto.type } : {}),
          ...(dto.fullName !== undefined ? { fullName: dto.fullName } : {}),
          ...(dto.companyName !== undefined ? { companyName: dto.companyName } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.email !== undefined ? { email: dto.email } : {}),
          ...(dto.nationalId !== undefined ? { nationalId: dto.nationalId } : {}),
          ...(dto.taxCode !== undefined ? { taxCode: dto.taxCode } : {}),
          ...(dto.address !== undefined ? { address: dto.address } : {}),
          ...(dto.province !== undefined ? { province: dto.province } : {}),
          ...(dto.segmentId !== undefined ? { segmentId: dto.segmentId } : {}),
          ...(dto.assignedToId !== undefined ? { assignedToId: dto.assignedToId } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: customer.id,
          scope: AuditScope.ERP,
          entityType: 'Customer',
          action: 'CUSTOMER_UPDATED',
          metadata: { isActive: customer.isActive, customerCode: customer.customerCode },
        },
        tx,
      );

      return serializeCustomer(customer);
    });
  }
}
