import { Module } from '@nestjs/common';

import { RelationshipsService } from '@/relationships/relationships.service';
import { RelationshipsController } from '@/relationships/relationships.controller';

@Module({
  exports: [RelationshipsService],
  providers: [RelationshipsService],
  controllers: [RelationshipsController],
})
export class RelationshipsModule {}
