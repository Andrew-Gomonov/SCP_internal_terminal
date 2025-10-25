const registry = new Map();

export function registerIcons(definitions) {
  Object.entries(definitions).forEach(([id, def]) => {
    registry.set(id, { id, ...def });
  });
}

export function getIconDefinition(id) {
  return registry.get(id) || null;
}

export function listIconDefinitions() {
  return Array.from(registry.values());
}
