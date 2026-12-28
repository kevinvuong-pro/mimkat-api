import 'reflect-metadata';

import { TreeController } from '@/tree/tree.controller';
import { ContentController } from '@/content/content.controller';
import { ApprovalsController } from '@/approvals/approvals.controller';
import { LivingStatus, MediaVisibility } from '@/generated/prisma/client';
import { GenealogiesController } from '@/genealogies/genealogies.controller';
import { REQUIRED_PERMISSION_KEY } from '@/common/decorators/require-permission.decorator';
import { isVisibilityAllowed, sanitizeLivingPerson } from '@/common/utils/genealogy-privacy.util';

describe('Global RBAC Genealogy Privacy & Controller Metadata', () => {
  describe('isVisibilityAllowed', () => {
    it('allows PUBLIC and GENEALOGY for read-only users, while blocking PRIVATE and ADMIN_ONLY', () => {
      expect(isVisibilityAllowed(MediaVisibility.PUBLIC, false)).toBe(true);
      expect(isVisibilityAllowed(MediaVisibility.GENEALOGY, false)).toBe(true);
      expect(isVisibilityAllowed(MediaVisibility.PRIVATE, false)).toBe(false);
      expect(isVisibilityAllowed(MediaVisibility.ADMIN_ONLY, false)).toBe(false);
    });

    it('allows PRIVATE and ADMIN_ONLY for managers/editors or the direct owner/uploader', () => {
      expect(isVisibilityAllowed(MediaVisibility.PRIVATE, true)).toBe(true);
      expect(isVisibilityAllowed(MediaVisibility.ADMIN_ONLY, true)).toBe(true);
      expect(isVisibilityAllowed(MediaVisibility.PRIVATE, false, true)).toBe(true);
    });
  });

  describe('sanitizeLivingPerson', () => {
    const alivePerson = {
      birthDay: 12,
      birthMonth: 8,
      birthYear: 1992,
      occupation: 'Kỹ sư',
      birthPlace: 'Nam Định',
      notes: 'Ghi chú nội bộ',
      birthDateText: '12/08/1992',
      fullName: 'Nguyễn Minh Quân',
      biography: 'Tiểu sử chi tiết',
      livingStatus: LivingStatus.ALIVE,
      historicalNotes: 'Tư liệu nội bộ',
      customFields: { phone: '0901234567' },
    };

    it('masks sensitive fields of living persons for read-only users without direct link', () => {
      const sanitized = sanitizeLivingPerson(alivePerson, false, false);
      expect(sanitized.fullName).toBe('Nguyễn Minh Quân');
      expect(sanitized.birthYear).toBe(1992);
      expect(sanitized.birthDay).toBeNull();
      expect(sanitized.birthMonth).toBeNull();
      expect(sanitized.birthPlace).toBeNull();
      expect(sanitized.occupation).toBeNull();
      expect(sanitized.biography).toBeNull();
      expect(sanitized.notes).toBeNull();
      expect(sanitized.customFields).toBeNull();
    });

    it('preserves full fields for users with edit permissions or direct UserPerson link or deceased ancestors', () => {
      expect(sanitizeLivingPerson(alivePerson, true, false)).toEqual(alivePerson);
      expect(sanitizeLivingPerson(alivePerson, false, true)).toEqual(alivePerson);
      const deceased = { ...alivePerson, livingStatus: LivingStatus.DECEASED };
      expect(sanitizeLivingPerson(deceased, false, false)).toEqual(deceased);
    });
  });

  describe('Controller @RequirePermission coverage', () => {
    const cases: Array<[string, object, string, { action: string; resource: string }]> = [
      [
        'GenealogiesController.create',
        GenealogiesController.prototype,
        'create',
        { action: 'create', resource: 'genealogies' },
      ],
      [
        'GenealogiesController.findAll',
        GenealogiesController.prototype,
        'findAll',
        { action: 'read', resource: 'genealogies' },
      ],
      [
        'GenealogiesController.update',
        GenealogiesController.prototype,
        'update',
        { action: 'update', resource: 'genealogies' },
      ],
      [
        'GenealogiesController.remove',
        GenealogiesController.prototype,
        'remove',
        { action: 'delete', resource: 'genealogies' },
      ],
      [
        'GenealogiesController.createMarriage',
        GenealogiesController.prototype,
        'createMarriage',
        { action: 'create', resource: 'relationships' },
      ],
      [
        'GenealogiesController.updateMarriage',
        GenealogiesController.prototype,
        'updateMarriage',
        { action: 'update', resource: 'relationships' },
      ],
      [
        'GenealogiesController.deleteMarriage',
        GenealogiesController.prototype,
        'deleteMarriage',
        { action: 'delete', resource: 'relationships' },
      ],
      [
        'GenealogiesController.createParentChild',
        GenealogiesController.prototype,
        'createParentChild',
        { action: 'create', resource: 'relationships' },
      ],
      [
        'GenealogiesController.updateParentChild',
        GenealogiesController.prototype,
        'updateParentChild',
        { action: 'update', resource: 'relationships' },
      ],
      [
        'GenealogiesController.deleteParentChild',
        GenealogiesController.prototype,
        'deleteParentChild',
        { action: 'delete', resource: 'relationships' },
      ],
      [
        'GenealogiesController.addPerson',
        GenealogiesController.prototype,
        'addPerson',
        { action: 'update', resource: 'genealogies' },
      ],
      [
        'GenealogiesController.getPerson',
        GenealogiesController.prototype,
        'getPerson',
        { action: 'read', resource: 'genealogies' },
      ],
      [
        'GenealogiesController.updatePerson',
        GenealogiesController.prototype,
        'updatePerson',
        { action: 'update', resource: 'genealogies' },
      ],
      [
        'GenealogiesController.removePerson',
        GenealogiesController.prototype,
        'removePerson',
        { action: 'delete', resource: 'genealogies' },
      ],
      [
        'TreeController.getTraditionalTree',
        TreeController.prototype,
        'getTraditionalTree',
        { action: 'read', resource: 'genealogies' },
      ],
      [
        'ApprovalsController.create',
        ApprovalsController.prototype,
        'create',
        { action: 'create', resource: 'approvals' },
      ],
      [
        'ApprovalsController.approve',
        ApprovalsController.prototype,
        'approve',
        { action: 'review', resource: 'approvals' },
      ],
      [
        'ContentController.createAlbum',
        ContentController.prototype,
        'createAlbum',
        { action: 'manage', resource: 'content' },
      ],
      [
        'ContentController.rsvpEvent',
        ContentController.prototype,
        'rsvpEvent',
        { action: 'rsvp', resource: 'content' },
      ],
    ];

    it.each(cases)('attaches expected permission on %s', (_label, proto, methodName, expected) => {
      const handler = (proto as Record<string, unknown>)[methodName] as object;
      const meta = Reflect.getMetadata(REQUIRED_PERMISSION_KEY, handler);
      expect(meta).toEqual(expected);
    });
  });
});
