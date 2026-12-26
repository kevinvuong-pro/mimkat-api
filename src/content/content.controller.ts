import type { Response } from 'express';
import { Get, Res, Body, Post, Param, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import {
  RsvpEventDto,
  CreateAlbumDto,
  CreateClanEventDto,
  CreateMediaItemDto,
  CreateTimelineEventDto,
} from '@/content/dto/content.dto';
import { ContentService } from '@/content/content.service';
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

  @Post('media')
  @RequirePermission('content', 'manage')
  createMediaItem(@CurrentUser() user: UserPayload, @Body() dto: CreateMediaItemDto) {
    return this.contentService.createMediaItem(user.id, dto);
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
