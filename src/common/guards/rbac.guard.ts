import { Reflector } from '@nestjs/core';
import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import {
  RequiredPermission,
  REQUIRED_PERMISSION_KEY,
} from '@/common/decorators/require-permission.decorator';
import { UserPayload } from '@/common/decorators/current-user.decorator';

@Injectable()
export class RbacGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rbacService: RbacService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredPermission = this.reflector.getAllAndOverride<RequiredPermission>(
      REQUIRED_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredPermission) return true;

    const request = context.switchToHttp().getRequest<{ user?: UserPayload }>();
    const user = request.user;
    if (!user) throw new ForbiddenException('Authenticated user is required');

    const allowed = await this.rbacService.hasPermission(
      user.id,
      requiredPermission.resource,
      requiredPermission.action,
    );

    if (!allowed) throw new ForbiddenException('Insufficient permissions');

    return true;
  }
}
