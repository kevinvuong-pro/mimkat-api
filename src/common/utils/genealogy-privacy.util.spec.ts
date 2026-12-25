import 'reflect-metadata';

import { TreeController } from '@/tree/tree.controller';
import { AuditController } from '@/audit/audit.controller';
import { ContentController } from '@/content/content.controller';
import { KinshipController } from '@/kinship/kinship.controller';
import { PersonsController } from '@/persons/persons.controller';
import { ApprovalsController } from '@/approvals/approvals.controller';
import { LivingStatus, MediaVisibility } from '@/generated/prisma/client';
import { GenealogiesController } from '@/genealogies/genealogies.controller';
import { RelationshipsController } from '@/relationships/relationships.controller';
import { REQUIRED_PERMISSION_KEY } from '@/common/decorators/require-permission.decorator';
import { isVisibilityAllowed, sanitizeLivingPerson } from '@/common/utils/genealogy-privacy.util';

describe('Global RBAC Genealogy Privacy & Controller Metadata', () => {
  describe('isVisibilityAllowed', () => {
    it('allows PUBLIC, GENEALOGY, and BRANCH for read-only users, while blocking PRIVATE and ADMIN_ONLY', () => {
      expect(isVisibilityAllowed(MediaVisibility.PUBLIC, false)).toBe(true);
      expect(isVisibilityAllowed(MediaVisibility.GENEALOGY, false)).toBe(true);
      expect(isVisibilityAllowed(MediaVisibility.BRANCH, false)).toBe(true);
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
        'GenealogiesController.deleteBranch',
        GenealogiesController.prototype,
        'deleteBranch',
        { action: 'delete', resource: 'genealogies' },
      ],
      [
        'PersonsController.create',
        PersonsController.prototype,
        'create',
        { action: 'create', resource: 'persons' },
      ],
      [
        'PersonsController.findAll',
        PersonsController.prototype,
        'findAll',
        { action: 'read', resource: 'persons' },
      ],
      [
        'PersonsController.update',
        PersonsController.prototype,
        'update',
        { action: 'update', resource: 'persons' },
      ],
      [
        'PersonsController.remove',
        PersonsController.prototype,
        'remove',
        { action: 'delete', resource: 'persons' },
      ],
      [
        'RelationshipsController.createParentChild',
        RelationshipsController.prototype,
        'createParentChild',
        { action: 'create', resource: 'relationships' },
      ],
      [
        'RelationshipsController.listByGenealogy',
        RelationshipsController.prototype,
        'listByGenealogy',
        { action: 'read', resource: 'relationships' },
      ],
      [
        'TreeController.getTraditionalTree',
        TreeController.prototype,
        'getTraditionalTree',
        { action: 'read', resource: 'genealogies' },
      ],
      [
        'KinshipController.resolve',
        KinshipController.prototype,
        'resolve',
        { action: 'read', resource: 'kinship' },
      ],
      [
        'KinshipController.upsertGenealogyRule',
        KinshipController.prototype,
        'upsertGenealogyRule',
        { resource: 'kinship', action: 'manage_rules' },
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
      [
        'AuditController.list',
        AuditController.prototype,
        'list',
        { action: 'read', resource: 'audit' },
      ],
    ];

    it.each(cases)('attaches expected permission on %s', (_label, proto, methodName, expected) => {
      const handler = (proto as Record<string, unknown>)[methodName] as object;
      const meta = Reflect.getMetadata(REQUIRED_PERMISSION_KEY, handler);
      expect(meta).toEqual(expected);
    });
  });
});
