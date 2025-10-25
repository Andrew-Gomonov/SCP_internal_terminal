import { registerIcons, getIconDefinition, listIconDefinitions } from "./iconRegistry.js";
import { clamp } from "../../utils/dom.js";

const ICON_WIDTH = 88;
const ICON_HEIGHT = 100;
const GRID_SPACING_X = 110;
const GRID_SPACING_Y = 110;
const GRID_START_X = 24;
const GRID_START_Y = 24;

export function createDesktopController({
  bus,
  store,
  i18n,
  wallpaperService,
  iconDefinitions = {},
}) {
  const desktop = document.getElementById("desktop");
  if (!desktop) {
    throw new Error("Desktop controller requires the desktop element.");
  }

  registerIcons(iconDefinitions);

  const iconElements = new Set();
  const iconById = new Map();
  const customIconLabels = new Map();
  const fileIconById = new Map();

  let selectedIcon = null;
  let dragSession = null;
  let lastContextPosition = { x: GRID_START_X, y: GRID_START_Y };

  const desktopState = {
    wallpaperIndex: 0,
    filePositions: {},
  };

  const iconContextMenu = createIconContextMenu();
  const desktopActionMenu = createDesktopActionMenu();
  const renameOverlay = createRenameOverlay();

  const globalSubscriptions = [];

  function getIconLabel(definition, iconId) {
    if (iconId && customIconLabels.has(iconId)) {
      return customIconLabels.get(iconId);
    }
    if (!definition) {
      return "";
    }
    if (definition.labelKey) {
      return i18n.t(definition.labelKey);
    }
    return definition.defaultLabel || definition.label || "";
  }

  function pushState() {
    store.setState((current) => ({
      ...current,
      desktop: {
        wallpaperIndex: desktopState.wallpaperIndex,
        filePositions: { ...desktopState.filePositions },
      },
    }));
  }

  function initialize() {
    initializeDesktopIcons();
    attachGlobalListeners();
    updateLocaleStrings();
    wallpaperService?.restore();
    desktopState.wallpaperIndex = wallpaperService?.getIndex() ?? 0;
    pushState();
  }

  function initializeDesktopIcons() {
    listIconDefinitions().forEach((definition) => {
      ensureIcon(definition.id ?? definition.iconId ?? definition.key ?? definition.id, {
        position: definition.defaultPosition,
        definition,
      });
    });
  }

  function attachGlobalListeners() {
    desktop.addEventListener("pointerdown", handleDesktopPointerDown);
    desktop.addEventListener("contextmenu", handleDesktopContextMenu);

    document.addEventListener("click", handleDocumentClick);
    document.addEventListener("contextmenu", handleDocumentContextMenu);
    document.addEventListener("keydown", handleDocumentKeyDown);
    window.addEventListener("resize", hideMenus);
    window.addEventListener(
      "scroll",
      () => hideMenus(),
      { passive: true },
    );

    globalSubscriptions.push(
      bus.on("desktop:create-icon", ({ iconId, position, focus }) => {
        const icon = ensureIcon(iconId, { position });
        if (icon && focus) {
          selectIcon(icon, true);
        }
      }),
    );
    globalSubscriptions.push(
      i18n.onLocaleChange(() => {
        updateLocaleStrings();
      }),
    );
  }

  function ensureIcon(iconId, { position, definition } = {}) {
    if (!iconId) {
      return null;
    }
    const def = definition || getIconDefinition(iconId);
    if (!def) {
      console.warn(`Icon definition not found for "${iconId}"`);
      return null;
    }

    let element = iconById.get(iconId);

    if (!element && def.domId) {
      const existing = document.getElementById(def.domId);
      if (existing) {
        existing.dataset.iconId = iconId;
        if (!existing.tabIndex || existing.tabIndex === -1) {
          existing.tabIndex = 0;
        }
        attachIconHandlers(existing);
        iconElements.add(existing);
        iconById.set(iconId, existing);
        element = existing;
      }
    }

    if (!element) {
      element = createIconElement(def);
      desktop.appendChild(element);
      iconElements.add(element);
      iconById.set(iconId, element);
    }

    ensureIconLabel(element, def);

    const existingPosition = hasExplicitPosition(element) ? getElementPosition(element) : null;
    const nextPosition = clampToDesktop(position || existingPosition || def.defaultPosition);
    applyIconPosition(element, nextPosition);
    return element;
  }

  function createIconElement(definition) {
    const element = document.createElement("div");
    element.className = "desktop-icon";
    element.dataset.iconId = definition.id;
    element.tabIndex = 0;
    if (definition.domId) {
      element.id = definition.domId;
    }
    const image = document.createElement("div");
    image.className = "icon-image";
    image.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "icon-label";
    label.textContent = getIconLabel(definition, definition.id);
    element.append(image, label);

    attachIconHandlers(element);
    return element;
  }

  function attachIconHandlers(element) {
    if (element.__desktopBound) {
      return;
    }
    element.__desktopBound = true;
    element.addEventListener("pointerdown", (event) => handleIconPointerDown(element, event));
    element.addEventListener("pointermove", (event) => handleIconPointerMove(element, event));
    element.addEventListener("pointerup", (event) => handleIconPointerUp(element, event));
    element.addEventListener("pointercancel", (event) => handleIconPointerUp(element, event));
    element.addEventListener("contextmenu", (event) => handleIconContextMenu(element, event));
    element.addEventListener("focus", () => selectIcon(element, false));
    element.addEventListener("dblclick", () => openIcon(element));
    element.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        openIcon(element);
      }
    });
  }

  function ensureIconLabel(element, definition) {
    const label = element.querySelector(".icon-label");
    if (!label) {
      return;
    }
    const iconId = element.dataset.iconId || definition?.id;
    if (element.dataset.customLabel) {
      label.textContent = element.dataset.customLabel;
      if (iconId) {
        customIconLabels.set(iconId, element.dataset.customLabel);
      }
      return;
    }
    label.textContent = getIconLabel(definition, iconId);
  }

  function hasExplicitPosition(element) {
    return Boolean(element.style.left || element.style.top);
  }

  function handleIconPointerDown(element, event) {
    if (event.button !== 0) {
      return;
    }
    selectIcon(element, true);
    hideIconContextMenu();
    const rect = desktop.getBoundingClientRect();
    dragSession = {
      element,
      pointerId: event.pointerId,
      offsetX: event.clientX - (rect.left + element.offsetLeft),
      offsetY: event.clientY - (rect.top + element.offsetTop),
    };
    element.setPointerCapture(event.pointerId);
    element.classList.add("dragging");
    event.preventDefault();
  }

  function handleIconPointerMove(element, event) {
    if (!dragSession || dragSession.element !== element || event.pointerId !== dragSession.pointerId) {
      return;
    }
    const desktopRect = desktop.getBoundingClientRect();
    const iconRect = element.getBoundingClientRect();
    const nextX = clamp(
      event.clientX - desktopRect.left - dragSession.offsetX,
      0,
      desktopRect.width - iconRect.width,
    );
    const nextY = clamp(
      event.clientY - desktopRect.top - dragSession.offsetY,
      0,
      desktopRect.height - iconRect.height,
    );
    element.style.left = `${nextX}px`;
    element.style.top = `${nextY}px`;
  }

  function handleIconPointerUp(element, event) {
    if (!dragSession || dragSession.element !== element || event.pointerId !== dragSession.pointerId) {
      return;
    }
    element.releasePointerCapture(event.pointerId);
    element.classList.remove("dragging");
    const position = getElementPosition(element);
    const fileId = element.dataset.fileId;
    if (fileId) {
      desktopState.filePositions[fileId] = { ...position };
      bus.emit("desktop:file-position-changed", { fileId, position });
      pushState();
    }
    dragSession = null;
  }

  function handleIconContextMenu(element, event) {
    event.preventDefault();
    event.stopPropagation();
    hideDesktopActionMenu();
    if (!element.classList.contains("selected")) {
      selectIcon(element, false);
    }
    showIconContextMenu(event.clientX, event.clientY, element);
  }

  function handleDesktopPointerDown(event) {
    if (!event.target.closest(".desktop-icon")) {
      clearSelection();
      hideIconContextMenu();
    }
    hideDesktopActionMenu();
  }

  function handleDesktopContextMenu(event) {
    if (event.target.closest(".desktop-icon")) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    hideIconContextMenu();
    showDesktopActionMenu(event.clientX, event.clientY);
  }

  function handleDocumentClick(event) {
    if (!iconContextMenu.contains(event.target)) {
      hideIconContextMenu();
    }
    if (!desktopActionMenu.contains(event.target)) {
      hideDesktopActionMenu();
    }
  }

  function handleDocumentContextMenu(event) {
    if (!event.target.closest(".desktop-icon")) {
      hideIconContextMenu();
    }
    if (!event.target.closest(".desktop-action-menu") && !event.target.closest(".desktop")) {
      hideDesktopActionMenu();
    }
  }

  function handleDocumentKeyDown(event) {
    if (event.key === "Escape") {
      hideIconContextMenu();
      hideDesktopActionMenu();
      if (renameOverlay.isActive()) {
        renameOverlay.hide();
      }
    }
  }

  function hideMenus() {
    hideIconContextMenu();
    hideDesktopActionMenu();
  }

  function selectIcon(element, focus) {
    if (selectedIcon === element) {
      if (focus) {
        element.focus();
      }
      return;
    }
    iconElements.forEach((icon) => icon.classList.remove("selected"));
    element.classList.add("selected");
    selectedIcon = element;
    if (focus) {
      element.focus();
    }
  }

  function clearSelection() {
    selectedIcon = null;
    iconElements.forEach((icon) => icon.classList.remove("selected"));
  }

  function openIcon(element) {
    const fileId = element.dataset.fileId;
    const iconId = element.dataset.iconId;
    if (fileId) {
      bus.emit("desktop:file-open", { fileId });
    } else if (iconId) {
      bus.emit("desktop:icon-open", { iconId });
    }
  }

  function clampToDesktop(position) {
    const rect = desktop.getBoundingClientRect();
    const fallback = findAvailablePosition();
    const x =
      typeof position?.x === "number" && Number.isFinite(position.x) ? position.x : fallback.x;
    const y =
      typeof position?.y === "number" && Number.isFinite(position.y) ? position.y : fallback.y;
    const maxX = Math.max(0, rect.width - ICON_WIDTH);
    const maxY = Math.max(0, rect.height - ICON_HEIGHT);
    return {
      x: clamp(Math.round(x), 0, maxX),
      y: clamp(Math.round(y), 0, maxY),
    };
  }

  function getElementPosition(element) {
    return {
      x: parseInt(element.style.left || "0", 10),
      y: parseInt(element.style.top || "0", 10),
    };
  }

  function applyIconPosition(element, position) {
    if (!position) return;
    element.style.left = `${position.x}px`;
    element.style.top = `${position.y}px`;
  }

  function createIconContextMenu() {
    const menu = document.createElement("div");
    menu.className = "desktop-context-menu hidden";
    menu.innerHTML = `
      <button type="button" data-action="open">${i18n.t("desktop.context.open")}</button>
      <button type="button" data-action="rename">${i18n.t("desktop.context.rename")}</button>
      <button type="button" data-action="delete">${i18n.t("desktop.context.delete")}</button>
    `;
    document.body.appendChild(menu);
    menu.addEventListener("click", (event) => {
      const action = event.target?.dataset?.action;
      if (!action || !selectedIcon) {
        return;
      }
      event.stopPropagation();
      hideIconContextMenu();
      switch (action) {
        case "open":
          openIcon(selectedIcon);
          break;
        case "rename":
          renameOverlay.show({ icon: selectedIcon });
          break;
        case "delete":
          deleteIcon(selectedIcon);
          break;
        default:
          break;
      }
    });
    return menu;
  }

  function showIconContextMenu(clientX, clientY, element) {
    const rect = iconContextMenu.getBoundingClientRect();
    const maxLeft = window.innerWidth - rect.width - 4;
    const maxTop = window.innerHeight - rect.height - 4;
    iconContextMenu.style.left = `${clamp(clientX, 4, maxLeft)}px`;
    iconContextMenu.style.top = `${clamp(clientY, 4, maxTop)}px`;
    iconContextMenu.classList.remove("hidden");
    selectedIcon = element;
  }

  function hideIconContextMenu() {
    if (!iconContextMenu.classList.contains("hidden")) {
      iconContextMenu.classList.add("hidden");
    }
  }

  function createDesktopActionMenu() {
    const menu = document.createElement("div");
    menu.className = "desktop-action-menu hidden";
    menu.innerHTML = `
      <button type="button" data-action="create-text">${i18n.t(
        "desktop.action.createText",
      )}</button>
      <button type="button" data-action="change-wallpaper">${i18n.t(
        "desktop.action.wallpaper",
      )}</button>
      <button type="button" data-action="align-icons">${i18n.t(
        "desktop.action.align",
      )}</button>
    `;
    document.body.appendChild(menu);
    menu.addEventListener("click", (event) => {
      const action = event.target?.dataset?.action;
      if (!action) {
        return;
      }
      event.stopPropagation();
      hideDesktopActionMenu();
      switch (action) {
        case "create-text":
          bus.emit("desktop:action", {
            type: "create-text",
            position: { ...lastContextPosition },
          });
          break;
        case "change-wallpaper":
          wallpaperService?.cycle();
          desktopState.wallpaperIndex = wallpaperService?.getIndex() ?? desktopState.wallpaperIndex;
          pushState();
          bus.emit("desktop:wallpaper-changed", { index: desktopState.wallpaperIndex });
          break;
        case "align-icons":
          alignIconsToGrid();
          break;
        default:
          break;
      }
    });
    return menu;
  }

  function showDesktopActionMenu(clientX, clientY) {
    const rect = desktopActionMenu.getBoundingClientRect();
    const maxLeft = window.innerWidth - rect.width - 4;
    const maxTop = window.innerHeight - rect.height - 4;
    const left = clamp(clientX, 4, maxLeft);
    const top = clamp(clientY, 4, maxTop);
    desktopActionMenu.style.left = `${left}px`;
    desktopActionMenu.style.top = `${top}px`;
    desktopActionMenu.classList.remove("hidden");
    lastContextPosition = {
      x: clamp(clientX - desktop.getBoundingClientRect().left, 0, desktop.offsetWidth - ICON_WIDTH),
      y: clamp(clientY - desktop.getBoundingClientRect().top, 0, desktop.offsetHeight - ICON_HEIGHT),
    };
  }

  function hideDesktopActionMenu() {
    if (!desktopActionMenu.classList.contains("hidden")) {
      desktopActionMenu.classList.add("hidden");
    }
  }

  function deleteIcon(element) {
    const fileId = element.dataset.fileId;
    if (fileId) {
      removeFileIcon(fileId);
      bus.emit("desktop:file-delete", { fileId });
    } else {
      removeIconElement(element);
    }
  }

  function removeIconElement(element) {
    iconElements.delete(element);
    const iconId = element.dataset.iconId;
    if (iconId) {
      iconById.delete(iconId);
    }
    element.remove();
  }

  function alignIconsToGrid() {
    const rect = desktop.getBoundingClientRect();
    let currentX = GRID_START_X;
    let currentY = GRID_START_Y;
    iconElements.forEach((icon) => {
      applyIconPosition(icon, { x: currentX, y: currentY });
      const fileId = icon.dataset.fileId;
      if (fileId) {
        desktopState.filePositions[fileId] = { x: currentX, y: currentY };
        bus.emit("desktop:file-position-changed", {
          fileId,
          position: { x: currentX, y: currentY },
        });
      }
      currentY += GRID_SPACING_Y;
      if (currentY + ICON_HEIGHT > rect.height) {
        currentY = GRID_START_Y;
        currentX += GRID_SPACING_X;
        if (currentX + ICON_WIDTH > rect.width) {
          currentX = GRID_START_X;
        }
      }
    });
    pushState();
  }

  function findAvailablePositionNear(referenceIcon) {
    const base = referenceIcon ? getElementPosition(referenceIcon) : findAvailablePosition();
    return findAvailablePosition(base);
  }

  function findAvailablePosition(base = { x: GRID_START_X, y: GRID_START_Y }) {
    const rect = desktop.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    const spacingX = GRID_SPACING_X;
    const spacingY = GRID_SPACING_Y;
    const baseX = base.x ?? GRID_START_X;
    const baseY = base.y ?? GRID_START_Y;

    let x = baseX;
    let y = baseY;
    let attempts = 0;
    while (attempts < 500) {
      if (!isPositionOccupied(x, y)) {
        return { x, y };
      }
      y += spacingY;
      if (y + ICON_HEIGHT > height) {
        y = GRID_START_Y;
        x += spacingX;
        if (x + ICON_WIDTH > width) {
          x = GRID_START_X;
        }
      }
      attempts += 1;
    }
    return { x: GRID_START_X, y: GRID_START_Y };
  }

  function isPositionOccupied(x, y) {
    return Array.from(iconElements).some((icon) => {
      const left = parseInt(icon.style.left || "0", 10);
      const top = parseInt(icon.style.top || "0", 10);
      return Math.abs(left - x) < 10 && Math.abs(top - y) < 10;
    });
  }

  function createFileIcon(file, { position } = {}) {
    if (!file || !file.id) {
      throw new Error("File icon requires file with an id.");
    }
    let element = fileIconById.get(file.id);
    const targetPosition = clampToDesktop(position || file.position || findAvailablePosition());
    if (!element) {
      element = document.createElement("div");
      element.className = "desktop-icon";
      element.dataset.fileId = file.id;
      element.tabIndex = 0;
      const image = document.createElement("div");
      image.className = "icon-image icon-image-file";
      image.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.className = "icon-label";
      label.textContent = file.name;
      element.append(image, label);
      desktop.appendChild(element);
      iconElements.add(element);
      fileIconById.set(file.id, element);
      desktopState.filePositions[file.id] = { ...targetPosition };
      attachIconHandlers(element);
    }
    applyIconPosition(element, targetPosition);
    return element;
  }

  function removeFileIcon(fileId) {
    const element = fileIconById.get(fileId);
    if (!element) return;
    iconElements.delete(element);
    element.remove();
    fileIconById.delete(fileId);
    delete desktopState.filePositions[fileId];
    pushState();
  }

  function updateFileIconPosition(fileId, position) {
    const element = fileIconById.get(fileId);
    if (!element) return;
    const nextPosition = clampToDesktop(position);
    applyIconPosition(element, nextPosition);
    desktopState.filePositions[fileId] = { ...nextPosition };
    pushState();
  }

  function renameFileIcon(fileId, newName) {
    const element = fileIconById.get(fileId);
    if (!element) return;
    const label = element.querySelector(".icon-label");
    if (label) {
      label.textContent = newName;
    }
  }

  function showRenameForFile(fileId, currentName) {
    const element = fileIconById.get(fileId) || null;
    renameOverlay.show({
      icon: element,
      fileId,
      initialValue: currentName,
    });
  }

  function updateIconLabels() {
    iconById.forEach((element, iconId) => {
      const definition = getIconDefinition(iconId);
      if (!definition) {
        return;
      }
      ensureIconLabel(element, definition);
    });
  }

  function updateContextMenuLabels() {
    const openButton = iconContextMenu.querySelector('button[data-action="open"]');
    const renameButton = iconContextMenu.querySelector('button[data-action="rename"]');
    const deleteButton = iconContextMenu.querySelector('button[data-action="delete"]');
    if (openButton) openButton.textContent = i18n.t("desktop.context.open");
    if (renameButton) renameButton.textContent = i18n.t("desktop.context.rename");
    if (deleteButton) deleteButton.textContent = i18n.t("desktop.context.delete");
  }

  function updateActionMenuLabels() {
    const createButton = desktopActionMenu.querySelector('button[data-action="create-text"]');
    const wallpaperButton = desktopActionMenu.querySelector('button[data-action="change-wallpaper"]');
    const alignButton = desktopActionMenu.querySelector('button[data-action="align-icons"]');
    if (createButton) createButton.textContent = i18n.t("desktop.action.createText");
    if (wallpaperButton) wallpaperButton.textContent = i18n.t("desktop.action.wallpaper");
    if (alignButton) alignButton.textContent = i18n.t("desktop.action.align");
  }

  function updateLocaleStrings() {
    updateIconLabels();
    updateContextMenuLabels();
    updateActionMenuLabels();
    renameOverlay.updateLocale?.();
  }

  function destroy() {
    globalSubscriptions.forEach((unsubscribe) => unsubscribe && unsubscribe());
    desktop.removeEventListener("pointerdown", handleDesktopPointerDown);
    desktop.removeEventListener("contextmenu", handleDesktopContextMenu);
    document.removeEventListener("click", handleDocumentClick);
    document.removeEventListener("contextmenu", handleDocumentContextMenu);
    document.removeEventListener("keydown", handleDocumentKeyDown);
    window.removeEventListener("resize", hideMenus);
    renameOverlay.destroy();
    iconContextMenu.remove();
    desktopActionMenu.remove();
  }

  initialize();

  return Object.freeze({
    ensureIcon,
    createFileIcon,
    removeFileIcon,
    updateFileIconPosition,
    renameFileIcon,
    showRenameForFile,
    findAvailablePositionNear,
    findAvailablePosition,
    destroy,
  });

  function createRenameOverlay() {
    const overlay = document.createElement("div");
    overlay.className = "rename-overlay";
    overlay.innerHTML = `
      <div class="rename-modal" role="dialog" aria-modal="true" aria-labelledby="rename-title">
        <h3 id="rename-title">${i18n.t("desktop.context.rename")}</h3>
        <input type="text" class="rename-input" maxlength="64" placeholder="${i18n.t(
          "desktop.rename.placeholder",
        )}" />
        <div class="rename-actions">
          <button type="button" data-action="cancel">${i18n.t("desktop.rename.cancel")}</button>
          <button type="button" class="primary" data-action="confirm">${i18n.t(
            "desktop.rename.save",
          )}</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const title = overlay.querySelector("#rename-title");
    const input = overlay.querySelector(".rename-input");
    const confirmButton = overlay.querySelector('[data-action="confirm"]');
    const cancelButton = overlay.querySelector('[data-action="cancel"]');

    let targetIcon = null;
    let targetFileId = null;

    function reset() {
      targetIcon = null;
      targetFileId = null;
      input.value = "";
    }

    function open({ icon, fileId, initialValue } = {}) {
      targetIcon = icon || null;
      targetFileId = fileId || null;
      overlay.classList.add("active");
      if (typeof initialValue === "string") {
        input.value = initialValue;
      } else if (icon) {
        input.value = icon.querySelector(".icon-label")?.textContent?.trim() || "";
      }
      setTimeout(() => input.focus(), 0);
      input.select();
    }

    function close() {
      overlay.classList.remove("active");
      reset();
    }

    function apply() {
      const value = input.value.trim();
      if (!value) {
        input.focus();
        return;
      }
      if (targetIcon) {
        const label = targetIcon.querySelector(".icon-label");
        if (label) {
          label.textContent = value;
        }
        const fileId = targetIcon.dataset.fileId;
        if (fileId) {
          bus.emit("desktop:file-rename", { fileId, name: value });
        } else {
          const iconId = targetIcon.dataset.iconId;
          if (iconId) {
            customIconLabels.set(iconId, value);
            targetIcon.dataset.customLabel = value;
          }
        }
      } else if (targetFileId) {
        bus.emit("desktop:file-rename", { fileId: targetFileId, name: value });
      }
      close();
    }

    confirmButton.addEventListener("click", apply);
    cancelButton.addEventListener("click", close);
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) {
        close();
      }
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        apply();
      } else if (event.key === "Escape") {
        close();
      }
    });

    function refreshTexts() {
      if (title) {
        title.textContent = i18n.t("desktop.context.rename");
      }
      if (input) {
        input.placeholder = i18n.t("desktop.rename.placeholder");
      }
      if (cancelButton) {
        cancelButton.textContent = i18n.t("desktop.rename.cancel");
      }
      if (confirmButton) {
        confirmButton.textContent = i18n.t("desktop.rename.save");
      }
    }

    refreshTexts();

    return {
      show: open,
      hide: close,
      destroy: () => overlay.remove(),
      isActive: () => overlay.classList.contains("active"),
      updateLocale: refreshTexts,
    };
  }
}
