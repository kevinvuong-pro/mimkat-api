import { Module } from '@nestjs/common';

import { MilestonesService } from '@/milestones/milestones.service';
import { GenealogiesModule } from '@/genealogies/genealogies.module';
import { MilestonesController } from '@/milestones/milestones.controller';

@Module({
  exports: [MilestonesService],
  imports: [GenealogiesModule],
  providers: [MilestonesService],
  controllers: [MilestonesController],
})
export class MilestonesModule {}
