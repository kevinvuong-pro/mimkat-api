import {
  Get,
  Put,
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
  ParseFilePipe,
  ParseUUIDPipe,
  UseInterceptors,
  FileTypeValidator,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { FileInterceptor } from '@nestjs/platform-express';

import {
  QueryGraphDto,
  CreatePersonDto,
  QueryPersonsDto,
  UpdatePersonDto,
  CreateMarriageDto,
  UpdateMarriageDto,
  CreateParentChildDto,
  LinkPersonAccountDto,
} from '@/genealogies/dto/person.dto';
import { PersonsService } from '@/genealogies/persons.service';
import { CurrentUser, type UserPayload } from '@/common/decorators';
import { getPaginationParams } from '@/common/utils/pagination.util';
import { FileSizeByTypeValidator } from '@/common/validators/file-size-by-type.validator';

@Controller('genealogies/:genealogyId')
export class PersonsController {
  constructor(private readonly personsService: PersonsService) {}

  // ---- Graph ----

  @Get('graph')
  getGraph(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query() query: QueryGraphDto,
  ) {
    return this.personsService.getGraph(genealogyId, user.id, {
      depth: query.depth,
      limit: query.limit,
      focusPersonId: query.focusPersonId,
    });
  }

  @Get('persons/:personId/lineage')
  getLineageHighlight(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('personId', new ParseUUIDPipe({ version: '4' })) personId: string,
  ) {
    return this.personsService.getLineageHighlight(genealogyId, personId, user.id);
  }

  // ---- Persons CRUD ----

  @Get('persons')
  listPersons(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Query() query: QueryPersonsDto,
  ) {
    const deceasedFilter =
      query.isDeceased === 'true' ? true : query.isDeceased === 'false' ? false : undefined;
    return this.personsService.listPersons(
      genealogyId,
      user.id,
      getPaginationParams(query.page, query.limit),
      {
        search: query.search,
        isDeceased: deceasedFilter,
      },
    );
  }

  @Get('persons/:personId')
  getPersonDetail(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('personId', new ParseUUIDPipe({ version: '4' })) personId: string,
  ) {
    return this.personsService.getPersonDetail(genealogyId, personId, user.id);
  }

  @Post('persons')
  createPerson(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Body() dto: CreatePersonDto,
  ) {
    return this.personsService.createPerson(genealogyId, user.id, dto);
  }

  @Post('persons/avatar-upload')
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
  @Throttle({ default: { limit: 10, ttl: 3600000 } })
  uploadProposalAvatar(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new FileSizeByTypeValidator({
            defaultMaxSize: 5 * 1024 * 1024,
          }),
          new FileTypeValidator({ fileType: /^image\/(jpeg|png|webp|gif)$/ }),
        ],
      }),
    )
    file: Express.Multer.File,
  ) {
    return this.personsService.uploadProposalAvatar(genealogyId, user.id, file);
  }

  @Put('persons/:personId/avatar')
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
  @Throttle({ default: { limit: 20, ttl: 3600000 } })
  uploadPersonAvatar(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('personId', new ParseUUIDPipe({ version: '4' })) personId: string,
    @UploadedFile(
      new ParseFilePipe({
        validators: [
          new FileSizeByTypeValidator({
            defaultMaxSize: 5 * 1024 * 1024,
          }),
          new FileTypeValidator({ fileType: /^image\/(jpeg|png|webp|gif)$/ }),
        ],
      }),
    )
    file: Express.Multer.File,
  ) {
    return this.personsService.uploadPersonAvatar(genealogyId, personId, user.id, file);
  }

  @Patch('persons/:personId')
  updatePerson(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('personId', new ParseUUIDPipe({ version: '4' })) personId: string,
    @Body() dto: UpdatePersonDto,
  ) {
    return this.personsService.updatePerson(genealogyId, personId, user.id, dto);
  }

  @Delete('persons/:personId')
  @HttpCode(HttpStatus.OK)
  deletePerson(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('personId', new ParseUUIDPipe({ version: '4' })) personId: string,
  ) {
    return this.personsService.deletePerson(genealogyId, personId, user.id);
  }

  // ---- Person <-> Account Association ----

  @Put('persons/:personId/account-link')
  linkAccount(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('personId', new ParseUUIDPipe({ version: '4' })) personId: string,
    @Body() dto: LinkPersonAccountDto,
  ) {
    return this.personsService.linkAccount(genealogyId, personId, dto.userId, user.id);
  }

  @Delete('persons/:personId/account-link')
  @HttpCode(HttpStatus.OK)
  unlinkAccount(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('personId', new ParseUUIDPipe({ version: '4' })) personId: string,
  ) {
    return this.personsService.unlinkAccount(genealogyId, personId, user.id);
  }

  // ---- Parent-Child Relationships ----

  @Post('relationships/parent-child')
  addParentChild(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Body() dto: CreateParentChildDto,
  ) {
    return this.personsService.addParentChild(genealogyId, user.id, dto);
  }

  @Delete('relationships/parent-child/:relationshipId')
  @HttpCode(HttpStatus.OK)
  removeParentChild(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('relationshipId', new ParseUUIDPipe({ version: '4' })) relationshipId: string,
  ) {
    return this.personsService.removeParentChild(genealogyId, relationshipId, user.id);
  }

  // ---- Marriages ----

  @Post('marriages')
  addMarriage(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Body() dto: CreateMarriageDto,
  ) {
    return this.personsService.addMarriage(genealogyId, user.id, dto);
  }

  @Patch('marriages/:marriageId')
  updateMarriage(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('marriageId', new ParseUUIDPipe({ version: '4' })) marriageId: string,
    @Body() dto: UpdateMarriageDto,
  ) {
    return this.personsService.updateMarriage(genealogyId, marriageId, user.id, dto);
  }

  @Delete('marriages/:marriageId')
  @HttpCode(HttpStatus.OK)
  removeMarriage(
    @CurrentUser() user: UserPayload,
    @Param('genealogyId', new ParseUUIDPipe({ version: '4' })) genealogyId: string,
    @Param('marriageId', new ParseUUIDPipe({ version: '4' })) marriageId: string,
  ) {
    return this.personsService.removeMarriage(genealogyId, marriageId, user.id);
  }
}
