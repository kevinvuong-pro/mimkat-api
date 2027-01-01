import { Injectable } from '@nestjs/common';

import { PrismaService } from '@/prisma/prisma.service';
import type { ErpDbClient } from '@/erp/common/erp-transaction.util';

@Injectable()
export class DocumentSequenceService {
  constructor(private readonly prisma: PrismaService) {}

  async nextCode(
    prefix: string,
    db: ErpDbClient = this.prisma,
    year = new Date().getFullYear(),
    padLength = 4,
  ): Promise<string> {
    const normalizedPrefix = prefix.trim().toUpperCase();
    const sequence = await db.documentSequence.upsert({
      update: {
        currentValue: {
          increment: 1,
        },
      },
      create: {
        year,
        currentValue: 1,
        prefix: normalizedPrefix,
      },
      where: {
        prefix_year: {
          year,
          prefix: normalizedPrefix,
        },
      },
    });

    return `${normalizedPrefix}-${year}-${String(sequence.currentValue).padStart(padLength, '0')}`;
  }
}
