import {
  Get,
  Res,
  Body,
  Post,
  Param,
  Patch,
  Query,
  Delete,
  HttpCode,
  Controller,
  HttpStatus,
  UploadedFile,
  ParseUUIDPipe,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { FileInterceptor } from '@nestjs/platform-express';

import {
  CreateDocumentDto,
  QueryDocumentsDto,
  UpdateDocumentDto,
  CreateDocumentCategoryDto,
  UpdateDocumentCategoryDto,
} from '@/documents/dto/document.dto';
import { DocumentsService } from '@/documents/documents.service';
import { CurrentUser, type UserPayload } from '@/common/decorators';
import { getPaginationParams } from '@/common/utils/pagination.util';

@Controller('genealogies/:genealogyId')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  // ---- Categories ----

  @Get('document-categories')
  listCategories(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query('includeArchived') includeArchived?: string,
  ) {
    return this.documentsService.listCategories(genealogyId, user.id, includeArchived === 'true');
  }

  @Post('document-categories')
  createCategory(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Body() dto: CreateDocumentCategoryDto,
  ) {
    return this.documentsService.createCategory(genealogyId, user.id, dto);
  }

  @Patch('document-categories/:categoryId')
  updateCategory(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('categoryId', new ParseUUIDPipe({ version: '4' })) categoryId: string,
    @Body() dto: UpdateDocumentCategoryDto,
  ) {
    return this.documentsService.updateCategory(genealogyId, categoryId, user.id, dto);
  }

  @Delete('document-categories/:categoryId')
  @HttpCode(HttpStatus.OK)
  deleteCategory(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('categoryId', new ParseUUIDPipe({ version: '4' })) categoryId: string,
  ) {
    return this.documentsService.deleteCategory(genealogyId, categoryId, user.id);
  }

  // ---- Documents ----

  @Get('documents')
  listDocuments(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query() query: QueryDocumentsDto,
  ) {
    return this.documentsService.listDocuments(
      genealogyId,
      user.id,
      getPaginationParams(query.page, query.limit),
      {
        search: query.search,
        personId: query.personId,
        categoryId: query.categoryId,
        milestoneId: query.milestoneId,
      },
    );
  }

  @Post('documents')
  @Throttle({ default: { limit: 20, ttl: 3600000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        files: 1,
        fileSize: 20 * 1024 * 1024, // 20MB max
      },
    }),
  )
  uploadDocument(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: CreateDocumentDto,
  ) {
    return this.documentsService.uploadDocument(genealogyId, user.id, file, dto);
  }

  @Patch('documents/:documentId')
  updateDocument(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('documentId', new ParseUUIDPipe({ version: '4' })) documentId: string,
    @Body() dto: UpdateDocumentDto,
  ) {
    return this.documentsService.updateDocument(genealogyId, documentId, user.id, dto);
  }

  @Delete('documents/:documentId')
  @HttpCode(HttpStatus.OK)
  deleteDocument(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('documentId', new ParseUUIDPipe({ version: '4' })) documentId: string,
  ) {
    return this.documentsService.deleteDocument(genealogyId, documentId, user.id);
  }

  @Get('documents/:documentId/download')
  @Throttle({ default: { limit: 40, ttl: 60000 } })
  async downloadDocument(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('documentId', new ParseUUIDPipe({ version: '4' })) documentId: string,
    @Query('inline') inline: string | undefined,
    @Res() res: Response,
  ) {
    const file = await this.documentsService.downloadDocument(genealogyId, documentId, user.id);
    const disposition = inline === 'true' ? 'inline' : 'attachment';
    const safeName = encodeURIComponent(file.fileName);

    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${safeName}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; sandbox",
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(file.buffer);
  }
}
