import { ConflictException, BadRequestException } from '@nestjs/common';

import { Prisma } from '@/generated/prisma/client';
import type { PrismaService } from '@/prisma/prisma.service';

export type ErpDbClient = PrismaService | Prisma.TransactionClient;

const MAX_SERIALIZABLE_RETRIES = 3;

export async function withSerializableTransaction<T>(
  prisma: PrismaService,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
  conflictMessage = 'Xung đột dữ liệu đồng thời, vui lòng thử lại',
): Promise<T> {
  for (let attempt = 1; attempt <= MAX_SERIALIZABLE_RETRIES; attempt += 1) {
    try {
      return await prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2034') {
          if (attempt < MAX_SERIALIZABLE_RETRIES) {
            continue;
          }
          throw new ConflictException(conflictMessage);
        }
        if (error.code === 'P2002') {
          throw new ConflictException('Dữ liệu đã tồn tại (trùng khóa duy nhất)');
        }
        if (error.code === 'P2003') {
          throw new BadRequestException('Dữ liệu liên kết không hợp lệ hoặc đang được sử dụng');
        }
      }
      throw error;
    }
  }

  throw new ConflictException(conflictMessage);
}

export function decimalToNumber(
  value: null | number | string | undefined | Prisma.Decimal,
): number {
  if (value === null || value === undefined) return 0;
  return Number(value);
}

export function optionalDecimalToNumber(
  value: null | number | string | undefined | Prisma.Decimal,
): null | number {
  if (value === null || value === undefined) return null;
  return Number(value);
}
