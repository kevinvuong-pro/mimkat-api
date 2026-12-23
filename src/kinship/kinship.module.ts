import { Module } from '@nestjs/common';

import { KinshipService } from '@/kinship/kinship.service';
import { KinshipController } from '@/kinship/kinship.controller';

@Module({
  exports: [KinshipService],
  providers: [KinshipService],
  controllers: [KinshipController],
})
export class KinshipModule {}
