import {
  Get,
  Res,
  Body,
  Post,
  Param,
  Patch,
  Query,
  Delete,
  Controller,
  UploadedFile,
  ParseFilePipe,
  ParseUUIDPipe,
  UseInterceptors,
  FileTypeValidator,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';

import {
  RsvpEventDto,
  CreateAlbumDto,
  UpdateAlbumDto,
  CreateClanEventDto,
  CreateMediaItemDto,
  UpdateClanEventDto,
  UpdateMediaItemDto,
  UploadMediaItemDto,
  CreateTimelineEventDto,
  UpdateTimelineEventDto,
} from '@/content/dto/content.dto';
import { ContentService } from '@/content/content.service';
import { FileSizeByTypeValidator } from '@/common/validators';
import { Public, CurrentUser, type UserPayload, RequirePermission } from '@/common/decorators';

@Controller('content')
export class ContentController {
  constructor(private readonly contentService: ContentService) {}

  @Post('timeline')
  @RequirePermission('content', 'manage')
  createTimeline(@CurrentUser() user: UserPayload, @Body() dto: CreateTimelineEventDto) {
    return this.contentService.createTimelineEvent(user.id, dto);
  }

  @Get('timeline/:genealogyId')
  @RequirePermission('content', 'read')
  listTimeline(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query('personId') personId?: string,
  ) {
    return this.contentService.listTimeline(user.id, genealogyId, personId);
  }

  @Patch('timeline/:id')
  @RequirePermission('content', 'manage')
  updateTimeline(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateTimelineEventDto,
  ) {
    return this.contentService.updateTimelineEvent(user.id, id, dto);
  }

  @Delete('timeline/:id')
  @RequirePermission('content', 'manage')
  deleteTimeline(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.contentService.deleteTimelineEvent(user.id, id);
  }

  @Post('events')
  @RequirePermission('content', 'manage')
  createEvent(@CurrentUser() user: UserPayload, @Body() dto: CreateClanEventDto) {
    return this.contentService.createEvent(user.id, dto);
  }

  @Get('events/:genealogyId')
  @RequirePermission('content', 'read')
  listEvents(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
  ) {
    return this.contentService.listEvents(user.id, genealogyId);
  }

  @Patch('events/:id')
  @RequirePermission('content', 'manage')
  updateEvent(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateClanEventDto,
  ) {
    return this.contentService.updateEvent(user.id, id, dto);
  }

  @Delete('events/:id')
  @RequirePermission('content', 'manage')
  deleteEvent(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.contentService.deleteEvent(user.id, id);
  }

  @Post('events/:eventId/rsvp')
  @RequirePermission('content', 'rsvp')
  rsvpEvent(
    @CurrentUser() user: UserPayload,
    @Param('eventId', new ParseUUIDPipe({ version: '4' })) eventId: string,
    @Body() dto: RsvpEventDto,
  ) {
    return this.contentService.rsvpEvent(user.id, eventId, dto);
  }

  @Post('albums')
  @RequirePermission('content', 'manage')
  createAlbum(@CurrentUser() user: UserPayload, @Body() dto: CreateAlbumDto) {
    return this.contentService.createAlbum(user.id, dto);
  }

  @Get('albums/:genealogyId')
  @RequirePermission('content', 'read')
  listAlbums(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
  ) {
    return this.contentService.listAlbums(user.id, genealogyId);
  }

  @Patch('albums/:id')
  @RequirePermission('content', 'manage')
  updateAlbum(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateAlbumDto,
  ) {
    return this.contentService.updateAlbum(user.id, id, dto);
  }

  @Delete('albums/:id')
  @RequirePermission('content', 'manage')
  deleteAlbum(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.contentService.deleteAlbum(user.id, id);
  }

  @Post('media')
  @RequirePermission('content', 'manage')
  createMediaItem(@CurrentUser() user: UserPayload, @Body() dto: CreateMediaItemDto) {
    return this.contentService.createMediaItem(user.id, dto);
  }

  @Post('media/upload')
  @RequirePermission('content', 'manage')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        files: 1,
        parts: 15,
        fields: 10,
        fileSize: 20 * 1024 * 1024,
      },
    }),
  )
  uploadMediaItem(
    @CurrentUser() user: UserPayload,
    @Body() dto: UploadMediaItemDto,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new FileSizeByTypeValidator({
            defaultMaxSize: 20 * 1024 * 1024, // 20MB
          }),
          new FileTypeValidator({
            fileType:
              /^(image\/(jpeg|png|webp|gif)|application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document)$/,
          }),
        ],
      }),
    )
    file: Express.Multer.File,
  ) {
    return this.contentService.uploadMediaItem(user.id, dto, file);
  }

  @Get('media/genealogy/:genealogyId')
  @RequirePermission('content', 'read')
  listMedia(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query('personId') personId?: string,
  ) {
    return this.contentService.listMedia(user.id, genealogyId, personId);
  }

  @Patch('media/:id')
  @RequirePermission('content', 'manage')
  updateMediaItem(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateMediaItemDto,
  ) {
    return this.contentService.updateMediaItem(user.id, id, dto);
  }

  @Delete('media/:id')
  @RequirePermission('content', 'manage')
  deleteMediaItem(
    @CurrentUser() user: UserPayload,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.contentService.deleteMediaItem(user.id, id);
  }

  @Post('media/:mediaId/signed-url')
  @RequirePermission('content', 'read')
  createMediaSignedUrl(
    @CurrentUser() user: UserPayload,
    @Param('mediaId', new ParseUUIDPipe({ version: '4' })) mediaId: string,
  ) {
    return this.contentService.createMediaSignedUrl(user.id, mediaId);
  }

  @Public()
  @Get('media/access/:token')
  async accessSignedMedia(@Param('token') token: string, @Res() res: Response) {
    const object = await this.contentService.streamSignedMedia(token);
    res.setHeader('Content-Type', object.contentType);
    if (object.contentLength !== undefined) {
      res.setHeader('Content-Length', String(object.contentLength));
    }
    res.setHeader('Cache-Control', 'private, max-age=60');
    object.stream.pipe(res);
  }
}
