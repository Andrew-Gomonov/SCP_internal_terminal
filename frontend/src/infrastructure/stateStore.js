/**
 * Lightweight immutable state container with subscription support.
 * Consumers update state through setState to keep notifications consistent.
 */
export function createStateStore(initialState = {}) {
  let state = Object.freeze({ ...initialState });
  const subscribers = new Set();

  function getState() {
    return state;
  }

  function setState(updater) {
    const nextState = typeof updater === "function" ? updater(state) : updater;
    if (!nextState || typeof nextState !== "object") {
      throw new TypeError("State must be updated with a plain object.");
    }
    const merged = { ...state, ...nextState };
    if (merged === state) {
      return state;
    }
    state = Object.freeze(merged);
    subscribers.forEach((listener) => {
      try {
        listener(state);
      } catch (error) {
        console.error("State subscriber failed:", error);
      }
    });
    return state;
  }

  function update(path, value) {
    if (!Array.isArray(path) || path.length === 0) {
      throw new TypeError("Path must be a non-empty array.");
    }
    setState((current) => {
      const cloneFn = typeof structuredClone === "function" ? structuredClone : jsonClone;
      const clone = cloneFn(current);
      let target = clone;
      for (let index = 0; index < path.length - 1; index += 1) {
        const key = path[index];
        if (!Object.prototype.hasOwnProperty.call(target, key) || typeof target[key] !== "object") {
          target[key] = {};
        }
        target = target[key];
      }
      target[path[path.length - 1]] = value;
      return clone;
    });
  }

  function subscribe(listener) {
    if (typeof listener !== "function") {
      throw new TypeError("Subscriber must be a function.");
    }
    subscribers.add(listener);
    return () => {
      subscribers.delete(listener);
    };
  }

  return Object.freeze({
    getState,
    setState,
    update,
    subscribe,
  });
}

function jsonClone(value) {
  return JSON.parse(JSON.stringify(value));
}
