import { Module } from '@nestjs/common';

import { StorageModule } from '@/storage/storage.module';
import { PersonsService } from '@/genealogies/persons.service';
import { PersonsController } from '@/genealogies/persons.controller';
import { GenealogiesService } from '@/genealogies/genealogies.service';
import { GenealogyAuthService } from '@/genealogies/genealogy-auth.service';
import { GenealogiesController } from '@/genealogies/genealogies.controller';
import { ImageProcessingModule } from '@/image-processing/image-processing.module';

@Module({
  imports: [StorageModule, ImageProcessingModule],
  controllers: [GenealogiesController, PersonsController],
  exports: [GenealogyAuthService, GenealogiesService, PersonsService],
  providers: [GenealogyAuthService, GenealogiesService, PersonsService],
})
export class GenealogiesModule {}
