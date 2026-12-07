import { PaginatedData, PaginationMeta } from '@/common/interfaces';

export interface PaginationParams {
  page: number;
  skip: number;
  limit: number;
}

export function createPaginatedData<T>(
  items: T[],
  total: number,
  page: number,
  perPage: number,
): PaginatedData<T> {
  const totalPages = Math.ceil(total / perPage);

  const meta: PaginationMeta = {
    page,
    total,
    perPage,
    totalPages,
    hasPreviousPage: page > 1,
    hasNextPage: page < totalPages,
  };

  return {
    meta,
    items,
  };
}

export function getPaginationParams(
  page?: number | string,
  limit?: number | string,
): PaginationParams {
  const parsedPage = Number(page);
  const parsedLimit = Number(limit);
  const safePage = Number.isFinite(parsedPage) ? Math.trunc(parsedPage) : 1;
  const safeLimit = Number.isFinite(parsedLimit) ? Math.trunc(parsedLimit) : 10;
  const normalizedPage = Math.max(1, safePage || 1);
  const normalizedLimit = Math.min(100, Math.max(1, safeLimit || 10));

  return {
    page: normalizedPage,
    limit: normalizedLimit,
    skip: (normalizedPage - 1) * normalizedLimit,
  };
}
