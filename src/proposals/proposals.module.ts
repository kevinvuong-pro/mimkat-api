import { Module } from '@nestjs/common';

import { ProposalsService } from '@/proposals/proposals.service';
import { GenealogiesModule } from '@/genealogies/genealogies.module';
import { ProposalsController } from '@/proposals/proposals.controller';

@Module({
  exports: [ProposalsService],
  imports: [GenealogiesModule],
  providers: [ProposalsService],
  controllers: [ProposalsController],
})
export class ProposalsModule {}
