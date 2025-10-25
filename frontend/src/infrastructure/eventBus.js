/**
 * Event bus with simple publish/subscribe semantics.
 * Keeps listeners per event name and provides scoped unsubscribe.
 */
export function createEventBus() {
  const listeners = new Map();

  function on(eventName, handler) {
    if (typeof handler !== "function") {
      throw new TypeError(`Event handler for "${eventName}" must be a function.`);
    }
    const eventListeners = listeners.get(eventName) || new Set();
    eventListeners.add(handler);
    listeners.set(eventName, eventListeners);
    return () => off(eventName, handler);
  }

  function once(eventName, handler) {
    const offListener = on(eventName, (payload) => {
      offListener();
      handler(payload);
    });
    return offListener;
  }

  function off(eventName, handler) {
    const eventListeners = listeners.get(eventName);
    if (!eventListeners) {
      return;
    }
    if (handler) {
      eventListeners.delete(handler);
    }
    if (!handler || eventListeners.size === 0) {
      listeners.delete(eventName);
    }
  }

  function emit(eventName, payload) {
    const eventListeners = listeners.get(eventName);
    if (!eventListeners || eventListeners.size === 0) {
      return;
    }
    [...eventListeners].forEach((listener) => {
      try {
        listener(payload);
      } catch (error) {
        console.error(`Error in event listener for "${eventName}":`, error);
      }
    });
  }

  return Object.freeze({
    on,
    once,
    off,
    emit,
  });
}
