import { clamp, px } from "../../utils/dom.js";

const DEFAULT_MIN_WIDTH = 360;
const DEFAULT_MIN_HEIGHT = 300;

export function createWindowManager({ bus, store }) {
  if (!bus) {
    throw new Error("WindowManager requires an event bus instance.");
  }
  if (!store) {
    throw new Error("WindowManager requires a state store.");
  }

  const windows = new Map();
  let zIndexCounter = 10;
  let dragSession = null;
  let resizeSession = null;

  function registerWindow(id, config) {
    if (!id) {
      throw new Error("Window id is required.");
    }
    if (windows.has(id)) {
      throw new Error(`Window "${id}" already registered.`);
    }
    const {
      element,
      header,
      resizer,
      defaultBounds,
      minWidth = DEFAULT_MIN_WIDTH,
      minHeight = DEFAULT_MIN_HEIGHT,
      taskbar = null,
    } = config;

    if (!element) {
      throw new Error(`Window "${id}" requires a DOM element.`);
    }

    const entry = {
      id,
      element,
      header,
      resizer,
      minWidth,
      minHeight,
      defaultBounds,
      taskbar,
      state: {
        id,
        isOpen: false,
        isMinimized: false,
        isMaximized: false,
        lastBounds: null,
      },
    };

    windows.set(id, entry);
    syncState(entry);

    attachWindowEventHandlers(entry);
    bus.emit("window:registered", {
      id,
      element,
      state: { ...entry.state },
      taskbar,
    });
    return entry;
  }

  function attachWindowEventHandlers(entry) {
    const { element, header, resizer, id } = entry;
    element.addEventListener("mousedown", () => focus(id));

    const controls = element.querySelectorAll(".window-controls button[data-action]");
    controls.forEach((control) => {
      control.addEventListener("click", (event) => {
        event.stopPropagation();
        const action = control.dataset.action;
        if (action) {
          handleControl(id, action);
        }
      });
    });

    if (header) {
      header.addEventListener("mousedown", (event) => {
        if (event.target.closest(".window-controls")) {
          return;
        }
        focus(id);
        startDrag(entry, event);
      });
      header.addEventListener("dblclick", (event) => {
        if (event.target.closest(".window-controls")) {
          return;
        }
        toggleMaximize(id);
      });
    }

    if (resizer) {
      resizer.addEventListener("mousedown", (event) => {
        event.preventDefault();
        focus(id);
        startResize(entry, event);
      });
    }
  }

  function handleControl(id, action) {
    switch (action) {
      case "minimize":
        minimize(id);
        break;
      case "maximize":
        toggleMaximize(id);
        break;
      case "close":
        close(id);
        break;
      default:
        break;
    }
  }

  function getEntry(id) {
    const entry = windows.get(id);
    if (!entry) {
      throw new Error(`Window "${id}" is not registered.`);
    }
    return entry;
  }

  function syncState(entry) {
    store.setState((current) => {
      const nextWindows = { ...(current.windows || {}) };
      nextWindows[entry.id] = { ...entry.state };
      return { ...current, windows: nextWindows };
    });
  }

  function setState(entry, patch, emitEvent = true) {
    entry.state = { ...entry.state, ...patch };
    syncState(entry);
    if (emitEvent) {
      bus.emit("window:state-changed", {
        id: entry.id,
        state: { ...entry.state },
      });
    }
  }

  function focus(id) {
    const entry = getEntry(id);
    zIndexCounter += 1;
    entry.element.style.zIndex = String(zIndexCounter);
    bus.emit("window:focused", { id });
    setState(entry, { isMinimized: false }, false);
  }

  function ensureDefaultBounds(entry) {
    if (entry.state.isOpen || entry.element.style.width) {
      return;
    }
    const { defaultBounds } = entry;
    if (defaultBounds) {
      const { width, height, top, left } = defaultBounds;
      if (width) entry.element.style.width = px(width);
      if (height) entry.element.style.height = px(height);
      if (typeof left === "number") entry.element.style.left = px(left);
      if (typeof top === "number") entry.element.style.top = px(top);
    }
  }

  function open(id) {
    const entry = getEntry(id);
    ensureDefaultBounds(entry);
    entry.element.classList.remove("hidden", "minimized");
    setState(entry, { isOpen: true, isMinimized: false });
    focus(id);
    bus.emit("window:opened", { id });
  }

  function minimize(id) {
    const entry = getEntry(id);
    entry.element.classList.add("minimized");
    setState(entry, { isMinimized: true });
    bus.emit("window:minimized", { id });
  }

  function restore(id) {
    const entry = getEntry(id);
    entry.element.classList.remove("hidden", "minimized");
    setState(entry, { isMinimized: false, isOpen: true });
    focus(id);
    bus.emit("window:restored", { id });
  }

  function toggle(id) {
    const entry = getEntry(id);
    if (!entry.state.isOpen) {
      open(id);
      return;
    }
    if (entry.state.isMinimized) {
      restore(id);
    } else {
      minimize(id);
    }
  }

  function toggleMaximize(id) {
    const entry = getEntry(id);
    if (!entry.state.isMaximized) {
      const rect = entry.element.getBoundingClientRect();
      const lastBounds = {
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      };
      entry.element.style.top = px(0);
      entry.element.style.left = px(0);
      entry.element.style.width = px(window.innerWidth);
      entry.element.style.height = px(Math.max(200, window.innerHeight - 40));
      setState(entry, { isMaximized: true, lastBounds });
      bus.emit("window:maximized", { id });
    } else if (entry.state.lastBounds) {
      const { top, left, width, height } = entry.state.lastBounds;
      entry.element.style.top = px(top);
      entry.element.style.left = px(left);
      entry.element.style.width = px(width);
      entry.element.style.height = px(height);
      setState(entry, { isMaximized: false });
      bus.emit("window:restored", { id });
    }
  }

  function close(id) {
    const entry = getEntry(id);
    entry.element.classList.add("hidden");
    entry.element.classList.remove("minimized");
    setState(entry, {
      isOpen: false,
      isMinimized: false,
      isMaximized: false,
      lastBounds: null,
    });
    bus.emit("window:closed", { id });
  }

  function startDrag(entry, event) {
    if (entry.state.isMaximized) {
      return;
    }
    const rect = entry.element.getBoundingClientRect();
    dragSession = {
      entry,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
    };
    document.addEventListener("mousemove", handleDragMove);
    document.addEventListener("mouseup", handleDragEnd);
  }

  function handleDragMove(event) {
    if (!dragSession) return;
    const { entry, offsetX, offsetY } = dragSession;
    const width = entry.element.offsetWidth;
    const height = entry.element.offsetHeight;
    const maxLeft = Math.max(0, window.innerWidth - width);
    const maxTop = Math.max(0, window.innerHeight - 40 - height);
    const nextLeft = clamp(event.clientX - offsetX, 0, maxLeft);
    const nextTop = clamp(event.clientY - offsetY, 0, maxTop);
    entry.element.style.left = px(nextLeft);
    entry.element.style.top = px(nextTop);
  }

  function handleDragEnd() {
    dragSession = null;
    document.removeEventListener("mousemove", handleDragMove);
    document.removeEventListener("mouseup", handleDragEnd);
  }

  function startResize(entry, event) {
    if (entry.state.isMaximized) {
      return;
    }
    resizeSession = {
      entry,
      startX: event.clientX,
      startY: event.clientY,
      width: entry.element.offsetWidth,
      height: entry.element.offsetHeight,
    };
    document.addEventListener("mousemove", handleResizeMove);
    document.addEventListener("mouseup", handleResizeEnd);
  }

  function handleResizeMove(event) {
    if (!resizeSession) return;
    const { entry, startX, startY, width, height } = resizeSession;
    const { minWidth, minHeight } = entry;
    const deltaX = event.clientX - startX;
    const deltaY = event.clientY - startY;
    const nextWidth = Math.max(minWidth, width + deltaX);
    const nextHeight = Math.max(minHeight, height + deltaY);
    entry.element.style.width = px(nextWidth);
    entry.element.style.height = px(nextHeight);
  }

  function handleResizeEnd() {
    resizeSession = null;
    document.removeEventListener("mousemove", handleResizeMove);
    document.removeEventListener("mouseup", handleResizeEnd);
  }

  window.addEventListener("resize", () => {
    windows.forEach((entry) => {
      if (entry.state.isMaximized) {
        entry.element.style.width = px(window.innerWidth);
        entry.element.style.height = px(Math.max(200, window.innerHeight - 40));
      }
    });
  });

  return Object.freeze({
    registerWindow,
    open,
    close,
    minimize,
    restore,
    focus,
    toggle,
    toggleMaximize,
    getState: (id) => getEntry(id).state,
  });
}
