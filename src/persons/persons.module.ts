import { Module } from '@nestjs/common';

import { PersonsService } from '@/persons/persons.service';
import { PersonsController } from '@/persons/persons.controller';

@Module({
  exports: [PersonsService],
  providers: [PersonsService],
  controllers: [PersonsController],
})
export class PersonsModule {}
