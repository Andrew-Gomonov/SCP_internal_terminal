import { createInitialFileSystem } from "./fileSystemData.mjs";
import {
  buildParentMap,
  hasNameConflict,
  markDeleted,
  serializeFsSnapshot,
} from "./fileSystemUtils.mjs";

export function createFileSystem({ bus, store, initialState } = {}) {
  const initial = initialState ? cloneState(initialState) : createInitialFileSystem();

  let state = cloneState(initial);
  let parentsById = buildParentMap(state.nodesById);
  const listeners = new Set();

  const initialSnapshot = serializeFsSnapshot(state);
  if (store) {
    store.setState((current) => ({
      ...current,
      filesystem: initialSnapshot,
    }));
  }

  function getSnapshot() {
    return serializeFsSnapshot(state);
  }

  function getNode(id) {
    return state.nodesById[id] || null;
  }

  function listChildren(folderId, { includeDeleted = false } = {}) {
    const node = getNode(folderId);
    if (!node || node.type !== "folder" || !Array.isArray(node.children)) {
      return [];
    }
    return node.children
      .map((childId) => getNode(childId))
      .filter((child) => child && (includeDeleted || !child.deleted));
  }

  function getParentId(id) {
    return parentsById[id] || null;
  }

  function renameNode(id, name) {
    const node = getNode(id);
    if (!node || node.deleted) {
      return { success: false, reason: "notFound" };
    }
    if (id === state.rootId) {
      return { success: false, reason: "locked" };
    }
    const trimmed = typeof name === "string" ? name.trim() : "";
    if (!trimmed) {
      return { success: false, reason: "empty" };
    }
    if (trimmed === node.name) {
      return { success: true, changed: false, name: node.name };
    }
    const parentId = getParentId(id);
    if (parentId && hasNameConflict(state.nodesById, parentsById, parentId, id, trimmed)) {
      return { success: false, reason: "conflict" };
    }

    node.name = trimmed;
    if (node.nameKey) {
      delete node.nameKey;
    }
    const nextMetadata = { ...(node.metadata || {}) };
    nextMetadata.modified = new Date().toISOString();
    node.metadata = nextMetadata;

    emitChange("rename", { id, name: trimmed });
    return { success: true, changed: true, name: trimmed };
  }

  function deleteNode(id) {
    const node = getNode(id);
    if (!node || node.deleted) {
      return { success: false, reason: "notFound" };
    }
    if (id === state.rootId) {
      return { success: false, reason: "locked" };
    }
    const removed = markDeleted(state.nodesById, parentsById, id, []);
    if (!removed.length) {
      return { success: false, reason: "noop" };
    }
    parentsById = buildParentMap(state.nodesById);
    emitChange("delete", { id, removed });
    return { success: true, removed };
  }

  function restoreNode(id) {
    const node = getNode(id);
    if (!node || !node.deleted) {
      return { success: false, reason: "notFound" };
    }
    node.deleted = false;
    const parentId = getParentId(id);
    if (parentId) {
      const parent = getNode(parentId);
      if (parent && Array.isArray(parent.children) && !parent.children.includes(id)) {
        parent.children.push(id);
      }
    }
    parentsById = buildParentMap(state.nodesById);
    emitChange("restore", { id });
    return { success: true };
  }

  function subscribe(listener) {
    if (typeof listener !== "function") {
      throw new TypeError("Filesystem listener must be a function.");
    }
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function emitChange(type, payload) {
    const snapshot = serializeFsSnapshot(state);
    if (store) {
      store.setState((current) => ({
        ...current,
        filesystem: snapshot,
      }));
    }
    if (bus) {
      bus.emit("filesystem:changed", {
        type,
        payload,
        snapshot,
      });
      if (type === "rename") {
        bus.emit("filesystem:node-renamed", payload);
      }
      if (type === "delete") {
        bus.emit("filesystem:node-deleted", payload);
      }
      if (type === "restore") {
        bus.emit("filesystem:node-restored", payload);
      }
    }
    listeners.forEach((listener) => {
      try {
        listener({ type, payload, snapshot });
      } catch (error) {
        console.error("Filesystem listener failed:", error);
      }
    });
  }

  return Object.freeze({
    getSnapshot,
    getNode,
    listChildren,
    getParentId,
    renameNode,
    deleteNode,
    restoreNode,
    subscribe,
  });
}

function cloneState(source) {
  const base = typeof structuredClone === "function" ? structuredClone(source) : jsonClone(source);
  return {
    rootId: base.rootId,
    nodesById: base.nodesById,
  };
}

function jsonClone(value) {
  return JSON.parse(JSON.stringify(value));
}
