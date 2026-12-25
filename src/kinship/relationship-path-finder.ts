import type { KinshipEdge, KinshipNode, KinshipGraph } from '@/kinship/kinship.types';

/**
 * RelationshipPathFinder
 * Performs bounded BFS with cycle detection, strictly filtering edges to the
 * caller's authorized genealogy IDs BEFORE expanding any node.
 * Guarantees private intermediate genealogies are never traversed or leaked.
 *
 * Also prioritizes consanguineous (bloodline) paths over affinal (marriage) paths
 * so marriage/in-law shortcuts never distort bloodline kinship resolution.
 */
export class RelationshipPathFinder {
  findPaths(
    graph: KinshipGraph,
    startId: string,
    targetId: string,
    options?: { maxDepth?: number; maxPaths?: number },
  ): KinshipEdge[][] {
    if (startId === targetId) return [[]];
    const maxDepth = options?.maxDepth ?? 10;
    const maxPaths = options?.maxPaths ?? 10;

    const results: KinshipEdge[][] = [];
    let shortestLength: null | number = null;

    const queue: Array<{ current: string; path: KinshipEdge[]; visited: Set<string> }> = [
      { path: [], current: startId, visited: new Set([startId]) },
    ];

    while (queue.length > 0) {
      const item = queue.shift()!;
      if (shortestLength !== null && item.path.length > shortestLength + 2) break;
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
          if (results.length >= maxPaths * 2) break;
          continue;
        }

        const nextVisited = new Set(item.visited);
        nextVisited.add(edge.toId);
        queue.push({ path: nextPath, current: edge.toId, visited: nextVisited });
      }
      if (results.length >= maxPaths * 2) break;
    }

    // A true consanguineous (bloodline) path only goes UP to a common ancestor
    // (and/or SIBLING) and then DOWN — never through MARRIAGE and never V-shaped
    // DOWN to a shared child and back UP to a co-parent!
    const isConsanguineous = (p: KinshipEdge[]) => {
      let seenDown = false;
      for (const e of p) {
        if (e.kind === 'MARRIAGE') return false;
        if (e.kind === 'PARENT_TO_CHILD') seenDown = true;
        if (e.kind === 'CHILD_TO_PARENT' && seenDown) return false;
      }
      return true;
    };

    const countMarriages = (p: KinshipEdge[]) =>
      p.reduce((acc, e) => acc + (e.kind === 'MARRIAGE' ? 1 : 0), 0);

    results.sort((p1, p2) => {
      const b1 = isConsanguineous(p1);
      const b2 = isConsanguineous(p2);
      if (b1 !== b2) return b1 ? -1 : 1;
      if (p1.length !== p2.length) return p1.length - p2.length;
      return countMarriages(p1) - countMarriages(p2);
    });

    return results.slice(0, maxPaths);
  }
}

export function addDirectedEdge(graph: KinshipGraph, edge: KinshipEdge): void {
  const list = graph.adjacency.get(edge.fromId) ?? [];
  list.push(edge);
  graph.adjacency.set(edge.fromId, list);
}

export function buildKinshipGraph(
  nodes: KinshipNode[],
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
