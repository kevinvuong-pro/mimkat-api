import { Get, Param, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import { TreeService } from '@/tree/tree.service';
import { CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('tree')
export class TreeController {
  constructor(private readonly treeService: TreeService) {}

  @Get('genealogy/:genealogyId/traditional')
  @RequirePermission('genealogies', 'read')
  getTraditionalTree(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query('rootPersonId') rootPersonId?: string,
    @Query('branchId') branchId?: string,
    @Query('maxDepth') maxDepth?: string,
  ) {
    const parsedMaxDepth = maxDepth !== undefined ? Number(maxDepth) : undefined;
    return this.treeService.getTraditionalTree(user.id, genealogyId, {
      branchId,
      rootPersonId,
      maxDepth:
        parsedMaxDepth !== undefined && Number.isFinite(parsedMaxDepth)
          ? parsedMaxDepth
          : undefined,
    });
  }

  @Get('genealogy/:genealogyId/maternal-navigation/:personId')
  @RequirePermission('genealogies', 'read')
  checkMaternalNavigation(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('personId', new ParseUUIDPipe({ version: '4' })) personId: string,
  ) {
    return this.treeService.checkMaternalNavigation(user.id, genealogyId, personId);
  }

  @Get('genealogy/:genealogyId/related-genealogies')
  @RequirePermission('genealogies', 'read')
  listRelatedGenealogies(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
  ) {
    return this.treeService.listRelatedGenealogies(user.id, genealogyId);
  }

  @Get('graph/:personId')
  @RequirePermission('genealogies', 'read')
  getRelationshipGraph(
    @CurrentUser() user: UserPayload,
    @Param('personId', new ParseUUIDPipe({ version: '4' })) personId: string,
    @Query('genealogyId') genealogyId?: string,
    @Query('depth') depth?: string,
    @Query('includeCrossGenealogy') includeCrossGenealogy?: string,
    @Query('relationKinds') relationKinds?: string,
  ) {
    const parsedDepth = depth !== undefined ? Number(depth) : undefined;
    return this.treeService.getRelationshipGraph(user.id, personId, {
      genealogyId,
      includeCrossGenealogy: includeCrossGenealogy === 'true',
      relationKinds: relationKinds ? relationKinds.split(',').map((s) => s.trim()) : undefined,
      depth: parsedDepth !== undefined && Number.isFinite(parsedDepth) ? parsedDepth : undefined,
    });
  }
}
