import { Reflector } from '@nestjs/core';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { RbacGuard } from '@/common/guards/rbac.guard';

describe('RbacGuard', () => {
  const reflector = { getAllAndOverride: jest.fn() };
  const rbacService = { hasPermission: jest.fn() };
  const guard = new RbacGuard(
    reflector as unknown as Reflector,
    rbacService as unknown as RbacService,
  );

  const createContext = (user?: { id: string }): ExecutionContext =>
    ({
      getHandler: () => jest.fn(),
      getClass: () => class TestController {},
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('allows access when no permission metadata is defined', async () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);

    await expect(guard.canActivate(createContext())).resolves.toBe(true);
    expect(rbacService.hasPermission).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated requests when permission is required', async () => {
    reflector.getAllAndOverride.mockReturnValue({ resource: 'roles', action: 'read' });

    await expect(guard.canActivate(createContext(undefined))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('allows access when user has required permission and denies otherwise', async () => {
    reflector.getAllAndOverride.mockReturnValue({ resource: 'roles', action: 'read' });
    rbacService.hasPermission.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    await expect(guard.canActivate(createContext({ id: 'user-1' }))).resolves.toBe(true);
    await expect(guard.canActivate(createContext({ id: 'user-2' }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
