import { Injectable, ConflictException, NotFoundException } from '@nestjs/common';

import {
  type CreateEmployeeDto,
  type UpdateEmployeeDto,
  type CreateDepartmentDto,
  type UpdateDepartmentDto,
  type CreateApprovalRuleDto,
  type UpdateApprovalRuleDto,
} from '@/erp/org/dto/org.dto';
import {
  optionalDecimalToNumber,
  withSerializableTransaction,
} from '@/erp/common/erp-transaction.util';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { DocumentSequenceService } from '@/erp/common/document-sequence.service';
import { AuditScope, type Prisma, type ApprovalModule } from '@/generated/prisma/client';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

const USER_SUMMARY_SELECT = {
  id: true,
  email: true,
  avatar: true,
  fullName: true,
  isActive: true,
  username: true,
  phoneNumber: true,
} as const;

@Injectable()
export class ErpOrgService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly sequences: DocumentSequenceService,
  ) {}

  // ---------------- DEPARTMENTS ----------------

  async listDepartments(pagination: PaginationParams, search?: string, isActive?: boolean) {
    const query = search?.trim();
    const where: Prisma.DepartmentWhereInput = {
      ...(isActive !== undefined ? { isActive } : {}),
      ...(query
        ? {
            OR: [
              { code: { contains: query, mode: 'insensitive' } },
              { name: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.department.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ code: 'asc' }, { id: 'asc' }],
        include: {
          _count: { select: { employees: true } },
          manager: { select: USER_SUMMARY_SELECT },
        },
      }),
      this.prisma.department.count({ where }),
    ]);

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async createDepartment(actorId: string, dto: CreateDepartmentDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      if (dto.managerId) {
        const manager = await tx.user.findUnique({ where: { id: dto.managerId } });
        if (!manager) throw new NotFoundException('Không tìm thấy người quản lý');
      }

      const existing = await tx.department.findUnique({
        where: { code: dto.code.toUpperCase() },
      });
      if (existing) throw new ConflictException(`Mã phòng ban ${dto.code} đã tồn tại`);

      const department = await tx.department.create({
        include: {
          _count: { select: { employees: true } },
          manager: { select: USER_SUMMARY_SELECT },
        },
        data: {
          name: dto.name,
          code: dto.code.toUpperCase(),
          isActive: dto.isActive ?? true,
          managerId: dto.managerId ?? null,
          description: dto.description ?? null,
        },
      });

      await this.auditService.log(
        {
          actorId,
          scope: AuditScope.ERP,
          entityId: department.id,
          entityType: 'Department',
          action: 'DEPARTMENT_CREATED',
          metadata: { code: department.code, name: department.name },
        },
        tx,
      );

      return department;
    });
  }

  async updateDepartment(actorId: string, id: string, dto: UpdateDepartmentDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const current = await tx.department.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Không tìm thấy phòng ban');

      if (dto.managerId) {
        const manager = await tx.user.findUnique({ where: { id: dto.managerId } });
        if (!manager) throw new NotFoundException('Không tìm thấy người quản lý');
      }

      const department = await tx.department.update({
        where: { id },
        include: {
          _count: { select: { employees: true } },
          manager: { select: USER_SUMMARY_SELECT },
        },
        data: {
          ...(dto.code !== undefined ? { code: dto.code.toUpperCase() } : {}),
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.managerId !== undefined ? { managerId: dto.managerId } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.auditService.log(
        {
          actorId,
          scope: AuditScope.ERP,
          entityId: department.id,
          entityType: 'Department',
          action: 'DEPARTMENT_UPDATED',
          metadata: { code: department.code, name: department.name, isActive: department.isActive },
        },
        tx,
      );

      return department;
    });
  }

  // ---------------- EMPLOYEES ----------------

  async listEmployees(
    pagination: PaginationParams,
    filters?: { search?: string; isActive?: boolean; departmentId?: string },
  ) {
    const query = filters?.search?.trim();
    const where: Prisma.EmployeeProfileWhereInput = {
      ...(filters?.isActive !== undefined ? { isActive: filters.isActive } : {}),
      ...(filters?.departmentId ? { departmentId: filters.departmentId } : {}),
      ...(query
        ? {
            OR: [
              { employeeCode: { contains: query, mode: 'insensitive' } },
              { position: { contains: query, mode: 'insensitive' } },
              { user: { fullName: { contains: query, mode: 'insensitive' } } },
              { user: { email: { contains: query, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.employeeProfile.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ employeeCode: 'asc' }, { id: 'asc' }],
        include: {
          department: { select: { id: true, code: true, name: true } },
          user: {
            select: {
              ...USER_SUMMARY_SELECT,
              roles: { select: { role: { select: { id: true, name: true } } } },
            },
          },
        },
      }),
      this.prisma.employeeProfile.count({ where }),
    ]);

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async createEmployee(actorId: string, dto: CreateEmployeeDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const user = await tx.user.findUnique({ where: { id: dto.userId } });
      if (!user) throw new NotFoundException('Không tìm thấy tài khoản người dùng');

      const existingProfile = await tx.employeeProfile.findUnique({
        where: { userId: dto.userId },
      });
      if (existingProfile) {
        throw new ConflictException('Tài khoản này đã có hồ sơ nhân viên');
      }

      if (dto.departmentId) {
        const dept = await tx.department.findUnique({ where: { id: dto.departmentId } });
        if (!dept) throw new NotFoundException('Không tìm thấy phòng ban');
      }

      const employeeCode = dto.employeeCode
        ? dto.employeeCode.toUpperCase()
        : await this.sequences.nextCode('NV', tx);

      const employee = await tx.employeeProfile.create({
        data: {
          employeeCode,
          userId: dto.userId,
          isActive: dto.isActive ?? true,
          position: dto.position ?? null,
          departmentId: dto.departmentId ?? null,
          hireDate: dto.hireDate ? new Date(dto.hireDate) : null,
        },
        include: {
          department: { select: { id: true, code: true, name: true } },
          user: {
            select: {
              ...USER_SUMMARY_SELECT,
              roles: { select: { role: { select: { id: true, name: true } } } },
            },
          },
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: employee.id,
          scope: AuditScope.ERP,
          action: 'EMPLOYEE_CREATED',
          entityType: 'EmployeeProfile',
          metadata: { userId: employee.userId, employeeCode: employee.employeeCode },
        },
        tx,
      );

      return employee;
    });
  }

  async updateEmployee(actorId: string, id: string, dto: UpdateEmployeeDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const current = await tx.employeeProfile.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Không tìm thấy hồ sơ nhân viên');

      if (dto.departmentId) {
        const dept = await tx.department.findUnique({ where: { id: dto.departmentId } });
        if (!dept) throw new NotFoundException('Không tìm thấy phòng ban');
      }

      const employee = await tx.employeeProfile.update({
        where: { id },
        include: {
          department: { select: { id: true, code: true, name: true } },
          user: {
            select: {
              ...USER_SUMMARY_SELECT,
              roles: { select: { role: { select: { id: true, name: true } } } },
            },
          },
        },
        data: {
          ...(dto.employeeCode !== undefined
            ? { employeeCode: dto.employeeCode.toUpperCase() }
            : {}),
          ...(dto.departmentId !== undefined ? { departmentId: dto.departmentId } : {}),
          ...(dto.position !== undefined ? { position: dto.position } : {}),
          ...(dto.hireDate !== undefined
            ? { hireDate: dto.hireDate ? new Date(dto.hireDate) : null }
            : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: employee.id,
          scope: AuditScope.ERP,
          action: 'EMPLOYEE_UPDATED',
          entityType: 'EmployeeProfile',
          metadata: { isActive: employee.isActive, employeeCode: employee.employeeCode },
        },
        tx,
      );

      return employee;
    });
  }

  // ---------------- APPROVAL RULES ----------------

  async listApprovalRules(module?: ApprovalModule) {
    const rules = await this.prisma.approvalRule.findMany({
      where: module ? { module } : undefined,
      orderBy: [{ module: 'asc' }, { code: 'asc' }],
    });

    return rules.map((rule) => ({
      ...rule,
      thresholdAmount: optionalDecimalToNumber(rule.thresholdAmount),
      thresholdPercent: optionalDecimalToNumber(rule.thresholdPercent),
    }));
  }

  async createApprovalRule(actorId: string, dto: CreateApprovalRuleDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const rule = await tx.approvalRule.create({
        data: {
          name: dto.name,
          module: dto.module,
          code: dto.code.toUpperCase(),
          isActive: dto.isActive ?? true,
          description: dto.description ?? null,
          requiredRoleName: dto.requiredRoleName,
          thresholdAmount: dto.thresholdAmount ?? null,
          thresholdPercent: dto.thresholdPercent ?? null,
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: rule.id,
          scope: AuditScope.ERP,
          entityType: 'ApprovalRule',
          action: 'APPROVAL_RULE_CREATED',
          metadata: { code: rule.code, module: rule.module },
        },
        tx,
      );

      return {
        ...rule,
        thresholdAmount: optionalDecimalToNumber(rule.thresholdAmount),
        thresholdPercent: optionalDecimalToNumber(rule.thresholdPercent),
      };
    });
  }

  async updateApprovalRule(actorId: string, id: string, dto: UpdateApprovalRuleDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const current = await tx.approvalRule.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Không tìm thấy quy tắc phê duyệt');

      const rule = await tx.approvalRule.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.thresholdPercent !== undefined ? { thresholdPercent: dto.thresholdPercent } : {}),
          ...(dto.thresholdAmount !== undefined ? { thresholdAmount: dto.thresholdAmount } : {}),
          ...(dto.requiredRoleName !== undefined ? { requiredRoleName: dto.requiredRoleName } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: rule.id,
          scope: AuditScope.ERP,
          entityType: 'ApprovalRule',
          action: 'APPROVAL_RULE_UPDATED',
          metadata: {
            code: rule.code,
            thresholdAmount: optionalDecimalToNumber(rule.thresholdAmount),
            thresholdPercent: optionalDecimalToNumber(rule.thresholdPercent),
          },
        },
        tx,
      );

      return {
        ...rule,
        thresholdAmount: optionalDecimalToNumber(rule.thresholdAmount),
        thresholdPercent: optionalDecimalToNumber(rule.thresholdPercent),
      };
    });
  }
}
