import { Module } from '@nestjs/common';

import { TreeService } from '@/tree/tree.service';
import { TreeController } from '@/tree/tree.controller';

@Module({
  exports: [TreeService],
  providers: [TreeService],
  controllers: [TreeController],
})
export class TreeModule {}
