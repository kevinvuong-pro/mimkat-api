import { Module } from '@nestjs/common';

import { S3Service } from '@/storage/providers/s3.service';

@Module({
  exports: [S3Service],
  providers: [S3Service],
})
export class StorageModule {}
