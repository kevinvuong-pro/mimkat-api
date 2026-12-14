import { Module } from '@nestjs/common';

import { UsersService } from '@/users/users.service';
import { StorageModule } from '@/storage/storage.module';
import { UsersController } from '@/users/users.controller';
import { ImageProcessingModule } from '@/image-processing/image-processing.module';

@Module({
  providers: [UsersService],
  controllers: [UsersController],
  imports: [StorageModule, ImageProcessingModule],
})
export class UsersModule {}
