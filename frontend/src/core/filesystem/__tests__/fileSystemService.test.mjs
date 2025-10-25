import { test } from "node:test";
import assert from "node:assert/strict";
import { createFileSystem } from "../fileSystemService.mjs";
import { createInitialFileSystem } from "../fileSystemData.mjs";

function createMockStore() {
  return {
    state: {},
    setState(updater) {
      const next = typeof updater === "function" ? updater(this.state) : updater;
      if (!next || typeof next !== "object") {
        throw new TypeError("Store updater must return an object.");
      }
      this.state = next;
      return this.state;
    },
  };
}

function createMockBus() {
  const events = [];
  return {
    emit(type, payload) {
      events.push({ type, payload });
    },
    getEvents(type) {
      return events.filter((entry) => entry.type === type);
    },
  };
}

test("renameNode updates node name and emits change events", () => {
  const bus = createMockBus();
  const store = createMockStore();
  const fileSystem = createFileSystem({
    bus,
    store,
    initialState: createInitialFileSystem(),
  });

  const result = fileSystem.renameNode("readme", "instructions.txt");
  assert.equal(result.success, true);
  assert.equal(result.changed, true);
  assert.equal(result.name, "instructions.txt");

  const snapshot = fileSystem.getSnapshot();
  assert.equal(snapshot.nodesById.readme.name, "instructions.txt");

  const changeEvents = bus.getEvents("filesystem:changed");
  assert.ok(
    changeEvents.some(
      (event) => event.payload?.type === "rename" && event.payload?.payload?.name === "instructions.txt",
    ),
  );

  const renameEvents = bus.getEvents("filesystem:node-renamed");
  assert.ok(
    renameEvents.some(
      (event) => event.payload?.id === "readme" && event.payload?.name === "instructions.txt",
    ),
  );

  assert.equal(store.state.filesystem.nodesById.readme.name, "instructions.txt");
});

test("deleteNode marks node as deleted and updates parents", () => {
  const bus = createMockBus();
  const store = createMockStore();
  const fileSystem = createFileSystem({
    bus,
    store,
    initialState: createInitialFileSystem(),
  });

  const result = fileSystem.deleteNode("readme");
  assert.equal(result.success, true);
  assert.ok(result.removed.includes("readme"));

  const snapshot = fileSystem.getSnapshot();
  assert.equal(snapshot.nodesById.readme.deleted, true);
  const documents = snapshot.nodesById.documents;
  assert.ok(!documents.children.includes("readme"));

  const deleteEvents = bus.getEvents("filesystem:node-deleted");
  assert.ok(deleteEvents.some((event) => event.payload?.id === "readme"));
});

test("deleteNode prevents removing the root node", () => {
  const fileSystem = createFileSystem({
    bus: createMockBus(),
    store: createMockStore(),
    initialState: createInitialFileSystem(),
  });

  const result = fileSystem.deleteNode("root");
  assert.equal(result.success, false);
  assert.equal(result.reason, "locked");
});
