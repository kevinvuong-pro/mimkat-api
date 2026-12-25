import { Module } from '@nestjs/common';

import { TreeModule } from '@/tree/tree.module';
import { PersonsService } from '@/persons/persons.service';
import { PersonsController } from '@/persons/persons.controller';

@Module({
  imports: [TreeModule],
  exports: [PersonsService],
  providers: [PersonsService],
  controllers: [PersonsController],
})
export class PersonsModule {}
