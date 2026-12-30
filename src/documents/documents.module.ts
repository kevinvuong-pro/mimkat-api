import { Module } from '@nestjs/common';

import { StorageModule } from '@/storage/storage.module';
import { DocumentsService } from '@/documents/documents.service';
import { GenealogiesModule } from '@/genealogies/genealogies.module';
import { DocumentsController } from '@/documents/documents.controller';

@Module({
  exports: [DocumentsService],
  providers: [DocumentsService],
  controllers: [DocumentsController],
  imports: [GenealogiesModule, StorageModule],
})
export class DocumentsModule {}
