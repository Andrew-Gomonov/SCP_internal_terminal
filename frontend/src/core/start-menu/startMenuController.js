import { getIconDefinition } from "../desktop/iconRegistry.js";

export function createStartMenuController({ bus }) {
  const startButton = document.getElementById("start-button");
  const startMenu = document.getElementById("start-menu");
  const desktop = document.getElementById("desktop");
  if (!startButton || !startMenu || !desktop) {
    throw new Error("Start menu requires start button, menu, and desktop elements.");
  }

  let suppressClick = false;
  let dragState = null;

  function toggle(force) {
    const shouldOpen =
      typeof force === "boolean" ? force : startMenu.classList.contains("hidden");
    startMenu.classList.toggle("hidden", !shouldOpen);
    if (shouldOpen) {
      bus.emit("startMenu:opened");
    } else {
      bus.emit("startMenu:closed");
    }
  }

  function close() {
    toggle(false);
  }

  function createPreview(iconId) {
    const definition = getIconDefinition(iconId);
    const preview = document.createElement("div");
    preview.className = "start-menu-drag-preview";
    const image = document.createElement("div");
    image.className = "icon-image";
    image.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "icon-label";
    label.textContent = definition?.label || "";
    preview.append(image, label);
    return preview;
  }

  function updatePreviewPosition(preview, x, y) {
    preview.style.left = `${x}px`;
    preview.style.top = `${y}px`;
  }

  function handlePointerDown(item, iconId, event) {
    if (event.button !== 0 || dragState) {
      return;
    }
    dragState = {
      iconId,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      preview: null,
      sourceItem: item,
    };
    item.setPointerCapture(event.pointerId);
    document.addEventListener("pointermove", handlePointerMove);
    document.addEventListener("pointerup", handlePointerUp);
    document.addEventListener("pointercancel", handlePointerUp);
  }

  function handlePointerMove(event) {
    if (!dragState || event.pointerId !== dragState.pointerId) {
      return;
    }
    const dx = event.clientX - dragState.startX;
    const dy = event.clientY - dragState.startY;

    if (!dragState.active && Math.hypot(dx, dy) > 6) {
      dragState.preview = createPreview(dragState.iconId);
      document.body.appendChild(dragState.preview);
      updatePreviewPosition(dragState.preview, event.clientX, event.clientY);
      close();
      dragState.active = true;
    }

    if (dragState.active && dragState.preview) {
      updatePreviewPosition(dragState.preview, event.clientX, event.clientY);
      event.preventDefault();
    }
  }

  function handlePointerUp(event) {
    if (!dragState || event.pointerId !== dragState.pointerId) {
      return;
    }
    dragState.sourceItem.releasePointerCapture?.(event.pointerId);

    document.removeEventListener("pointermove", handlePointerMove);
    document.removeEventListener("pointerup", handlePointerUp);
    document.removeEventListener("pointercancel", handlePointerUp);

    if (dragState.preview) {
      dragState.preview.remove();
    }

    if (dragState.active) {
      suppressClick = true;
      requestAnimationFrame(() => {
        suppressClick = false;
      });

      const desktopRect = desktop.getBoundingClientRect();
      const previewWidth = 88;
      const previewHeight = 100;
      let dropX = event.clientX - desktopRect.left - previewWidth / 2;
      let dropY = event.clientY - desktopRect.top - previewHeight / 2;
      dropX = Math.max(0, Math.min(dropX, desktopRect.width - previewWidth));
      dropY = Math.max(0, Math.min(dropY, desktopRect.height - previewHeight));
      bus.emit("desktop:create-icon", {
        iconId: dragState.iconId,
        position: { x: dropX, y: dropY },
        focus: true,
      });
    }

    dragState = null;
  }

  function handleMenuItemClick(event, item) {
    if (suppressClick) {
      event.preventDefault();
      return;
    }
    close();
    const appId = item.dataset.app;
    const iconId = item.dataset.iconId;
    if (appId) {
      bus.emit("app:launch", { appId, iconId: iconId || null });
    }
  }

  function handleDocumentClick(event) {
    if (
      !startMenu.contains(event.target) &&
      event.target !== startButton &&
      !startButton.contains(event.target)
    ) {
      close();
    }
  }

  function handleKeyDown(event) {
    if (event.key === "Escape") {
      close();
    }
    if (event.key === "Meta" && !event.repeat) {
      // Win key up will be handled elsewhere; ensure menu opens on keydown.
      toggle(true);
    }
  }

  function handleKeyUp(event) {
    if (event.key === "Meta") {
      close();
    }
  }

  startButton.addEventListener("click", () => toggle());
  document.addEventListener("click", handleDocumentClick);
  document.addEventListener("keydown", handleKeyDown);
  document.addEventListener("keyup", handleKeyUp);

  startMenu.querySelectorAll(".start-menu-item").forEach((item) => {
    const iconId = item.dataset.iconId;
    if (iconId) {
      item.addEventListener("pointerdown", (event) => handlePointerDown(item, iconId, event));
    }
    item.addEventListener("click", (event) => handleMenuItemClick(event, item));
  });

  const shutdownButton = document.getElementById("shutdown-button");
  const restartButton = document.getElementById("restart-button");
  shutdownButton?.addEventListener("click", () => {
    close();
    bus.emit("system:shutdown");
  });
  restartButton?.addEventListener("click", () => {
    close();
    bus.emit("system:restart");
  });

  const subscriptions = [
    bus.on("startMenu:toggle", ({ open }) => toggle(open)),
    bus.on("startMenu:open", () => toggle(true)),
    bus.on("startMenu:close", () => close()),
  ];

  function destroy() {
    document.removeEventListener("click", handleDocumentClick);
    document.removeEventListener("keydown", handleKeyDown);
    document.removeEventListener("keyup", handleKeyUp);
    subscriptions.forEach((unsubscribe) => unsubscribe && unsubscribe());
  }

  return Object.freeze({
    toggle,
    close,
    destroy,
  });
}
