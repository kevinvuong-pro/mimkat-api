import { Module } from '@nestjs/common';

import { GenealogiesService } from '@/genealogies/genealogies.service';
import { GenealogiesController } from '@/genealogies/genealogies.controller';

@Module({
  exports: [GenealogiesService],
  providers: [GenealogiesService],
  controllers: [GenealogiesController],
})
export class GenealogiesModule {}
