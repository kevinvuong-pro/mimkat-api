import request from 'supertest';
import { Test } from '@nestjs/testing';
import { APP_GUARD } from '@nestjs/core';
import { ValidationPipe, type INestApplication } from '@nestjs/common';

import { RbacService } from '@/rbac/rbac.service';
import { TreeService } from '@/tree/tree.service';
import { RbacGuard } from '@/common/guards/rbac.guard';
import { PrismaService } from '@/prisma/prisma.service';
import { TreeController } from '@/tree/tree.controller';
import { MembershipsService } from '@/memberships/memberships.service';
import { Gender, MembershipRole, ParentChildType } from '@/generated/prisma/client';

/**
 * HTTP API Integration Test Suite:
 * Exercises actual NestJS HTTP routing, Global RbacGuard, ParseUUIDPipe,
 * ValidationPipe, TreeController, and TreeService via Supertest.
 */
describe('GiaPha HTTP API Integration (Global RBAC & Traditional Tree)', () => {
  let app: INestApplication;
  let currentTestUserId = 'user-y1';

  const IDS = {
    gX: '20000000-0000-4000-8000-000000000001',
    mXY: '40000000-0000-4000-8000-000000000001',
    mXZ: '40000000-0000-4000-8000-000000000002',
    wifeY: '30000000-0000-4000-8000-000000000011',
    wifeZ: '30000000-0000-4000-8000-000000000012',
    childY1: '30000000-0000-4000-8000-000000000021',
    childZ1: '30000000-0000-4000-8000-000000000022',
    fatherX: '30000000-0000-4000-8000-000000000010',
  };

  beforeAll(async () => {
    const persons: Record<string, Record<string, unknown>> = {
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
        gender: Gender.FEMALE,
        livingStatus: 'ALIVE',
        verificationStatus: 'CONFIRMED',
      },
    };

    const genealogyPersons = [
      {
        generationIndex: 1,
        genealogyId: IDS.gX,
        isPatrilineal: true,
        birthOrderInFamily: 1,
        personId: IDS.fatherX,
        isPrimaryAncestor: true,
        privacyLevel: 'GENEALOGY',
        person: persons[IDS.fatherX],
        verificationStatus: 'CONFIRMED',
      },
      {
        generationIndex: 1,
        genealogyId: IDS.gX,
        personId: IDS.wifeY,
        isPatrilineal: false,
        birthOrderInFamily: null,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        person: persons[IDS.wifeY],
        verificationStatus: 'CONFIRMED',
      },
      {
        generationIndex: 1,
        genealogyId: IDS.gX,
        personId: IDS.wifeZ,
        isPatrilineal: false,
        birthOrderInFamily: null,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        person: persons[IDS.wifeZ],
        verificationStatus: 'CONFIRMED',
      },
      {
        generationIndex: 2,
        genealogyId: IDS.gX,
        isPatrilineal: true,
        birthOrderInFamily: 1,
        personId: IDS.childY1,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        person: persons[IDS.childY1],
        verificationStatus: 'CONFIRMED',
      },
      {
        generationIndex: 2,
        genealogyId: IDS.gX,
        isPatrilineal: true,
        birthOrderInFamily: 2,
        personId: IDS.childZ1,
        isPrimaryAncestor: false,
        privacyLevel: 'GENEALOGY',
        person: persons[IDS.childZ1],
        verificationStatus: 'CONFIRMED',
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
      },
    ];

    const parentChildren = [
      {
        id: 'pc-1',
        birthOrder: 1,
        genealogyId: IDS.gX,
        marriageId: IDS.mXY,
        childId: IDS.childY1,
        parentId: IDS.fatherX,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
      {
        id: 'pc-2',
        birthOrder: 2,
        genealogyId: IDS.gX,
        marriageId: IDS.mXZ,
        childId: IDS.childZ1,
        parentId: IDS.fatherX,
        relationType: ParentChildType.BIOLOGICAL_FATHER,
      },
    ];

    const mockPrisma = {
      marriage: { findMany: jest.fn().mockResolvedValue(marriages) },
      genealogyPerson: { findMany: jest.fn().mockResolvedValue(genealogyPersons) },
      parentChildRelationship: { findMany: jest.fn().mockResolvedValue(parentChildren) },
    };

    const mockRbac = {
      isSystemAdmin: jest.fn(() => Promise.resolve(false)),
      hasPermission: jest.fn((userId: string) => Promise.resolve(userId === 'user-y1')),
    };

    const mockMemberships = {
      assertCanReadGenealogy: jest.fn().mockResolvedValue({
        id: 'm1',
        genealogyId: IDS.gX,
        role: MembershipRole.MEMBER,
      }),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [TreeController],
      providers: [
        TreeService,
        { useValue: mockPrisma, provide: PrismaService },
        { useValue: mockRbac, provide: RbacService },
        { useValue: mockMemberships, provide: MembershipsService },
        {
          provide: APP_GUARD,
          useValue: {
            canActivate: (ctx: {
              switchToHttp: () => { getRequest: () => { user?: { id: string } } };
            }) => {
              ctx.switchToHttp().getRequest().user = { id: currentTestUserId };
              return true;
            },
          },
        },
        { provide: APP_GUARD, useClass: RbacGuard },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns traditional tree grouped by marriages for an authorized member', async () => {
    currentTestUserId = 'user-y1';
    const res = await request(app.getHttpServer())
      .get(`/tree/genealogy/${IDS.gX}/traditional`)
      .expect(200);

    expect(res.body.roots).toHaveLength(1);
    expect(res.body.roots[0].spouses).toHaveLength(2);
    expect(res.body.roots[0].children).toHaveLength(2);
  });

  it('denies access when user lacks genealogies/read permission', async () => {
    currentTestUserId = 'unauthorized-user';
    await request(app.getHttpServer()).get(`/tree/genealogy/${IDS.gX}/traditional`).expect(403);
  });
});
