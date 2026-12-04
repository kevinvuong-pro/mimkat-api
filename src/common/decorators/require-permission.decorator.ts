import { SetMetadata } from '@nestjs/common';

export const REQUIRED_PERMISSION_KEY = 'requiredPermission';

export interface RequiredPermission {
  action: string;
  resource: string;
}

export const RequirePermission = (resource: string, action: string) =>
  SetMetadata(REQUIRED_PERMISSION_KEY, { resource, action } satisfies RequiredPermission);
