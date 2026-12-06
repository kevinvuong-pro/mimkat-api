import {
  Get,
  Put,
  Body,
  Param,
  Query,
  Delete,
  HttpCode,
  UseGuards,
  Controller,
  HttpStatus,
  UploadedFile,
  ParseFilePipe,
  UseInterceptors,
  FileTypeValidator,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { FileInterceptor } from '@nestjs/platform-express';

import { UsersService } from '@/users/users.service';
import { JwtAuthGuard } from '@/auth/guards/jwt-auth.guard';
import { FileSizeByTypeValidator } from '@/common/validators';
import { UpdateProfileDto } from '@/users/dto/update-profile.dto';
import { ChangePasswordDto } from '@/users/dto/change-password.dto';
import { CurrentUser, type UserPayload } from '@/common/decorators';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { UpdateSessionLocationDto } from '@/users/dto/update-session-location.dto';

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @HttpCode(HttpStatus.OK)
  getCurrentUser(@CurrentUser() user: UserPayload) {
    // Return full profile with hasPassword and hasGoogleAuth flags
    return this.usersService.getCurrentUser(user.id);
  }

  @Put('me')
  @HttpCode(HttpStatus.OK)
  updateProfile(@CurrentUser() user: UserPayload, @Body() updateProfileDto: UpdateProfileDto) {
    return this.usersService.updateProfile(user.id, updateProfileDto);
  }

  @Put('me/avatar')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        files: 1,
        parts: 12,
        fields: 10,
        fileSize: 5 * 1024 * 1024,
      },
    }),
  )
  @Throttle({ default: { limit: 5, ttl: 3600000 } }) // 5 uploads per hour
  updateAvatar(
    @CurrentUser() user: UserPayload,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new FileSizeByTypeValidator({
            maxSizeByType: {
              'image/gif': 5 * 1024 * 1024, // 5MB for GIF
            },
            defaultMaxSize: 5 * 1024 * 1024, // 5MB for other image types
          }),
          new FileTypeValidator({ fileType: /(jpg|jpeg|png|webp|gif)$/ }),
        ],
      }),
    )
    file: Express.Multer.File,
  ) {
    return this.usersService.updateAvatar(user.id, file);
  }

  @Put('password')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 3600000 } }) // 10 requests per 1 hour
  async changePassword(
    @CurrentUser() user: UserPayload,
    @Body() changePasswordDto: ChangePasswordDto,
  ) {
    await this.usersService.changePassword(
      user.id,
      changePasswordDto.currentPassword,
      changePasswordDto.newPassword,
    );
  }

  @Get('sessions')
  @HttpCode(HttpStatus.OK)
  getActiveSessions(
    @CurrentUser() user: UserPayload,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const {
      skip,
      page: normalizedPage,
      limit: normalizedLimit,
    } = getPaginationParams(Number(page), Number(limit));

    return this.usersService.getActiveSessions(
      user.id,
      user.sessionId,
      normalizedPage,
      normalizedLimit,
      skip,
    );
  }

  @Put('sessions/current/location')
  @Throttle({ default: { limit: 2, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  updateCurrentSessionLocation(
    @CurrentUser() user: UserPayload,
    @Body() updateSessionLocationDto: UpdateSessionLocationDto,
  ) {
    return this.usersService.updateCurrentSessionLocation(
      user.id,
      user.sessionId,
      updateSessionLocationDto.latitude,
      updateSessionLocationDto.longitude,
    );
  }

  @Delete('sessions')
  @HttpCode(HttpStatus.OK)
  async logoutAllDevices(@CurrentUser() user: UserPayload) {
    await this.usersService.logoutAllDevices(user.id);
  }

  @HttpCode(HttpStatus.OK)
  @Delete('sessions/:sessionId')
  logoutDevice(@CurrentUser() user: UserPayload, @Param('sessionId') sessionId: string) {
    return this.usersService.logoutDevice(user.id, sessionId);
  }

  @Get(':identifier')
  @HttpCode(HttpStatus.OK)
  getUserByIdOrUsername(@Param('identifier') identifier: string) {
    return this.usersService.getUserByIdOrUsername(identifier);
  }
}
