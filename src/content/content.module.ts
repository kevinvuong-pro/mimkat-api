import { Module } from '@nestjs/common';

import { StorageModule } from '@/storage/storage.module';
import { ContentService } from '@/content/content.service';
import { ContentController } from '@/content/content.controller';

@Module({
  imports: [StorageModule],
  exports: [ContentService],
  providers: [ContentService],
  controllers: [ContentController],
})
export class ContentModule {}
