import { validate } from 'class-validator';

import { UpdateRoleDto } from '@/rbac/dto/update-role.dto';
import { UpdatePermissionDto } from '@/rbac/dto/update-permission.dto';

describe('RBAC update DTOs', () => {
  it('rejects null values for non-nullable role fields', async () => {
    const dto = Object.assign(new UpdateRoleDto(), {
      name: null,
      permissionIds: null,
    });

    await expect(validate(dto)).resolves.toHaveLength(2);
  });

  it('rejects null values for non-nullable permission identifiers', async () => {
    const dto = Object.assign(new UpdatePermissionDto(), {
      resource: null,
      action: null,
    });

    await expect(validate(dto)).resolves.toHaveLength(2);
  });

  it('allows nullable descriptions to be cleared', async () => {
    const roleDto = Object.assign(new UpdateRoleDto(), { description: null });
    const permissionDto = Object.assign(new UpdatePermissionDto(), { description: null });

    await expect(validate(roleDto)).resolves.toHaveLength(0);
    await expect(validate(permissionDto)).resolves.toHaveLength(0);
  });
});
