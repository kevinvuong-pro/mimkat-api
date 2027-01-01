import { Global, Module } from '@nestjs/common';

import { DocumentSequenceService } from '@/erp/common/document-sequence.service';

@Global()
@Module({
  exports: [DocumentSequenceService],
  providers: [DocumentSequenceService],
})
export class ErpCommonModule {}
