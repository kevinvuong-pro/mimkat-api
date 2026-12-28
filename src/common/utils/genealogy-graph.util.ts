import type { Prisma } from '@/generated/prisma/client';

interface ParentChildClient {
  parentChildRelationship: Pick<Prisma.TransactionClient['parentChildRelationship'], 'findMany'>;
}

/**
 * Checks whether adding a directed edge `parentId -> childId` within `genealogyId`
 * would introduce a cycle in the parent-child ancestry graph.
 */
export async function wouldCreateParentChildCycle(
  db: ParentChildClient,
  genealogyId: string,
  parentId: string,
  childId: string,
): Promise<boolean> {
  if (parentId === childId) return true;
  const visited = new Set<string>();
  const queue = [childId];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === parentId) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);

    const children = await db.parentChildRelationship.findMany({
      select: { childId: true },
      where: { genealogyId, parentId: curr, deletedAt: null },
    });
    for (const c of children) {
      if (!visited.has(c.childId)) queue.push(c.childId);
    }
  }

  return false;
}
