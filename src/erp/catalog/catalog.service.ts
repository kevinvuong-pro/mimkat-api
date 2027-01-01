import {
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';

import {
  AuditScope,
  type Prisma,
  type VehicleFuelType,
  type VehicleColorType,
} from '@/generated/prisma/client';
import {
  type CreateBrandDto,
  type CreateColorDto,
  type CreateModelDto,
  type UpdateBrandDto,
  type UpdateModelDto,
  type CreateVersionDto,
  type UpdateVersionDto,
  type CreateAccessoryDto,
  type UpdateAccessoryDto,
  type CreateGenerationDto,
} from '@/erp/catalog/dto/catalog.dto';
import {
  decimalToNumber,
  optionalDecimalToNumber,
  withSerializableTransaction,
} from '@/erp/common/erp-transaction.util';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { createPaginatedData, type PaginationParams } from '@/common/utils/pagination.util';

function serializeVersion<
  T extends {
    listPrice: Prisma.Decimal;
    promoPrice: null | Prisma.Decimal;
    colors?: { color: unknown; priceDelta: Prisma.Decimal }[];
  },
>(v: T) {
  return {
    ...v,
    listPrice: decimalToNumber(v.listPrice),
    promoPrice: optionalDecimalToNumber(v.promoPrice),
    ...(v.colors
      ? {
          colors: v.colors.map((c) => ({
            ...c,
            priceDelta: decimalToNumber(c.priceDelta),
          })),
        }
      : {}),
  };
}

function serializeAccessory<
  T extends { unitPrice: Prisma.Decimal; costPrice: null | Prisma.Decimal },
>(a: T) {
  return {
    ...a,
    unitPrice: decimalToNumber(a.unitPrice),
    costPrice: optionalDecimalToNumber(a.costPrice),
  };
}

@Injectable()
export class ErpCatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  // ---------------- BRANDS ----------------

  async listBrands(pagination: PaginationParams, search?: string, isActive?: boolean) {
    const query = search?.trim();
    const where: Prisma.VehicleBrandWhereInput = {
      ...(isActive !== undefined ? { isActive } : {}),
      ...(query
        ? {
            OR: [
              { code: { contains: query, mode: 'insensitive' } },
              { name: { contains: query, mode: 'insensitive' } },
              { country: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.vehicleBrand.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        include: { _count: { select: { models: true } } },
      }),
      this.prisma.vehicleBrand.count({ where }),
    ]);

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async createBrand(actorId: string, dto: CreateBrandDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const code = dto.code.toUpperCase();
      const dup = await tx.vehicleBrand.findFirst({
        where: { OR: [{ code }, { name: { equals: dto.name, mode: 'insensitive' } }] },
      });
      if (dup) throw new ConflictException('Hãng xe đã tồn tại');

      const brand = await tx.vehicleBrand.create({
        include: { _count: { select: { models: true } } },
        data: {
          code,
          name: dto.name,
          country: dto.country ?? null,
          logoUrl: dto.logoUrl ?? null,
          isActive: dto.isActive ?? true,
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: brand.id,
          scope: AuditScope.ERP,
          entityType: 'VehicleBrand',
          action: 'VEHICLE_BRAND_CREATED',
          metadata: { code: brand.code, name: brand.name },
        },
        tx,
      );

      return brand;
    });
  }

  async updateBrand(actorId: string, id: string, dto: UpdateBrandDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const current = await tx.vehicleBrand.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Không tìm thấy hãng xe');

      const brand = await tx.vehicleBrand.update({
        where: { id },
        include: { _count: { select: { models: true } } },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.country !== undefined ? { country: dto.country } : {}),
          ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: brand.id,
          scope: AuditScope.ERP,
          entityType: 'VehicleBrand',
          action: 'VEHICLE_BRAND_UPDATED',
          metadata: { code: brand.code, name: brand.name, isActive: brand.isActive },
        },
        tx,
      );

      return brand;
    });
  }

  // ---------------- MODELS ----------------

  async listModels(
    pagination: PaginationParams,
    filters?: { search?: string; brandId?: string; segment?: string; isActive?: boolean },
  ) {
    const query = filters?.search?.trim();
    const where: Prisma.VehicleModelWhereInput = {
      ...(filters?.isActive !== undefined ? { isActive: filters.isActive } : {}),
      ...(filters?.brandId ? { brandId: filters.brandId } : {}),
      ...(filters?.segment ? { segment: filters.segment } : {}),
      ...(query
        ? {
            OR: [
              { code: { contains: query, mode: 'insensitive' } },
              { name: { contains: query, mode: 'insensitive' } },
              { brand: { name: { contains: query, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.vehicleModel.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ brand: { name: 'asc' } }, { name: 'asc' }],
        include: {
          brand: { select: { id: true, code: true, name: true } },
          _count: { select: { versions: true, generations: true } },
        },
      }),
      this.prisma.vehicleModel.count({ where }),
    ]);

    return createPaginatedData(items, total, pagination.page, pagination.limit);
  }

  async createModel(actorId: string, dto: CreateModelDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const brand = await tx.vehicleBrand.findUnique({ where: { id: dto.brandId } });
      if (!brand) throw new NotFoundException('Không tìm thấy hãng xe');

      const model = await tx.vehicleModel.create({
        include: {
          brand: { select: { id: true, code: true, name: true } },
          _count: { select: { versions: true, generations: true } },
        },
        data: {
          name: dto.name,
          brandId: dto.brandId,
          code: dto.code.toUpperCase(),
          segment: dto.segment ?? null,
          isActive: dto.isActive ?? true,
          description: dto.description ?? null,
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: model.id,
          scope: AuditScope.ERP,
          entityType: 'VehicleModel',
          action: 'VEHICLE_MODEL_CREATED',
          metadata: { code: model.code, name: model.name, brand: brand.name },
        },
        tx,
      );

      return model;
    });
  }

  async updateModel(actorId: string, id: string, dto: UpdateModelDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const current = await tx.vehicleModel.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Không tìm thấy dòng xe');

      const model = await tx.vehicleModel.update({
        where: { id },
        include: {
          brand: { select: { id: true, code: true, name: true } },
          _count: { select: { versions: true, generations: true } },
        },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.segment !== undefined ? { segment: dto.segment } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      return model;
    });
  }

  // ---------------- GENERATIONS ----------------

  async createGeneration(dto: CreateGenerationDto) {
    if (dto.yearTo !== undefined && dto.yearTo !== null && dto.yearTo < dto.yearFrom) {
      throw new BadRequestException('Năm kết thúc phải lớn hơn hoặc bằng năm bắt đầu');
    }
    const model = await this.prisma.vehicleModel.findUnique({ where: { id: dto.modelId } });
    if (!model) throw new NotFoundException('Không tìm thấy dòng xe');

    return this.prisma.vehicleGeneration.create({
      data: {
        name: dto.name,
        modelId: dto.modelId,
        yearFrom: dto.yearFrom,
        yearTo: dto.yearTo ?? null,
      },
    });
  }

  // ---------------- COLORS ----------------

  async listColors(type?: VehicleColorType) {
    return this.prisma.vehicleColor.findMany({
      where: type ? { type } : undefined,
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    });
  }

  async createColor(dto: CreateColorDto) {
    return this.prisma.vehicleColor.create({
      data: {
        name: dto.name,
        type: dto.type,
        code: dto.code.toUpperCase(),
        hexCode: dto.hexCode ?? null,
        isActive: dto.isActive ?? true,
      },
    });
  }

  // ---------------- VERSIONS ----------------

  async listVersions(
    pagination: PaginationParams,
    filters?: {
      search?: string;
      brandId?: string;
      modelId?: string;
      isActive?: boolean;
      fuelType?: VehicleFuelType;
    },
  ) {
    const query = filters?.search?.trim();
    const where: Prisma.VehicleVersionWhereInput = {
      ...(filters?.isActive !== undefined ? { isActive: filters.isActive } : {}),
      ...(filters?.modelId ? { modelId: filters.modelId } : {}),
      ...(filters?.brandId ? { model: { brandId: filters.brandId } } : {}),
      ...(filters?.fuelType ? { fuelType: filters.fuelType } : {}),
      ...(query
        ? {
            OR: [
              { code: { contains: query, mode: 'insensitive' } },
              { name: { contains: query, mode: 'insensitive' } },
              { model: { name: { contains: query, mode: 'insensitive' } } },
              { model: { brand: { name: { contains: query, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.vehicleVersion.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ modelYear: 'desc' }, { code: 'asc' }],
        include: {
          colors: { include: { color: true } },
          generation: { select: { id: true, name: true, yearTo: true, yearFrom: true } },
          model: {
            select: {
              id: true,
              code: true,
              name: true,
              segment: true,
              brand: { select: { id: true, code: true, name: true } },
            },
          },
        },
      }),
      this.prisma.vehicleVersion.count({ where }),
    ]);

    return createPaginatedData(
      rows.map(serializeVersion),
      total,
      pagination.page,
      pagination.limit,
    );
  }

  async createVersion(actorId: string, dto: CreateVersionDto) {
    if (dto.promoPrice !== undefined && dto.promoPrice !== null && dto.promoPrice > dto.listPrice) {
      throw new BadRequestException('Giá khuyến mãi không được lớn hơn giá niêm yết');
    }

    return withSerializableTransaction(this.prisma, async (tx) => {
      const model = await tx.vehicleModel.findUnique({ where: { id: dto.modelId } });
      if (!model) throw new NotFoundException('Không tìm thấy dòng xe');

      const version = await tx.vehicleVersion.create({
        include: {
          colors: { include: { color: true } },
          generation: { select: { id: true, name: true, yearTo: true, yearFrom: true } },
          model: {
            select: {
              id: true,
              code: true,
              name: true,
              segment: true,
              brand: { select: { id: true, code: true, name: true } },
            },
          },
        },
        data: {
          name: dto.name,
          modelId: dto.modelId,
          fuelType: dto.fuelType,
          listPrice: dto.listPrice,
          modelYear: dto.modelYear,
          seats: dto.seats ?? null,
          code: dto.code.toUpperCase(),
          imageUrl: dto.imageUrl ?? null,
          isActive: dto.isActive ?? true,
          transmission: dto.transmission,
          drivetrain: dto.drivetrain ?? null,
          engineSpec: dto.engineSpec ?? null,
          horsepower: dto.horsepower ?? null,
          promoPrice: dto.promoPrice ?? null,
          generationId: dto.generationId ?? null,
          displacementCc: dto.displacementCc ?? null,
          standardEquipment: dto.standardEquipment ?? [],
          ...(dto.colorIds?.length
            ? {
                colors: {
                  create: [...new Set(dto.colorIds)].map((colorId) => ({ colorId, priceDelta: 0 })),
                },
              }
            : {}),
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: version.id,
          scope: AuditScope.ERP,
          entityType: 'VehicleVersion',
          action: 'VEHICLE_VERSION_CREATED',
          metadata: { code: version.code, name: version.name, listPrice: dto.listPrice },
        },
        tx,
      );

      return serializeVersion(version);
    });
  }

  async updateVersion(actorId: string, id: string, dto: UpdateVersionDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const current = await tx.vehicleVersion.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Không tìm thấy phiên bản xe');

      const nextListPrice = dto.listPrice ?? decimalToNumber(current.listPrice);
      const nextPromoPrice =
        dto.promoPrice !== undefined ? dto.promoPrice : optionalDecimalToNumber(current.promoPrice);
      if (nextPromoPrice !== null && nextPromoPrice > nextListPrice) {
        throw new BadRequestException('Giá khuyến mãi không được lớn hơn giá niêm yết');
      }

      const version = await tx.vehicleVersion.update({
        where: { id },
        include: {
          colors: { include: { color: true } },
          generation: { select: { id: true, name: true, yearTo: true, yearFrom: true } },
          model: {
            select: {
              id: true,
              code: true,
              name: true,
              segment: true,
              brand: { select: { id: true, code: true, name: true } },
            },
          },
        },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.modelYear !== undefined ? { modelYear: dto.modelYear } : {}),
          ...(dto.engineSpec !== undefined ? { engineSpec: dto.engineSpec } : {}),
          ...(dto.listPrice !== undefined ? { listPrice: dto.listPrice } : {}),
          ...(dto.promoPrice !== undefined ? { promoPrice: dto.promoPrice } : {}),
          ...(dto.standardEquipment !== undefined
            ? { standardEquipment: dto.standardEquipment }
            : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.auditService.log(
        {
          actorId,
          entityId: version.id,
          scope: AuditScope.ERP,
          entityType: 'VehicleVersion',
          action: 'VEHICLE_VERSION_UPDATED',
          metadata: { code: version.code, listPrice: nextListPrice, promoPrice: nextPromoPrice },
        },
        tx,
      );

      return serializeVersion(version);
    });
  }

  // ---------------- ACCESSORIES ----------------

  async listAccessories(
    pagination: PaginationParams,
    filters?: { search?: string; category?: string; isActive?: boolean },
  ) {
    const query = filters?.search?.trim();
    const where: Prisma.AccessoryWhereInput = {
      ...(filters?.isActive !== undefined ? { isActive: filters.isActive } : {}),
      ...(filters?.category ? { category: filters.category } : {}),
      ...(query
        ? {
            OR: [
              { code: { contains: query, mode: 'insensitive' } },
              { name: { contains: query, mode: 'insensitive' } },
              { category: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.accessory.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ code: 'asc' }],
      }),
      this.prisma.accessory.count({ where }),
    ]);

    return createPaginatedData(
      rows.map(serializeAccessory),
      total,
      pagination.page,
      pagination.limit,
    );
  }

  async createAccessory(actorId: string, dto: CreateAccessoryDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const accessory = await tx.accessory.create({
        data: {
          name: dto.name,
          unitPrice: dto.unitPrice,
          code: dto.code.toUpperCase(),
          category: dto.category ?? null,
          isActive: dto.isActive ?? true,
          costPrice: dto.costPrice ?? null,
          description: dto.description ?? null,
        },
      });

      await this.auditService.log(
        {
          actorId,
          scope: AuditScope.ERP,
          entityId: accessory.id,
          entityType: 'Accessory',
          action: 'ACCESSORY_CREATED',
          metadata: { code: accessory.code, unitPrice: dto.unitPrice },
        },
        tx,
      );

      return serializeAccessory(accessory);
    });
  }

  async updateAccessory(actorId: string, id: string, dto: UpdateAccessoryDto) {
    return withSerializableTransaction(this.prisma, async (tx) => {
      const current = await tx.accessory.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('Không tìm thấy phụ kiện');

      const accessory = await tx.accessory.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.category !== undefined ? { category: dto.category } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.unitPrice !== undefined ? { unitPrice: dto.unitPrice } : {}),
          ...(dto.costPrice !== undefined ? { costPrice: dto.costPrice } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      return serializeAccessory(accessory);
    });
  }
}
