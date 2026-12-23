import type { Response } from 'express';
import { Get, Res, Body, Post, Param, Query, Controller, ParseUUIDPipe } from '@nestjs/common';

import {
  RsvpEventDto,
  CreateAlbumDto,
  CreateCommentDto,
  CreateNewsPostDto,
  CreateClanEventDto,
  CreateTimelineEventDto,
} from '@/content/dto/content.dto';
import { ContentService } from '@/content/content.service';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { Public, CurrentUser, type UserPayload } from '@/common/decorators';

@Controller('content')
export class ContentController {
  constructor(private readonly contentService: ContentService) {}

  @Post('timeline')
  createTimeline(@CurrentUser() user: UserPayload, @Body() dto: CreateTimelineEventDto) {
    return this.contentService.createTimelineEvent(user.id, dto);
  }

  @Get('timeline/:genealogyId')
  listTimeline(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query('personId') personId?: string,
  ) {
    return this.contentService.listTimeline(user.id, genealogyId, personId);
  }

  @Post('events')
  createEvent(@CurrentUser() user: UserPayload, @Body() dto: CreateClanEventDto) {
    return this.contentService.createEvent(user.id, dto);
  }

  @Get('events/:genealogyId')
  listEvents(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
  ) {
    return this.contentService.listEvents(user.id, genealogyId);
  }

  @Post('events/:eventId/rsvp')
  rsvpEvent(
    @CurrentUser() user: UserPayload,
    @Param('eventId', new ParseUUIDPipe({ version: '4' })) eventId: string,
    @Body() dto: RsvpEventDto,
  ) {
    return this.contentService.rsvpEvent(user.id, eventId, dto);
  }

  @Post('news')
  createNews(@CurrentUser() user: UserPayload, @Body() dto: CreateNewsPostDto) {
    return this.contentService.createNewsPost(user.id, dto);
  }

  @Get('news/:genealogyId')
  listNews(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.contentService.listNewsPosts(
      user.id,
      genealogyId,
      getPaginationParams(page, limit),
    );
  }

  @Post('news/:postId/comments')
  addComment(
    @CurrentUser() user: UserPayload,
    @Param('postId', new ParseUUIDPipe({ version: '4' })) postId: string,
    @Body() dto: CreateCommentDto,
  ) {
    return this.contentService.addComment(user.id, postId, dto);
  }

  @Post('albums')
  createAlbum(@CurrentUser() user: UserPayload, @Body() dto: CreateAlbumDto) {
    return this.contentService.createAlbum(user.id, dto);
  }

  @Get('albums/:genealogyId')
  listAlbums(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
  ) {
    return this.contentService.listAlbums(user.id, genealogyId);
  }

  @Post('media/:mediaId/signed-url')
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
