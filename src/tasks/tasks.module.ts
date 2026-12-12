import { Module } from '@nestjs/common';

import { CleanupService } from '@/tasks/cleanup.service';

@Module({
  providers: [CleanupService],
})
export class TasksModule {}
