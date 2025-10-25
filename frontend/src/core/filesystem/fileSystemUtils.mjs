export function buildParentMap(nodesById) {
  const parents = {};
  Object.values(nodesById).forEach((node) => {
    if (node && Array.isArray(node.children)) {
      node.children.forEach((childId) => {
        parents[childId] = node.id;
      });
    }
  });
  return parents;
}

export function pushHistory(history, folderId, limit = 30) {
  if (!history || !Array.isArray(history.stack)) {
    return { stack: [folderId], index: 0 };
  }
  const stack = history.stack.slice(0, history.index + 1);
  if (stack[stack.length - 1] === folderId) {
    return { stack, index: stack.length - 1 };
  }
  stack.push(folderId);
  while (stack.length > limit) {
    stack.shift();
  }
  return { stack, index: stack.length - 1 };
}

export function searchNodes(nodesById, startId, query, resolveName) {
  const normalized = typeof query === "string" ? query.trim().toLowerCase() : "";
  if (!normalized) {
    return [];
  }
  const results = [];
  const stack = [startId];
  const visited = new Set();
  while (stack.length) {
    const currentId = stack.pop();
    if (!currentId || visited.has(currentId)) continue;
    visited.add(currentId);
    const node = nodesById[currentId];
    if (!node || node.deleted) continue;
    if (currentId !== startId) {
      const name = typeof resolveName === "function" ? resolveName(node) : node.name || node.id;
      if (name.toLowerCase().includes(normalized)) {
        results.push(node.id);
      }
    }
    if (node.type === "folder" && Array.isArray(node.children)) {
      node.children
        .slice()
        .reverse()
        .forEach((childId) => stack.push(childId));
    }
  }
  return results;
}

export function sortNodes(nodes, sort, resolveName) {
  if (!Array.isArray(nodes)) {
    return [];
  }
  const { key = "name", direction = "asc" } = sort || {};
  const multiplier = direction === "desc" ? -1 : 1;
  const resolver =
    typeof resolveName === "function" ? resolveName : (node) => node?.name || node?.id || "";

  const clone = [...nodes];
  clone.sort((a, b) => {
    const aFolder = a?.type === "folder";
    const bFolder = b?.type === "folder";
    if (aFolder !== bFolder) {
      return aFolder ? -1 : 1;
    }
    switch (key) {
      case "type":
        return multiplier * resolver(a).localeCompare(resolver(b), undefined, { sensitivity: "base" });
      case "modified":
        return multiplier * compareModifiedDates(a?.metadata?.modified, b?.metadata?.modified);
      case "name":
      default:
        return multiplier * resolver(a).localeCompare(resolver(b), undefined, { sensitivity: "base" });
    }
  });
  return clone;
}

export function compareModifiedDates(a, b) {
  const timeA = a ? Date.parse(a) : 0;
  const timeB = b ? Date.parse(b) : 0;
  return timeA - timeB;
}

export function hasNameConflict(nodesById, parentsById, parentId, nodeId, candidate, resolveName) {
  if (!parentId) return false;
  const parent = nodesById[parentId];
  if (!parent || !Array.isArray(parent.children)) {
    return false;
  }
  const needle = candidate.toLowerCase();
  const resolver =
    typeof resolveName === "function" ? resolveName : (node) => node?.name || node?.id || "";

  return parent.children
    .map((childId) => nodesById[childId])
    .filter((child) => child && !child.deleted && child.id !== nodeId)
    .some((child) => resolver(child).toLowerCase() === needle);
}

export function markDeleted(nodesById, parentsById, nodeId, accumulator = []) {
  const node = nodesById[nodeId];
  if (!node || node.deleted) {
    return accumulator;
  }
  node.deleted = true;
  accumulator.push(nodeId);
  const parentId = parentsById[nodeId];
  if (parentId) {
    const parent = nodesById[parentId];
    if (parent && Array.isArray(parent.children)) {
      parent.children = parent.children.filter((child) => child !== nodeId);
    }
  }
  if (Array.isArray(node.children)) {
    node.children.forEach((childId) => markDeleted(nodesById, parentsById, childId, accumulator));
  }
  return accumulator;
}

export function serializeFsSnapshot(fsState) {
  const result = {};
  Object.entries(fsState.nodesById).forEach(([id, node]) => {
    result[id] = {
      id: node.id,
      name: node.name,
      nameKey: node.nameKey || null,
      type: node.type,
      children: Array.isArray(node.children) ? [...node.children] : null,
      deleted: Boolean(node.deleted),
      metadata: node.metadata ? { ...node.metadata } : null,
    };
  });
  return {
    rootId: fsState.rootId,
    nodesById: result,
  };
}

export function serializeUiSnapshot(uiState) {
  return {
    selectedFolderId: uiState.selectedFolderId,
    expanded: Array.from(uiState.expanded),
    viewMode: uiState.viewMode,
    sort: { ...uiState.sort },
    selection: Array.from(uiState.selection),
    history: {
      stack: [...uiState.history.stack],
      index: uiState.history.index,
    },
    searchQuery: uiState.searchQuery,
  };
}
