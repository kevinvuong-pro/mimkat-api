import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';

import {
  type CreateLeadDto,
  type CreateTestDriveDto,
  type UpdateTestDriveDto,
  type CreateInteractionDto,
  type TransitionLeadStatusDto,
} from '@/erp/crm/dto/crm.dto';
import {
  AuditScope,
  LeadStatus,
  type Prisma,
  CustomerType,
  TestDriveStatus,
} from '@/generated/prisma/client';
import {
  optionalDecimalToNumber,
  withSerializableTransaction,
} from '@/erp/common/erp-transaction.util';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { DocumentSequenceService } from '@/erp/common/document-sequence.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

export const ALLOWED_LEAD_TRANSITIONS: Record<LeadStatus, LeadStatus[]> = {
  WON: [],
  LOST: [LeadStatus.NEW],
  NEW: [LeadStatus.CONTACTED, LeadStatus.LOST],
  OPPORTUNITY: [LeadStatus.WON, LeadStatus.LOST],
  CONTACTED: [LeadStatus.QUALIFIED, LeadStatus.LOST],
  QUALIFIED: [LeadStatus.OPPORTUNITY, LeadStatus.LOST],
};

function serializeLead<T extends { budgetAmount: null | Prisma.Decimal }>(lead: T) {
  return {
    ...lead,
    budgetAmount: optionalDecimalToNumber(lead.budgetAmount),
  };
}

@Injectable()
export class ErpCrmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly sequences: DocumentSequenceService,
  ) {}

  async listLeads(
    pagination: PaginationParams,
    filters?: { search?: string; status?: LeadStatus; assignedToId?: string },
  ) {
    const query = filters?.search?.trim();
    const where: Prisma.LeadWhereInput = {
      ...(filters?.status ? { status: filters.status } : {}),
      ...(filters?.assignedToId ? { assignedToId: filters.assignedToId } : {}),
      ...(query
        ? {
            OR: [
              { leadCode: { contains: query, mode: 'insensitive' } },
              { fullName: { contains: query, mode: 'insensitive' } },
              { phone: { contains: query, mode: 'insensitive' } },
              { interestedModelText: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.lead.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        include: {
          _count: { select: { testDrives: true, interactions: true } },
          assignedTo: { select: { id: true, email: true, avatar: true, fullName: true } },
          convertedCustomer: { select: { id: true, fullName: true, customerCode: true } },
        },
      }),
      this.prisma.lead.count({ where }),
    ]);

    return createPaginatedData(rows.map(serializeLead), total, pagination.page, pagination.limit);
  }

  async createLead(actorId: string, dto: CreateLeadDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const leadCode = await this.sequences.nextCode('LD', tx);
      const lead = await tx.lead.create({
        include: {
          assignedTo: { select: { id: true, email: true, avatar: true, fullName: true } },
        },
        data: {
          leadCode,
          phone: dto.phone,
          source: dto.source,
          fullName: dto.fullName,
          email: dto.email ?? null,
          notes: dto.notes ?? null,
          budgetAmount: dto.budgetAmount ?? null,
          assignedToId: dto.assignedToId ?? actorId,
          interestedModelText: dto.interestedModelText ?? null,
          nextFollowUpAt: dto.nextFollowUpAt ? new Date(dto.nextFollowUpAt) : null,
          expectedCloseDate: dto.expectedCloseDate ? new Date(dto.expectedCloseDate) : null,
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: lead.id,
          entityType: 'Lead',
          scope: AuditScope.ERP,
          action: 'LEAD_CREATED',
          metadata: { phone: lead.phone, source: lead.source, leadCode: lead.leadCode },
        },
        tx,
      );

      return serializeLead(lead);
    });
  }

  async transitionLeadStatus(actorId: string, id: string, dto: TransitionLeadStatusDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const current = await tx.lead.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Không tìm thấy khách hàng tiềm năng (Lead)');

      const allowed = ALLOWED_LEAD_TRANSITIONS[current.status];
      if (!allowed.includes(dto.status)) {
        throw new BadRequestException(
          `Không thể chuyển trạng thái Lead từ ${current.status} sang ${dto.status}`,
        );
      }

      if (dto.status === LeadStatus.LOST && !dto.lostReason?.trim()) {
        throw new BadRequestException('Vui lòng nhập lý do mất khách hàng (lostReason)');
      }

      const updated = await tx.lead.update({
        where: { id },
        data: {
          status: dto.status,
          ...(dto.status === LeadStatus.LOST ? { lostReason: dto.lostReason } : {}),
        },
        include: {
          assignedTo: { select: { id: true, email: true, avatar: true, fullName: true } },
          convertedCustomer: { select: { id: true, fullName: true, customerCode: true } },
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: id,
          entityType: 'Lead',
          scope: AuditScope.ERP,
          action: 'LEAD_STATUS_CHANGED',
          metadata: { to: dto.status, from: current.status, leadCode: current.leadCode },
        },
        tx,
      );

      return serializeLead(updated);
    });
  }

  async convertLeadToCustomer(actorId: string, leadId: string) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const lead = await tx.lead.findUnique({ where: { id: leadId } });
      if (!lead) throw new NotFoundException('Không tìm thấy Lead');
      if (lead.status === LeadStatus.LOST) {
        throw new BadRequestException('Vui lòng mở lại Lead trước khi chuyển đổi thành khách hàng');
      }
      if (lead.convertedCustomerId) {
        throw new BadRequestException('Lead này đã được chuyển đổi thành khách hàng trước đó');
      }

      // Reuse existing customer if exact phone match exists (duplicate prevention)
      let customer = await tx.customer.findFirst({ where: { phone: lead.phone } });
      if (!customer) {
        const customerCode = await this.sequences.nextCode('KH', tx);
        customer = await tx.customer.create({
          data: {
            customerCode,
            phone: lead.phone,
            fullName: lead.fullName,
            email: lead.email ?? null,
            type: CustomerType.INDIVIDUAL,
            assignedToId: lead.assignedToId ?? actorId,
            notes: lead.notes
              ? `Chuyển đổi từ Lead ${lead.leadCode}: ${lead.notes}`
              : `Chuyển đổi từ Lead ${lead.leadCode}`,
          },
        });
      }

      const updatedLead = await tx.lead.update({
        where: { id: leadId },
        include: {
          convertedCustomer: {
            select: { id: true, phone: true, fullName: true, customerCode: true },
          },
        },
        data: {
          convertedCustomerId: customer.id,
          status: lead.status === LeadStatus.OPPORTUNITY ? LeadStatus.WON : lead.status,
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: leadId,
          entityType: 'Lead',
          scope: AuditScope.ERP,
          action: 'LEAD_CONVERTED',
          metadata: {
            customerId: customer.id,
            leadCode: lead.leadCode,
            customerCode: customer.customerCode,
          },
        },
        tx,
      );

      return { customer, lead: serializeLead(updatedLead) };
    });
  }

  async addInteraction(actorId: string, dto: CreateInteractionDto) {
    if (!dto.customerId && !dto.leadId) {
      throw new BadRequestException('Cần chọn khách hàng hoặc Lead để ghi nhận tương tác');
    }
    const interaction = await this.prisma.customerInteraction.create({
      data: {
        type: dto.type,
        content: dto.content,
        createdById: actorId,
        leadId: dto.leadId ?? null,
        subject: dto.subject ?? null,
        customerId: dto.customerId ?? null,
        followUpAt: dto.followUpAt ? new Date(dto.followUpAt) : null,
      },
    });

    if (dto.leadId && dto.followUpAt) {
      await this.prisma.lead.update({
        where: { id: dto.leadId },
        data: { nextFollowUpAt: new Date(dto.followUpAt) },
      });
    }

    return interaction;
  }

  async listTestDrives(pagination: PaginationParams) {
    const [items, total] = await Promise.all([
      this.prisma.testDrive.findMany({
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ scheduledAt: 'desc' }],
        include: {
          lead: { select: { id: true, phone: true, fullName: true, leadCode: true } },
          vehicleUnit: {
            select: {
              id: true,
              vin: true,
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
      this.prisma.testDrive.count(),
    ]);

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async createTestDrive(actorId: string, dto: CreateTestDriveDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const lead = await tx.lead.findUnique({ where: { id: dto.leadId } });
      if (!lead) throw new NotFoundException('Không tìm thấy Lead');

      const testDriveCode = await this.sequences.nextCode('LT', tx);
      return tx.testDrive.create({
        data: {
          testDriveCode,
          leadId: dto.leadId,
          createdById: actorId,
          scheduledAt: new Date(dto.scheduledAt),
          licenseNumber: dto.licenseNumber ?? null,
          vehicleUnitId: dto.vehicleUnitId ?? null,
        },
      });
    });
  }

  async updateTestDrive(id: string, dto: UpdateTestDriveDto) {
    const td = await this.prisma.testDrive.findUnique({ where: { id } });
    if (!td) throw new NotFoundException('Không tìm thấy lịch lái thử');
    if (td.status !== TestDriveStatus.SCHEDULED) {
      throw new BadRequestException(`Không thể cập nhật lịch lái thử ở trạng thái ${td.status}`);
    }
    return this.prisma.testDrive.update({
      where: { id },
      data: {
        status: dto.status,
        ...(dto.feedback !== undefined ? { feedback: dto.feedback } : {}),
      },
    });
  }
}
