import { Get, Body, Post, Param, Patch, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import {
  CreateBrandDto,
  CreateColorDto,
  CreateModelDto,
  UpdateBrandDto,
  UpdateModelDto,
  CreateVersionDto,
  UpdateVersionDto,
  CreateAccessoryDto,
  UpdateAccessoryDto,
  CreateGenerationDto,
} from '@/erp/catalog/dto/catalog.dto';
import { ErpCatalogService } from '@/erp/catalog/catalog.service';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';
import { type VehicleFuelType, type VehicleColorType } from '@/generated/prisma/client';

@Controller('erp/catalog')
export class ErpCatalogController {
  constructor(private readonly catalogService: ErpCatalogService) {}

  @Get('brands')
  @RequirePermission('erp_catalog', 'read')
  listBrands(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('isActive') isActive?: string,
  ) {
    const active = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    return this.catalogService.listBrands(getPaginationParams(page, limit), search, active);
  }

  @Post('brands')
  @RequirePermission('erp_catalog', 'manage')
  createBrand(@CurrentUser() user: UserPayload, @Body() dto: CreateBrandDto) {
    return this.catalogService.createBrand(user.id, dto);
  }

  @Patch('brands/:id')
  @RequirePermission('erp_catalog', 'manage')
  updateBrand(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateBrandDto,
  ) {
    return this.catalogService.updateBrand(user.id, id, dto);
  }

  @Get('models')
  @RequirePermission('erp_catalog', 'read')
  listModels(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('brandId') brandId?: string,
    @Query('segment') segment?: string,
    @Query('isActive') isActive?: string,
  ) {
    const active = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    return this.catalogService.listModels(getPaginationParams(page, limit), {
      search,
      isActive: active,
      brandId: brandId || undefined,
      segment: segment || undefined,
    });
  }

  @Post('models')
  @RequirePermission('erp_catalog', 'manage')
  createModel(@CurrentUser() user: UserPayload, @Body() dto: CreateModelDto) {
    return this.catalogService.createModel(user.id, dto);
  }

  @Patch('models/:id')
  @RequirePermission('erp_catalog', 'manage')
  updateModel(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateModelDto,
  ) {
    return this.catalogService.updateModel(user.id, id, dto);
  }

  @Post('generations')
  @RequirePermission('erp_catalog', 'manage')
  createGeneration(@Body() dto: CreateGenerationDto) {
    return this.catalogService.createGeneration(dto);
  }

  @Get('colors')
  @RequirePermission('erp_catalog', 'read')
  listColors(@Query('type') type?: VehicleColorType) {
    return this.catalogService.listColors(type);
  }

  @Post('colors')
  @RequirePermission('erp_catalog', 'manage')
  createColor(@Body() dto: CreateColorDto) {
    return this.catalogService.createColor(dto);
  }

  @Get('versions')
  @RequirePermission('erp_catalog', 'read')
  listVersions(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('brandId') brandId?: string,
    @Query('modelId') modelId?: string,
    @Query('fuelType') fuelType?: VehicleFuelType,
    @Query('isActive') isActive?: string,
  ) {
    const active = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    return this.catalogService.listVersions(getPaginationParams(page, limit), {
      search,
      fuelType,
      isActive: active,
      brandId: brandId || undefined,
      modelId: modelId || undefined,
    });
  }

  @Post('versions')
  @RequirePermission('erp_catalog', 'manage')
  createVersion(@CurrentUser() user: UserPayload, @Body() dto: CreateVersionDto) {
    return this.catalogService.createVersion(user.id, dto);
  }

  @Patch('versions/:id')
  @RequirePermission('erp_catalog', 'manage')
  updateVersion(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateVersionDto,
  ) {
    return this.catalogService.updateVersion(user.id, id, dto);
  }

  @Get('accessories')
  @RequirePermission('erp_catalog', 'read')
  listAccessories(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('category') category?: string,
    @Query('isActive') isActive?: string,
  ) {
    const active = isActive === 'true' ? true : isActive === 'false' ? false : undefined;
    return this.catalogService.listAccessories(getPaginationParams(page, limit), {
      search,
      isActive: active,
      category: category || undefined,
    });
  }

  @Post('accessories')
  @RequirePermission('erp_catalog', 'manage')
  createAccessory(@CurrentUser() user: UserPayload, @Body() dto: CreateAccessoryDto) {
    return this.catalogService.createAccessory(user.id, dto);
  }

  @Patch('accessories/:id')
  @RequirePermission('erp_catalog', 'manage')
  updateAccessory(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateAccessoryDto,
  ) {
    return this.catalogService.updateAccessory(user.id, id, dto);
  }
}
