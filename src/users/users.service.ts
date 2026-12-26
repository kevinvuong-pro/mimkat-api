import {
  Logger,
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { ConfigService } from '@nestjs/config';

import { PrismaService } from '@/prisma/prisma.service';
import { StorageService } from '@/storage/storage.service';
import { UpdateProfileDto } from '@/users/dto/update-profile.dto';
import { SessionEvents, SessionRevokedEvent } from '@/common/events/session-events';
import { ImageProcessingService } from '@/image-processing/image-processing.service';
import { buildAvatarUrl, createPaginatedData, type PaginationParams } from '@/common/utils';

@Injectable()
export class UsersService {
  private readonly s3Endpoint: string;
  private readonly s3BucketName: string;
  private readonly storageProvider: string;
  private readonly cloudinaryCloudName: string;
  private readonly logger = new Logger(UsersService.name);

  constructor(
    private prisma: PrismaService,
    private storage: StorageService,
    private configService: ConfigService,
    private imageProcessing: ImageProcessingService,
  ) {
    this.s3Endpoint = this.configService.get<string>('S3_ENDPOINT') || '';
    this.s3BucketName = this.configService.get<string>('S3_BUCKET_NAME') || '';
    this.storageProvider = this.configService.get<string>('STORAGE_PROVIDER') || 's3';
    this.cloudinaryCloudName = this.configService.get<string>('CLOUDINARY_CLOUD_NAME') || '';
  }

  private resolveAvatarUrl(avatarKey: null | string): null | string {
    return buildAvatarUrl(avatarKey, this.s3Endpoint, this.s3BucketName, {
      storageProvider: this.storageProvider,
      cloudinaryCloudName: this.cloudinaryCloudName,
    });
  }

  async getCurrentUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        avatar: true,
        fullName: true,
        googleId: true,
        isActive: true,
        password: true,
        username: true,
        createdAt: true,
        updatedAt: true,
        phoneNumber: true,
        isEmailVerified: true,
        memberships: {
          select: { role: true },
          where: { status: 'APPROVED' },
        },
        roles: {
          select: {
            role: {
              select: {
                name: true,
                description: true,
                permissions: {
                  select: { permission: { select: { action: true, resource: true } } },
                },
              },
            },
          },
        },
      },
    });

    if (!user) throw new NotFoundException('User not found');

    const effectiveRolesMap = new Map(
      user.roles.map(({ role }) => [role.name, { name: role.name, description: role.description }]),
    );
    const effectivePermissions = new Set(
      user.roles.flatMap(({ role }) =>
        role.permissions.map(({ permission }) => `${permission.resource}/${permission.action}`),
      ),
    );

    const activeMemberships = (user as { memberships?: Array<{ role: string }> }).memberships ?? [];
    const missingDerivedRoleNames: string[] = [];
    for (const m of activeMemberships) {
      if (m.role === 'GENEALOGY_ADMIN' && !effectiveRolesMap.has('genealogy-admin')) {
        missingDerivedRoleNames.push('genealogy-admin');
      } else if (m.role === 'BRANCH_ADMIN' && !effectiveRolesMap.has('branch-admin')) {
        missingDerivedRoleNames.push('branch-admin');
      }
    }
    if (
      missingDerivedRoleNames.length > 0 &&
      typeof (this.prisma as { role?: { findMany?: unknown } }).role?.findMany === 'function'
    ) {
      const derivedRoles = await this.prisma.role.findMany({
        where: { name: { in: [...new Set(missingDerivedRoleNames)] } },
        select: {
          name: true,
          description: true,
          permissions: {
            select: { permission: { select: { action: true, resource: true } } },
          },
        },
      });
      for (const r of derivedRoles ?? []) {
        effectiveRolesMap.set(r.name, { name: r.name, description: r.description });
        for (const { permission } of r.permissions ?? []) {
          effectivePermissions.add(`${permission.resource}/${permission.action}`);
        }
      }
    }

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      isActive: user.isActive,
      username: user.username,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      hasPassword: !!user.password,
      phoneNumber: user.phoneNumber,
      hasGoogleAuth: !!user.googleId,
      isEmailVerified: user.isEmailVerified,
      permissions: [...effectivePermissions],
      roles: [...effectiveRolesMap.values()],
      avatar: this.resolveAvatarUrl(user.avatar),
    };
  }

  async updateAvatar(userId: string, file: Express.Multer.File) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, avatar: true },
    });

    if (!user) throw new NotFoundException('User not found');

    const processedImage = await this.imageProcessing.processImage(file);

    // Generate storage key with correct extension based on mimetype
    const storageKey = `avatars/${userId}-${randomUUID()}.webp`;

    // Upload to storage and return encoded key
    const avatarKey = await this.storage
      .upload(processedImage.buffer, storageKey, processedImage.mimetype)
      .catch((error: unknown) => {
        this.logger.error(
          'Failed to upload avatar to storage',
          error instanceof Error ? error.stack : String(error),
        );
        throw new InternalServerErrorException('Failed to upload avatar');
      });

    // Update database with new avatar key (clean up uploaded object on DB error)
    let updatedUser: { count: number };
    try {
      updatedUser = await this.prisma.user.updateMany({
        data: { avatar: avatarKey },
        where: { id: userId, avatar: user.avatar },
      });
    } catch (error) {
      await this.storage.delete(avatarKey);
      throw error;
    }

    // Check for race condition: each upload has its own key, so a failed update
    // can safely remove only the file created by that request.
    if (updatedUser.count === 0) {
      await this.storage.delete(avatarKey);
      throw new ConflictException('Failed to update avatar. Please try again');
    }

    // Delete old avatar from storage if it's not a full URL (legacy data from Google OAuth)
    if (user.avatar && !/^https?:\/\//.test(user.avatar) && user.avatar !== avatarKey) {
      await this.storage.delete(user.avatar);
    }
  }

  async updateProfile(userId: string, updateProfileDto: UpdateProfileDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true },
    });

    if (!user) throw new NotFoundException('User not found');

    const normalizedPhoneNumber =
      updateProfileDto.phoneNumber === '' ? null : updateProfileDto.phoneNumber;
    const normalizedUsername = updateProfileDto.username === '' ? null : updateProfileDto.username;
    const normalizedFullName = updateProfileDto.fullName === '' ? null : updateProfileDto.fullName;

    // Check if username is being updated and if it's already taken (case-insensitive to prevent lookalike impersonation)
    if (
      normalizedUsername &&
      normalizedUsername.toLowerCase() !== (user.username ?? '').toLowerCase()
    ) {
      const existingUser = await this.prisma.user.findFirst({
        select: { id: true },
        where: {
          id: { not: userId },
          username: { mode: 'insensitive', equals: normalizedUsername },
        },
      });

      if (existingUser) throw new ConflictException('Username is already taken');
    }

    // Update user profile
    try {
      await this.prisma.user.update({
        where: { id: userId },
        data: {
          ...(normalizedUsername !== undefined && {
            username: normalizedUsername,
          }),
          ...(normalizedFullName !== undefined && {
            fullName: normalizedFullName,
          }),
          ...(normalizedPhoneNumber !== undefined && {
            phoneNumber: normalizedPhoneNumber,
          }),
        },
      });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') {
        throw new ConflictException('Username is already taken');
      }
      throw error;
    }
  }

  async changePassword(userId: string, currentPassword: string | undefined, newPassword: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, password: true },
    });

    if (!user) throw new NotFoundException('User not found');

    // If user has a password (traditional account or Google account with password set)
    if (user.password) {
      // Current password is required when user already has a password
      if (!currentPassword) {
        throw new BadRequestException('Current password is required to change password');
      }

      // Verify current password
      const isPasswordValid = await bcrypt.compare(currentPassword, user.password);

      if (!isPasswordValid) throw new BadRequestException('Current password is incorrect');
    }
    // If user doesn't have a password (Google-only account), allow setting password without current password

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 12);

    // Atomically update password, invalidate all existing sessions, and revoke active push tokens
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { password: hashedPassword },
      }),
      this.prisma.session.deleteMany({ where: { userId } }),
      this.prisma.fcmToken.updateMany({
        data: { revokedAt: new Date() },
        where: { userId, revokedAt: null },
      }),
    ]);
    SessionEvents.emit(SessionRevokedEvent, { userId });
  }

  async getActiveSessions(
    userId: string,
    currentSessionId?: string,
    { page, skip, limit }: PaginationParams = { page: 1, skip: 0, limit: 10 },
  ) {
    const now = new Date();

    const where = {
      userId,
      expiresAt: { gte: now },
      absoluteExpiresAt: { gte: now },
    };

    const [sessions, total] = await Promise.all([
      this.prisma.session.findMany({
        skip,
        where,
        take: limit,
        orderBy: { lastUsedAt: 'desc' },
        select: {
          id: true,
          latitude: true,
          location: true,
          createdAt: true,
          expiresAt: true,
          ipAddress: true,
          longitude: true,
          deviceName: true,
          deviceType: true,
          lastUsedAt: true,
          absoluteExpiresAt: true,
        },
      }),
      this.prisma.session.count({ where }),
    ]);

    const sessionDtos = sessions.map((session) => ({
      id: session.id,
      latitude: session.latitude,
      location: session.location,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      longitude: session.longitude,
      lastUsedAt: session.lastUsedAt,
      ipAddress: session.ipAddress || 'Unknown',
      deviceName: session.deviceName || 'Unknown',
      deviceType: session.deviceType || 'Unknown',
      absoluteExpiresAt: session.absoluteExpiresAt,
      isCurrent: currentSessionId ? session.id === currentSessionId : false,
    }));

    return createPaginatedData(sessionDtos, total, page, limit);
  }

  private readonly geocodeCache = new Map<string, { value: string; expiresAt: number }>();

  async updateCurrentSessionLocation(
    userId: string,
    sessionId: string,
    latitude: number,
    longitude: number,
  ) {
    const session = await this.prisma.session.findFirst({
      where: { userId, id: sessionId },
      select: { id: true, latitude: true, location: true, longitude: true },
    });

    if (!session) throw new NotFoundException('Session not found');

    const isUnchanged =
      session.latitude !== null &&
      session.longitude !== null &&
      Math.abs(session.latitude - latitude) < 0.001 &&
      Math.abs(session.longitude - longitude) < 0.001;
    if (isUnchanged && session.location) return;

    const location =
      (await this.reverseGeocode(latitude, longitude)) ?? `${latitude}, ${longitude}`;
    const result = await this.prisma.session.updateMany({
      where: { userId, id: sessionId },
      data: {
        latitude,
        location,
        longitude,
      },
    });
    if (result.count === 0) throw new NotFoundException('Session not found');
  }

  private async reverseGeocode(latitude: number, longitude: number): Promise<null | string> {
    const cacheKey = `${latitude.toFixed(3)},${longitude.toFixed(3)}`;
    const now = Date.now();
    const cached = this.geocodeCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      this.geocodeCache.delete(cacheKey);
      this.geocodeCache.set(cacheKey, cached);
      return cached.value;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5_000);
    const params = new URLSearchParams({
      zoom: '10',
      format: 'jsonv2',
      addressdetails: '1',
      lat: String(latitude),
      lon: String(longitude),
    });

    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/reverse?${params.toString()}`,
        {
          signal: controller.signal,
          headers: {
            Accept: 'application/json',
            'User-Agent': 'Gia Pha/0.0.1',
          },
        },
      );

      if (!response.ok) {
        throw new Error(`Reverse geocoding failed with status ${response.status}`);
      }

      const data: unknown = await response.json();
      if (!data || typeof data !== 'object') {
        throw new Error('Reverse geocoding returned an invalid response');
      }

      const address =
        'address' in data && data.address && typeof data.address === 'object'
          ? (data.address as Record<string, unknown>)
          : undefined;
      const locality = [
        address?.city,
        address?.town,
        address?.village,
        address?.municipality,
        address?.county,
        address?.state,
      ].find((value): value is string => typeof value === 'string' && value.length > 0);
      const country = typeof address?.country === 'string' ? address.country : undefined;
      const location = [locality, country].filter(Boolean).join(', ');

      const displayName = 'display_name' in data ? data.display_name : undefined;
      const resolved =
        location ||
        (typeof displayName === 'string' && displayName.length > 0 ? displayName : null);

      if (resolved) {
        const currentNow = Date.now();
        if (this.geocodeCache.size >= 500) {
          for (const [key, entry] of this.geocodeCache.entries()) {
            if (entry.expiresAt <= currentNow) {
              this.geocodeCache.delete(key);
            }
          }
          if (this.geocodeCache.size >= 500) {
            const oldestKey = this.geocodeCache.keys().next().value;
            if (oldestKey) this.geocodeCache.delete(oldestKey);
          }
        }
        this.geocodeCache.delete(cacheKey);
        this.geocodeCache.set(cacheKey, {
          value: resolved,
          expiresAt: currentNow + 24 * 60 * 60 * 1000,
        });
      }
      return resolved;
    } catch (error) {
      this.logger.warn(
        `Unable to reverse-geocode session coordinates: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  async logoutAllDevices(userId: string) {
    const result = await this.prisma.session.deleteMany({
      where: { userId },
    });
    await this.prisma.fcmToken.updateMany({
      data: { revokedAt: new Date() },
      where: { userId, revokedAt: null },
    });

    SessionEvents.emit(SessionRevokedEvent, { userId });

    return { revokedCount: result.count };
  }

  async logoutDevice(userId: string, sessionId: string) {
    const result = await this.prisma.session.deleteMany({
      where: {
        userId,
        id: sessionId,
      },
    });

    if (result.count === 0) throw new NotFoundException('Session not found');

    SessionEvents.emit(SessionRevokedEvent, { sessionIds: [sessionId] });
  }

  async getUserByIdOrUsername(identifier: string) {
    const normalized = identifier.trim();
    if (!normalized) throw new NotFoundException('User not found');

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      normalized,
    );

    // Find user by ID or case-insensitive username (flexible identifier)
    // Only return active users for security
    const user = await this.prisma.user.findFirst({
      select: {
        id: true,
        avatar: true,
        fullName: true,
        username: true,
        createdAt: true,
      },
      where: {
        isActive: true,
        ...(isUuid
          ? { OR: [{ id: normalized }, { username: { equals: normalized, mode: 'insensitive' } }] }
          : { username: { equals: normalized, mode: 'insensitive' } }),
      },
    });

    if (!user) throw new NotFoundException('User not found');

    return {
      id: user.id,
      fullName: user.fullName,
      username: user.username,
      createdAt: user.createdAt,
      avatar: this.resolveAvatarUrl(user.avatar),
    };
  }
}
