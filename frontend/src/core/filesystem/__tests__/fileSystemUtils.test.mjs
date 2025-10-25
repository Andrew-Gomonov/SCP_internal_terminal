import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildParentMap,
  pushHistory,
  searchNodes,
  sortNodes,
  hasNameConflict,
  markDeleted,
  serializeFsSnapshot,
} from "../fileSystemUtils.mjs";

const resolveName = (node) => node?.name || node?.id || "";

test("buildParentMap builds reverse lookup for folders", () => {
  const nodes = {
    root: { id: "root", type: "folder", children: ["a", "b"] },
    a: { id: "a", type: "folder", children: ["c"] },
    b: { id: "b", type: "folder", children: [] },
    c: { id: "c", type: "text" },
  };
  const parents = buildParentMap(nodes);
  assert.deepEqual(parents, { a: "root", b: "root", c: "a" });
});

test("pushHistory truncates and advances index", () => {
  const history = { stack: ["root", "a"], index: 1 };
  const updated = pushHistory(history, "b", 3);
  assert.deepEqual(updated, { stack: ["root", "a", "b"], index: 2 });

  const trimmed = pushHistory({ stack: ["1", "2", "3"], index: 2 }, "4", 3);
  assert.deepEqual(trimmed, { stack: ["2", "3", "4"], index: 2 });
});

test("searchNodes traverses folders depth-first", () => {
  const nodes = {
    root: { id: "root", type: "folder", children: ["docs", "pics"] },
    docs: { id: "docs", type: "folder", children: ["readme", "report"] },
    pics: { id: "pics", type: "folder", children: [] },
    readme: { id: "readme", type: "text", name: "Readme.txt" },
    report: { id: "report", type: "pdf", name: "Quarterly Report.pdf" },
  };
  const matches = searchNodes(nodes, "root", "report", resolveName);
  assert.deepEqual(matches, ["report"]);
});

test("sortNodes respects folders priority and modifiers", () => {
  const nodes = [
    { id: "docs", type: "folder", name: "Documents" },
    { id: "img", type: "image", name: "Image.png", metadata: { modified: "2024-01-01T10:00:00.000Z" } },
    { id: "txt", type: "text", name: "Notes.txt", metadata: { modified: "2024-02-01T10:00:00.000Z" } },
  ];
  const byNameAsc = sortNodes(nodes, { key: "name", direction: "asc" }, resolveName);
  assert.deepEqual(byNameAsc.map((n) => n.id), ["docs", "img", "txt"]);

  const byModifiedDesc = sortNodes(nodes, { key: "modified", direction: "desc" }, resolveName);
  assert.deepEqual(byModifiedDesc.map((n) => n.id), ["docs", "txt", "img"]);
});

test("hasNameConflict detects duplicates within parent scope", () => {
  const nodes = {
    root: { id: "root", type: "folder", children: ["a", "b"] },
    a: { id: "a", type: "folder", name: "Alpha" },
    b: { id: "b", type: "folder", name: "Beta" },
  };
  const parents = buildParentMap(nodes);
  assert.equal(hasNameConflict(nodes, parents, "root", "a", "Beta", resolveName), true);
  assert.equal(hasNameConflict(nodes, parents, "root", "a", "Gamma", resolveName), false);
});

test("markDeleted performs recursive soft delete and trims parent children", () => {
  const nodes = {
    root: { id: "root", type: "folder", children: ["a"] },
    a: { id: "a", type: "folder", children: ["file"] },
    file: { id: "file", type: "text" },
  };
  const parents = buildParentMap(nodes);
  const removed = markDeleted(nodes, parents, "a");
  assert.equal(nodes.a.deleted, true);
  assert.equal(nodes.file.deleted, true);
  assert.deepEqual(nodes.root.children, []);
  assert.deepEqual(new Set(removed), new Set(["a", "file"]));
});

test("serializeFsSnapshot produces detached plain objects", () => {
  const fsState = {
    rootId: "root",
    nodesById: {
      root: { id: "root", type: "folder", children: ["a"], metadata: { modified: "2024-01-01T00:00:00.000Z" } },
      a: { id: "a", type: "text", name: "file.txt" },
    },
  };
  const snapshot = serializeFsSnapshot(fsState);
  assert.deepEqual(snapshot.rootId, "root");
  assert.deepEqual(Object.keys(snapshot.nodesById), ["root", "a"]);
  snapshot.nodesById.root.metadata.modified = "changed";
  assert.notEqual(fsState.nodesById.root.metadata.modified, "changed");
});
