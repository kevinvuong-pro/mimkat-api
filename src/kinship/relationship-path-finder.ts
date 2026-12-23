import type { KinshipEdge, KinshipGraph } from '@/kinship/kinship.types';

/**
 * RelationshipPathFinder
 * Performs bounded BFS with cycle detection, strictly filtering edges to the
 * caller's authorized genealogy IDs BEFORE expanding any node.
 * Guarantees private intermediate genealogies are never traversed or leaked.
 */
export class RelationshipPathFinder {
  findPaths(
    graph: KinshipGraph,
    startId: string,
    targetId: string,
    options?: { maxDepth?: number; maxPaths?: number },
  ): KinshipEdge[][] {
    if (startId === targetId) return [[]];
    const maxDepth = options?.maxDepth ?? 6;
    const maxPaths = options?.maxPaths ?? 5;

    const results: KinshipEdge[][] = [];
    let shortestLength: null | number = null;

    const queue: Array<{ current: string; path: KinshipEdge[]; visited: Set<string> }> = [
      { path: [], current: startId, visited: new Set([startId]) },
    ];

    while (queue.length > 0) {
      const item = queue.shift()!;
      if (shortestLength !== null && item.path.length > shortestLength + 1) break;
      if (item.path.length >= maxDepth) continue;

      const edges = graph.adjacency.get(item.current) ?? [];
      for (const edge of edges) {
        // Strict privacy gate: never traverse unauthorized genealogies
        if (!graph.authorizedGenealogyIds.has(edge.genealogyId)) continue;
        if (item.visited.has(edge.toId)) continue;

        const nextPath = [...item.path, edge];
        if (edge.toId === targetId) {
          if (shortestLength === null) shortestLength = nextPath.length;
          results.push(nextPath);
          if (results.length >= maxPaths) return results;
          continue;
        }

        const nextVisited = new Set(item.visited);
        nextVisited.add(edge.toId);
        queue.push({ path: nextPath, current: edge.toId, visited: nextVisited });
      }
    }

    return results;
  }
}

export function addDirectedEdge(graph: KinshipGraph, edge: KinshipEdge): void {
  const list = graph.adjacency.get(edge.fromId) ?? [];
  list.push(edge);
  graph.adjacency.set(edge.fromId, list);
}

export function buildKinshipGraph(
  nodes: Array<Parameters<Map<string, any>['set']>[1]>,
  rawEdges: Array<{
    id: string;
    aId: string;
    bId: string;
    subType?: string;
    genealogyId: string;
    birthOrder?: null | number;
    marriageId?: null | string;
    status: KinshipEdge['status'];
    kind: 'SIBLING' | 'MARRIAGE' | 'PARENT_CHILD';
  }>,
  authorizedGenealogyIds: string[],
): KinshipGraph {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const graph: KinshipGraph = {
    nodes: nodeMap,
    adjacency: new Map(),
    authorizedGenealogyIds: new Set(authorizedGenealogyIds),
  };

  for (const e of rawEdges) {
    if (!graph.authorizedGenealogyIds.has(e.genealogyId)) continue;
    if (e.kind === 'PARENT_CHILD') {
      addDirectedEdge(graph, {
        toId: e.bId,
        fromId: e.aId,
        status: e.status,
        id: `${e.id}:down`,
        subType: e.subType,
        kind: 'PARENT_TO_CHILD',
        birthOrder: e.birthOrder,
        marriageId: e.marriageId,
        genealogyId: e.genealogyId,
      });
      addDirectedEdge(graph, {
        toId: e.aId,
        fromId: e.bId,
        id: `${e.id}:up`,
        status: e.status,
        subType: e.subType,
        kind: 'CHILD_TO_PARENT',
        birthOrder: e.birthOrder,
        marriageId: e.marriageId,
        genealogyId: e.genealogyId,
      });
    } else if (e.kind === 'MARRIAGE') {
      addDirectedEdge(graph, {
        toId: e.bId,
        fromId: e.aId,
        id: `${e.id}:ab`,
        kind: 'MARRIAGE',
        status: e.status,
        subType: e.subType,
        genealogyId: e.genealogyId,
      });
      addDirectedEdge(graph, {
        toId: e.aId,
        fromId: e.bId,
        id: `${e.id}:ba`,
        kind: 'MARRIAGE',
        status: e.status,
        subType: e.subType,
        genealogyId: e.genealogyId,
      });
    } else {
      addDirectedEdge(graph, {
        toId: e.bId,
        fromId: e.aId,
        kind: 'SIBLING',
        id: `${e.id}:ab`,
        status: e.status,
        subType: e.subType,
        genealogyId: e.genealogyId,
      });
      addDirectedEdge(graph, {
        toId: e.aId,
        fromId: e.bId,
        kind: 'SIBLING',
        id: `${e.id}:ba`,
        status: e.status,
        subType: e.subType,
        genealogyId: e.genealogyId,
      });
    }
  }

  return graph;
}
