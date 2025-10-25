export function createCacheService(storage, { namespace = "cache", ttl = 5 * 60 * 1000 } = {}) {
  if (!storage) {
    throw new Error("Cache service requires storage service instance.");
  }

  function makeKey(key) {
    return `${namespace}:${key}`;
  }

  function get(key) {
    return storage.getWithTTL(makeKey(key), null);
  }

  function set(key, value, customTtl = ttl) {
    storage.setWithTTL(makeKey(key), value, customTtl);
  }

  function remove(key) {
    storage.remove(makeKey(key));
  }

  function clear() {
    // No reliable way to enumerate scoped keys without accessing raw storage.
    // Consumers can rely on unique namespaces instead.
    console.warn("CacheService.clear() is a no-op. Use unique namespaces per cache.");
  }

  return Object.freeze({
    get,
    set,
    remove,
    clear,
  });
}
