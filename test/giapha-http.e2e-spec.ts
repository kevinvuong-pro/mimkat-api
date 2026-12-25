import request from 'supertest';
import { Test } from '@nestjs/testing';
import { ValidationPipe, type INestApplication } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { TreeService } from '@/tree/tree.service';
import { AuditService } from '@/audit/audit.service';
import { PrismaService } from '@/prisma/prisma.service';
import { TreeController } from '@/tree/tree.controller';
import { AuditController } from '@/audit/audit.controller';
import { KinshipService } from '@/kinship/kinship.service';
import { KinshipController } from '@/kinship/kinship.controller';
import { Gender, ParentChildType, GenealogyVisibility } from '@/generated/prisma/client';
import { ScopedAuthorizationService } from '@/scoped-authz/scoped-authorization.service';

/**
 * HTTP API Integration Test Suite:
 * Exercises actual NestJS HTTP routing, ParseUUIDPipe, ValidationPipe,
 * Controllers, and Domain Services via Supertest.
 */
describe('GiaPha HTTP API Integration (Tree, Per-Mother Maternal Navigation, Kinship & Audit)', () => {
  let app: INestApplication;
  let currentTestUserId = 'user-y1';

  const IDS = {
    gX: '20000000-0000-4000-8000-000000000001',
    gY: '20000000-0000-4000-8000-000000000002',
    gZ: '20000000-0000-4000-8000-000000000003',
    mXY: '40000000-0000-4000-8000-000000000001',
    mXZ: '40000000-0000-4000-8000-000000000002',
    wifeY: '30000000-0000-4000-8000-000000000011',
    wifeZ: '30000000-0000-4000-8000-000000000012',
    childY1: '30000000-0000-4000-8000-000000000021',
    childZ1: '30000000-0000-4000-8000-000000000022',
    fatherX: '30000000-0000-4000-8000-000000000010',
  };

  beforeAll(async () => {
    const genealogies = [
      {
        id: IDS.gX,
        slug: 'ho-x',
        name: 'Họ Ông X',
        surname: 'Nguyễn',
        createdById: 'admin',
        visibility: GenealogyVisibility.PRIVATE,
      },
      {
        id: IDS.gY,
        slug: 'ho-y',
        name: 'Họ Bà Y',
        surname: 'Trần',
        createdById: 'admin',
        visibility: GenealogyVisibility.PUBLIC,
      },
      {
        id: IDS.gZ,
        slug: 'ho-z',
        surname: 'Lê',
        name: 'Họ Bà Z',
        createdById: 'admin',
        visibility: GenealogyVisibility.PUBLIC,
      },
    ];
    const persons: Record<string, any> = {
      [IDS.wifeY]: {
        id: IDS.wifeY,
        birthDay: null,
        avatarUrl: null,
        birthYear: 1962,
        deathYear: null,
        birthMonth: null,
        commonName: null,
        fullName: 'Bà Y',
        gender: Gender.FEMALE,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
      [IDS.wifeZ]: {
        id: IDS.wifeZ,
        birthDay: null,
        avatarUrl: null,
        birthYear: 1965,
        deathYear: null,
        birthMonth: null,
        commonName: null,
        fullName: 'Bà Z',
        gender: Gender.FEMALE,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
      [IDS.fatherX]: {
        birthDay: null,
        avatarUrl: null,
        birthYear: 1960,
        deathYear: null,
        id: IDS.fatherX,
        birthMonth: null,
        commonName: null,
        fullName: 'Ông X',
        gender: Gender.MALE,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
      [IDS.childY1]: {
        birthDay: null,
        avatarUrl: null,
        birthYear: 1990,
        deathYear: null,
        id: IDS.childY1,
        birthMonth: null,
        commonName: null,
        fullName: 'Con Y1',
        gender: Gender.MALE,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
      [IDS.childZ1]: {
        birthDay: null,
        avatarUrl: null,
        birthYear: 1993,
        deathYear: null,
        id: IDS.childZ1,
        birthMonth: null,
        commonName: null,
        fullName: 'Con Z1',
        gender: Gender.MALE,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
    };
    const gpRows = [
      ...Object.values(persons).map((p) => ({
        person: p,
        branch: null,
        branchId: null,
        personId: p.id,
        localName: null,
        branchRole: null,
        genealogyId: IDS.gX,
        genealogy: genealogies[0],
        privacyLevel: 'GENEALOGY',
        verificationStatus: 'CONFIRMED',
        isPrimaryAncestor: p.id === IDS.fatherX,
        generationIndex: p.id === IDS.fatherX ? 1 : 2,
        isPatrilineal: [IDS.fatherX, IDS.childY1, IDS.childZ1].includes(p.id),
        birthOrderInFamily: p.id === IDS.childY1 ? 1 : p.id === IDS.childZ1 ? 2 : 1,
      })),
      {
        localName: null,
        generationIndex: 1,
        genealogyId: IDS.gY,
        isPatrilineal: true,
        personId: IDS.wifeY,
        birthOrderInFamily: 1,
        genealogy: genealogies[1],
        privacyLevel: 'GENEALOGY',
        person: persons[IDS.wifeY],
      },
      {
        localName: null,
        generationIndex: 1,
        genealogyId: IDS.gZ,
        isPatrilineal: true,
        personId: IDS.wifeZ,
        birthOrderInFamily: 1,
        genealogy: genealogies[2],
        privacyLevel: 'GENEALOGY',
        person: persons[IDS.wifeZ],
      },
    ];
    const marriages = [
      {
        id: IDS.mXY,
        marriageOrderA: 1,
        marriageOrderB: 1,
        status: 'CURRENT',
        genealogyId: IDS.gX,
        personBId: IDS.wifeY,
        personAId: IDS.fatherX,
        personB: persons[IDS.wifeY],
        personA: persons[IDS.fatherX],
        verificationStatus: 'CONFIRMED',
      },
      {
        id: IDS.mXZ,
        marriageOrderA: 2,
        marriageOrderB: 1,
        status: 'CURRENT',
        genealogyId: IDS.gX,
        personBId: IDS.wifeZ,
        personAId: IDS.fatherX,
        personB: persons[IDS.wifeZ],
        personA: persons[IDS.fatherX],
        verificationStatus: 'CONFIRMED',
      },
    ];
    const pcEdges = [
      {
        id: 'pc1',
        birthOrder: 1,
        genealogyId: IDS.gX,
        marriageId: IDS.mXY,
        status: 'CONFIRMED',
        childId: IDS.childY1,
        parentId: IDS.fatherX,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        id: 'pc2',
        birthOrder: 2,
        genealogyId: IDS.gX,
        marriageId: IDS.mXZ,
        status: 'CONFIRMED',
        childId: IDS.childZ1,
        parentId: IDS.fatherX,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
    ];

    const mockPrisma = {
      kinshipRule: { findMany: jest.fn(() => Promise.resolve([])) },
      kinshipQueryHistory: { create: jest.fn(() => Promise.resolve({})) },
      siblingRelationship: { findMany: jest.fn(() => Promise.resolve([])) },
      auditLog: {
        count: jest.fn(() => Promise.resolve(0)),
        findMany: jest.fn(() => Promise.resolve([])),
      },
      genealogyAccess: {
        findMany: jest.fn(() => Promise.resolve([])),
        findUnique: jest.fn(() => Promise.resolve(null)),
      },
      userPerson: {
        findMany: jest.fn(({ where }: any) => {
          if (where.userId === 'user-y1') return Promise.resolve([{ personId: IDS.childY1 }]);
          if (where.userId === 'user-z1') return Promise.resolve([{ personId: IDS.childZ1 }]);
          return Promise.resolve([]);
        }),
      },
      marriage: {
        findMany: jest.fn(({ where }: any) =>
          Promise.resolve(
            marriages.filter((m) =>
              typeof where?.genealogyId === 'string'
                ? m.genealogyId === where.genealogyId
                : where?.genealogyId?.in?.includes(m.genealogyId),
            ),
          ),
        ),
      },
      parentChildRelationship: {
        findMany: jest.fn(({ where }: any) =>
          Promise.resolve(
            pcEdges.filter((e) =>
              typeof where?.genealogyId === 'string'
                ? e.genealogyId === where.genealogyId
                : where?.genealogyId?.in?.includes(e.genealogyId),
            ),
          ),
        ),
      },
      genealogy: {
        findUnique: jest.fn(() => Promise.resolve(null)),
        findFirst: jest.fn(({ where }: any) =>
          Promise.resolve(genealogies.find((g) => g.id === where.id) ?? null),
        ),
        findMany: jest.fn(({ where }: any) =>
          Promise.resolve(
            genealogies.filter((g) => {
              if (where?.createdById && g.createdById !== where.createdById) return false;
              if (where?.visibility && g.visibility !== where.visibility) return false;
              return true;
            }),
          ),
        ),
      },
      genealogyMember: {
        findMany: jest.fn(({ where }: any) => {
          if (where?.role) return Promise.resolve([]);
          if (['user-y1', 'user-z1'].includes(where?.userId))
            return Promise.resolve([{ genealogyId: IDS.gX }]);
          return Promise.resolve([]);
        }),
        findUnique: jest.fn(({ where }: any) => {
          if (
            where.genealogyId_userId.genealogyId === IDS.gX &&
            ['user-y1', 'user-z1'].includes(where.genealogyId_userId.userId)
          ) {
            return Promise.resolve({ role: 'MEMBER' });
          }
          return Promise.resolve(null);
        }),
      },
      genealogyPerson: {
        findMany: jest.fn(({ where }: any) =>
          Promise.resolve(
            gpRows.filter((r) => {
              if (typeof where?.genealogyId === 'string' && r.genealogyId !== where.genealogyId)
                return false;
              if (where?.genealogyId?.in && !where.genealogyId.in.includes(r.genealogyId))
                return false;
              if (where?.isPatrilineal !== undefined && r.isPatrilineal !== where.isPatrilineal)
                return false;
              if (where?.personId?.in && !where.personId.in.includes(r.personId)) return false;
              return true;
            }),
          ),
        ),
      },
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [TreeController, KinshipController, AuditController],
      providers: [
        TreeService,
        AuditService,
        KinshipService,
        ScopedAuthorizationService,
        { useValue: mockPrisma, provide: PrismaService },
        {
          provide: RbacService,
          useValue: {
            hasPermission: jest.fn((uid: string) => Promise.resolve(uid === 'sys-admin')),
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use((req: any, _res: any, next: () => void) => {
      req.user = { sessionId: 'sess-1', id: currentTestUserId };
      next();
    });
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /tree/genealogy/:id/maternal-navigation/:personId returns 200 for Y1 -> Mother Y and 403 for Y1 -> Co-wife Z', async () => {
    currentTestUserId = 'user-y1';

    const okRes = await request(app.getHttpServer())
      .get(`/tree/genealogy/${IDS.gX}/maternal-navigation/${IDS.wifeY}`)
      .expect(200);
    expect(okRes.body.genealogyId).toBe(IDS.gY);

    await request(app.getHttpServer())
      .get(`/tree/genealogy/${IDS.gX}/maternal-navigation/${IDS.wifeZ}`)
      .expect(403);
  });

  it('POST /kinship/resolve returns paternal half-brother ("anh cùng cha khác mẹ") between Y1 and Z1 over HTTP', async () => {
    currentTestUserId = 'user-z1';

    const res = await request(app.getHttpServer())
      .post('/kinship/resolve')
      .send({
        genealogyId: IDS.gX,
        personAId: IDS.childY1,
        personBId: IDS.childZ1,
      })
      .expect(201);

    expect(res.body.bCallsA).toBe('anh');
    expect(res.body.aCallsB).toBe('em');
    expect(res.body.relationAOfB).toContain('cùng cha khác mẹ');
  });

  it('POST /kinship/resolve validates UUID DTO inputs with 400 Bad Request', async () => {
    await request(app.getHttpServer())
      .post('/kinship/resolve')
      .send({ personBId: 'also-bad', personAId: 'not-a-uuid' })
      .expect(400);
  });
});
