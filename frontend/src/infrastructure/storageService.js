const FALLBACK_STORAGE = new Map();

function canUseLocalStorage() {
  try {
    const probeKey = "__scp_probe__";
    window.localStorage.setItem(probeKey, "probe");
    window.localStorage.removeItem(probeKey);
    return true;
  } catch (error) {
    return false;
  }
}

export function createStorageService({ namespace = "scpDesktop" } = {}) {
  const localAvailable = canUseLocalStorage();

  function withNamespace(key) {
    return `${namespace}:${key}`;
  }

  function getStore() {
    return localAvailable ? window.localStorage : FALLBACK_STORAGE;
  }

  function getRaw(key) {
    const store = getStore();
    if (store instanceof Map) {
      return store.get(withNamespace(key)) ?? null;
    }
    return store.getItem(withNamespace(key));
  }

  function setRaw(key, value) {
    const store = getStore();
    const namespacedKey = withNamespace(key);
    if (store instanceof Map) {
      store.set(namespacedKey, value);
      return;
    }
    store.setItem(namespacedKey, value);
  }

  function remove(key) {
    const store = getStore();
    const namespacedKey = withNamespace(key);
    if (store instanceof Map) {
      store.delete(namespacedKey);
      return;
    }
    store.removeItem(namespacedKey);
  }

  function get(key, defaultValue = null) {
    const raw = getRaw(key);
    if (raw === null || typeof raw === "undefined") {
      return defaultValue;
    }
    try {
      return JSON.parse(raw);
    } catch (error) {
      console.warn(`Failed to parse stored value for ${key}`, error);
      remove(key);
      return defaultValue;
    }
  }

  function set(key, value) {
    const serialized = JSON.stringify(value);
    setRaw(key, serialized);
  }

  function setWithTTL(key, value, ttlMs) {
    const record = {
      value,
      expiresAt: Date.now() + ttlMs,
    };
    set(key, record);
  }

  function getWithTTL(key, defaultValue = null) {
    const record = get(key, null);
    if (!record) {
      return defaultValue;
    }
    if (typeof record !== "object" || typeof record.expiresAt !== "number") {
      return defaultValue;
    }
    if (Date.now() > record.expiresAt) {
      remove(key);
      return defaultValue;
    }
    return record.value;
  }

  return Object.freeze({
    get,
    set,
    remove,
    setWithTTL,
    getWithTTL,
    isPersistent: localAvailable,
  });
}
