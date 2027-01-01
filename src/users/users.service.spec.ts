import { validate } from 'class-validator';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { Test, TestingModule } from '@nestjs/testing';

import { UsersService } from '@/users/users.service';
import { PrismaService } from '@/prisma/prisma.service';
import { StorageService } from '@/storage/storage.service';
import { UpdateProfileDto } from '@/users/dto/update-profile.dto';
import { ImageProcessingService } from '@/image-processing/image-processing.service';

describe('UsersService session location', () => {
  let usersService: UsersService;
  const prisma = {
    fcmToken: {
      updateMany: jest.fn(),
    },
    user: {
      update: jest.fn(),
      findUnique: jest.fn(),
    },
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    session: {
      count: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      deleteMany: jest.fn(),
      updateMany: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.spyOn(global, 'fetch');
    prisma.session.findFirst.mockResolvedValue({ id: 'session-id' });
    prisma.session.updateMany.mockResolvedValue({ count: 1 });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { useValue: prisma, provide: PrismaService },
        { useValue: {}, provide: StorageService },
        { provide: ConfigService, useValue: { get: jest.fn() } },
        { useValue: {}, provide: ImageProcessingService },
      ],
    }).compile();

    usersService = module.get<UsersService>(UsersService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('stores coordinates for the current session', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          address: { city: 'Da Nang', country: 'Vietnam' },
        }),
        { status: 200 },
      ),
    );

    await usersService.updateCurrentSessionLocation('user-id', 'session-id', 16.0544, 108.2022);

    expect(prisma.session.updateMany).toHaveBeenCalledWith({
      where: { id: 'session-id', userId: 'user-id' },
      data: {
        latitude: 16.0544,
        longitude: 108.2022,
        location: 'Da Nang, Vietnam',
      },
    });
  });

  it('rejects when the current session does not belong to the user', async () => {
    prisma.session.findFirst.mockResolvedValue(null);

    await expect(
      usersService.updateCurrentSessionLocation('user-id', 'other-session-id', 16.0544, 108.2022),
    ).rejects.toThrow('Session not found');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('stores the coordinates when reverse geocoding is unavailable', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue(new Response(null, { status: 503 }));

    await usersService.updateCurrentSessionLocation('user-id', 'session-id', 16.0544, 108.2022);

    expect(prisma.session.updateMany).toHaveBeenCalledWith({
      where: { id: 'session-id', userId: 'user-id' },
      data: {
        latitude: 16.0544,
        longitude: 108.2022,
        location: '16.0544, 108.2022',
      },
    });
  });

  it('includes saved coordinates in the active sessions response', async () => {
    prisma.session.findMany.mockResolvedValue([
      {
        id: 'session-id',
        latitude: 16.0544,
        longitude: 108.2022,
        deviceType: 'desktop',
        ipAddress: '203.0.113.1',
        deviceName: 'Test device',
        location: 'Da Nang, Vietnam',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        expiresAt: new Date('2026-01-08T00:00:00.000Z'),
        lastUsedAt: new Date('2026-01-01T00:00:00.000Z'),
        absoluteExpiresAt: new Date('2026-02-01T00:00:00.000Z'),
      },
    ]);
    prisma.session.count.mockResolvedValue(1);

    await expect(usersService.getActiveSessions('user-id', 'session-id')).resolves.toMatchObject({
      meta: { total: 1 },
      items: [
        {
          isCurrent: true,
          latitude: 16.0544,
          longitude: 108.2022,
          location: 'Da Nang, Vietnam',
        },
      ],
    });
  });

  describe('updateProfile', () => {
    it('allows clearing fullName, username, and phoneNumber via empty strings in DTO', async () => {
      const dto = plainToInstance(UpdateProfileDto, {
        fullName: '',
        username: '',
        phoneNumber: '',
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto).toEqual({
        fullName: null,
        username: null,
        phoneNumber: null,
      });
    });

    it('still rejects invalid non-empty username and phoneNumber in DTO', async () => {
      const dto = plainToInstance(UpdateProfileDto, {
        username: 'ab',
        phoneNumber: '123',
      });

      const errors = await validate(dto);
      expect(errors.map((e) => e.property).sort()).toEqual(['phoneNumber', 'username']);
    });

    it('normalizes empty profile fields to null when updating user', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user-id', username: 'old_name' });
      prisma.user.update.mockResolvedValue({});

      await usersService.updateProfile('user-id', {
        fullName: '',
        username: '',
        phoneNumber: '',
      });

      expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-id' },
        data: {
          fullName: null,
          username: null,
          phoneNumber: null,
        },
      });
    });

    it('revokes all active sessions and FCM tokens on logoutAllDevices', async () => {
      prisma.session.deleteMany.mockResolvedValue({ count: 3 });
      prisma.fcmToken.updateMany.mockResolvedValue({ count: 2 });

      const result = await usersService.logoutAllDevices('user-id');

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-id' } });
      expect(prisma.fcmToken.updateMany).toHaveBeenCalledWith({
        data: { revokedAt: expect.any(Date) },
        where: { revokedAt: null, userId: 'user-id' },
      });
      expect(result).toEqual({ revokedCount: 3 });
    });
  });
});
