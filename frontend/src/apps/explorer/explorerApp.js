import { createStateStore } from "../../infrastructure/stateStore.js";
import {
  buildParentMap,
  pushHistory,
  searchNodes,
  sortNodes,
  serializeUiSnapshot,
} from "../../core/filesystem/fileSystemUtils.mjs";

const HISTORY_LIMIT = 30;
const FREE_SPACE_DISPLAY = "12.3 GB";
const VIEW_MODE_ICONS = "icons";
const VIEW_MODE_DETAILS = "details";
const SORT_KEYS = ["name", "type", "modified"];

export function createExplorerApp({ bus, store, windowManager, i18n, fileSystem }) {
  const windowElement = document.getElementById("explorer-window");
  const headerElement = document.getElementById("explorer-window-header");
  const resizerElement = document.getElementById("explorer-window-resizer");
  const titleElement = windowElement?.querySelector("[data-testid='explorer-title']");
  const backButton = windowElement?.querySelector("[data-testid='explorer-nav-back']");
  const forwardButton = windowElement?.querySelector("[data-testid='explorer-nav-forward']");
  const upButton = windowElement?.querySelector("[data-testid='explorer-nav-up']");
  const breadcrumbElement = windowElement?.querySelector("[data-testid='explorer-breadcrumb']");
  const pathElement = windowElement?.querySelector("[data-testid='explorer-path']");
  const searchInput = document.getElementById("explorer-search-input");
  const sortSelect = document.getElementById("explorer-sort-key");
  const sortDirectionButton = windowElement?.querySelector("[data-testid='explorer-sort-direction']");
  const viewToggleButton = windowElement?.querySelector("[data-testid='explorer-view-toggle']");
  const treeContainer = windowElement?.querySelector("[data-testid='explorer-tree']");
  const listContainer = windowElement?.querySelector("[data-testid='explorer-list']");
  const statusBar = windowElement?.querySelector("[data-testid='explorer-statusbar']");
  const previewModal = document.getElementById("explorer-preview-modal");
  const previewTitle = document.getElementById("explorer-preview-title");
  const previewBody = document.getElementById("explorer-preview-body");
  const previewClose = windowElement?.querySelector("[data-testid='explorer-preview-close']");
  const dialogElement = windowElement?.querySelector("[data-testid='explorer-dialog']");
  const dialogTitle = windowElement?.querySelector("[data-testid='explorer-dialog-title']");
  const dialogBody = windowElement?.querySelector("[data-testid='explorer-dialog-body']");
  const dialogConfirmButton = windowElement?.querySelector("[data-testid='explorer-dialog-confirm']");
  const dialogCancelButton = windowElement?.querySelector("[data-testid='explorer-dialog-cancel']");
  const dialogCloseButton = windowElement?.querySelector("[data-testid='explorer-dialog-close']");

  if (
    !windowElement ||
    !headerElement ||
    !resizerElement ||
    !titleElement ||
    !backButton ||
    !forwardButton ||
    !upButton ||
    !breadcrumbElement ||
    !pathElement ||
    !searchInput ||
    !sortSelect ||
    !sortDirectionButton ||
    !viewToggleButton ||
    !treeContainer ||
    !listContainer ||
    !statusBar ||
    !previewModal ||
    !previewTitle ||
    !previewBody ||
    !previewClose ||
    !dialogElement ||
    !dialogTitle ||
    !dialogBody ||
    !dialogConfirmButton ||
    !dialogCancelButton ||
    !dialogCloseButton
  ) {
    throw new Error("Explorer DOM structure is incomplete.");
  }

  windowElement.removeAttribute("hidden");

  if (!fileSystem) {
    throw new Error("Explorer app requires a filesystem instance.");
  }

  const windowId = "explorer";
  let fsSnapshot = fileSystem.getSnapshot();
  let parentsById = buildParentMap(fsSnapshot.nodesById);
  const uiState = createInitialUiState(fsSnapshot.rootId);

  const internalStore = createStateStore({
    fs: fsSnapshot,
    ui: serializeUiSnapshot(uiState),
  });

  const contextMenu = createContextMenuElement();
  document.body.appendChild(contextMenu);

  let transientMessage = null;
  let transientTimer = null;
  let subscriptions = [];
  let isDestroyed = false;
  let dialogState = null;
  let dialogInput = null;

  function refreshFileSystem(snapshot) {
    fsSnapshot = snapshot || fileSystem.getSnapshot();
    parentsById = buildParentMap(fsSnapshot.nodesById);
  }

  function handleFilesystemEvent(event = {}) {
    refreshFileSystem(event.snapshot);
    if (event.type === "delete" && Array.isArray(event.payload?.removed)) {
      event.payload.removed.forEach((id) => uiState.selection.delete(id));
      const removedFolder = event.payload.removed.find((id) => id === uiState.selectedFolderId);
      if (removedFolder) {
        const parentId = fileSystem.getParentId(removedFolder) || fsSnapshot.rootId;
        navigateToFolder(parentId, { preserveSelection: false });
        return;
      }
    }
    renderAll();
    syncStores();
  }

  windowManager.registerWindow(windowId, {
    element: windowElement,
    header: headerElement,
    resizer: resizerElement,
    defaultBounds: { width: 720, height: 480, left: 160, top: 100 },
    minWidth: 520,
    minHeight: 340,
    taskbar: {
      iconClass: "taskbar-icon-explorer",
    },
  });

  initialize();

  return {
    destroy,
  };

  function initialize() {
    attachEventHandlers();
    updateLocaleStrings();
    renderAll();
    syncStores();
    subscriptions = [
      bus.on("app:launch", ({ appId }) => {
        if (appId === windowId) {
          windowManager.open(windowId);
          renderAll();
        }
      }),
      bus.on("desktop:icon-open", ({ iconId }) => {
        if (iconId === windowId) {
          windowManager.open(windowId);
          renderAll();
        }
      }),
      bus.on("explorer:open-node", ({ id }) => openNode(id)),
      bus.on("explorer:rename", ({ id, name }) => renameNodeExternal(id, name)),
      bus.on("explorer:delete", ({ id }) => deleteNodeFromFs(id)),
      bus.on("filesystem:changed", (event) => handleFilesystemEvent(event)),
      i18n.onLocaleChange(() => {
        updateLocaleStrings();
        renderAll();
      }),
    ];
  }

  function destroy() {
    if (isDestroyed) return;
    isDestroyed = true;
    detachEventHandlers();
    subscriptions.forEach((unsubscribe) => unsubscribe && unsubscribe());
    subscriptions = [];
    window.clearTimeout(transientTimer);
    contextMenu.remove();
  }

  function attachEventHandlers() {
    backButton.addEventListener("click", handleBackNavigation);
    forwardButton.addEventListener("click", handleForwardNavigation);
    upButton.addEventListener("click", handleUpNavigation);
    sortSelect.addEventListener("change", handleSortChange);
    sortDirectionButton.addEventListener("click", toggleSortDirection);
    viewToggleButton.addEventListener("click", toggleViewMode);
    searchInput.addEventListener("input", handleSearchInput);
    breadcrumbElement.addEventListener("click", handleBreadcrumbClick);
    treeContainer.addEventListener("click", handleTreeClick);
    treeContainer.addEventListener("dblclick", handleTreeDoubleClick);
    listContainer.addEventListener("click", handleListClick);
    listContainer.addEventListener("dblclick", handleListDoubleClick);
    listContainer.addEventListener("contextmenu", handleListContextMenu);
    document.addEventListener("click", handleDocumentClick);
    document.addEventListener("contextmenu", handleDocumentContextMenu);
    document.addEventListener("keydown", handleDocumentKeydown);
    previewClose.addEventListener("click", closePreview);
    contextMenu.addEventListener("click", handleContextMenuClick);
    dialogConfirmButton.addEventListener("click", handleDialogConfirm);
    dialogCancelButton.addEventListener("click", handleDialogCancel);
    dialogCloseButton.addEventListener("click", handleDialogCancel);
    dialogElement.addEventListener("click", handleDialogOverlayClick);
  }

  function detachEventHandlers() {
    backButton.removeEventListener("click", handleBackNavigation);
    forwardButton.removeEventListener("click", handleForwardNavigation);
    upButton.removeEventListener("click", handleUpNavigation);
    sortSelect.removeEventListener("change", handleSortChange);
    sortDirectionButton.removeEventListener("click", toggleSortDirection);
    viewToggleButton.removeEventListener("click", toggleViewMode);
    searchInput.removeEventListener("input", handleSearchInput);
    breadcrumbElement.removeEventListener("click", handleBreadcrumbClick);
    treeContainer.removeEventListener("click", handleTreeClick);
    treeContainer.removeEventListener("dblclick", handleTreeDoubleClick);
    listContainer.removeEventListener("click", handleListClick);
    listContainer.removeEventListener("dblclick", handleListDoubleClick);
    listContainer.removeEventListener("contextmenu", handleListContextMenu);
    document.removeEventListener("click", handleDocumentClick);
    document.removeEventListener("contextmenu", handleDocumentContextMenu);
    document.removeEventListener("keydown", handleDocumentKeydown);
    previewClose.removeEventListener("click", closePreview);
    contextMenu.removeEventListener("click", handleContextMenuClick);
    dialogConfirmButton.removeEventListener("click", handleDialogConfirm);
    dialogCancelButton.removeEventListener("click", handleDialogCancel);
    dialogCloseButton.removeEventListener("click", handleDialogCancel);
    dialogElement.removeEventListener("click", handleDialogOverlayClick);
  }

  function updateLocaleStrings() {
    titleElement.textContent = i18n.t("explorer.title");
    searchInput.setAttribute("placeholder", i18n.t("explorer.search.placeholder"));
    backButton.setAttribute("title", i18n.t("explorer.nav.back"));
    backButton.setAttribute("aria-label", i18n.t("explorer.nav.back"));
    forwardButton.setAttribute("title", i18n.t("explorer.nav.forward"));
    forwardButton.setAttribute("aria-label", i18n.t("explorer.nav.forward"));
    upButton.setAttribute("title", i18n.t("explorer.nav.up"));
    upButton.setAttribute("aria-label", i18n.t("explorer.nav.up"));
    sortDirectionButton.setAttribute("title", i18n.t("explorer.sort.directionToggle"));
    viewToggleButton.setAttribute("title", i18n.t("explorer.view.toggle"));

    Array.from(sortSelect.options).forEach((option) => {
      const { value } = option;
      if (value === "name") option.textContent = i18n.t("explorer.col.name");
      if (value === "type") option.textContent = i18n.t("explorer.col.type");
      if (value === "modified") option.textContent = i18n.t("explorer.col.modified");
    });

    const buttons = contextMenu.querySelectorAll("button");
    buttons.forEach((button) => {
      switch (button.dataset.action) {
        case "open":
          button.textContent = i18n.t("explorer.context.open");
          break;
        case "rename":
          button.textContent = i18n.t("explorer.context.rename");
          break;
        case "delete":
          button.textContent = i18n.t("explorer.context.delete");
          break;
        case "properties":
          button.textContent = i18n.t("explorer.context.properties");
          break;
        default:
          break;
      }
    });

    dialogCloseButton.setAttribute("title", i18n.t("explorer.preview.close"));
    dialogCloseButton.setAttribute("aria-label", i18n.t("explorer.preview.close"));
    if (dialogState) {
      refreshDialogLocale();
    }
  }

  function renderAll() {
    renderTree();
    renderBreadcrumb();
    renderList();
    updateNavigationState();
    updateStatusBar();
    updatePathIndicator();
    updateToggleIndicators();
  }

  function renderTree() {
    treeContainer.innerHTML = "";
    const rootNode = getNode(fsSnapshot.rootId);
    if (!rootNode) {
      return;
    }
    const rootList = document.createElement("ul");
    rootList.className = "root";
    const rootItem = createTreeItem(rootNode);
    if (rootItem) {
      rootList.appendChild(rootItem);
    }
    treeContainer.appendChild(rootList);
  }

  function createTreeItem(node) {
    if (!node || node.deleted || node.type !== "folder") {
      return null;
    }
    const item = document.createElement("li");
    item.setAttribute("role", "none");

    const row = document.createElement("div");
    row.className = "explorer-tree-node";
    row.dataset.nodeId = node.id;
    row.setAttribute("role", "treeitem");
    row.setAttribute("data-testid", "explorer-tree-node");

    const folderChildren = getFolderChildren(node.id);
    const isExpanded = uiState.expanded.has(node.id);

    if (node.id === uiState.selectedFolderId) {
      row.classList.add("is-selected");
      row.setAttribute("tabindex", "0");
    } else {
      row.setAttribute("tabindex", "-1");
    }

    if (folderChildren.length === 0) {
      row.classList.add("is-leaf");
      row.setAttribute("aria-expanded", "false");
    } else {
      row.setAttribute("aria-expanded", isExpanded ? "true" : "false");
    }

    const toggle = document.createElement("span");
    toggle.className = "explorer-tree-toggle";
    toggle.textContent = isExpanded ? "−" : "+";
    toggle.setAttribute("aria-hidden", "true");
    row.appendChild(toggle);

    const icon = document.createElement("span");
    icon.className = "icon";
    icon.setAttribute("aria-hidden", "true");
    row.appendChild(icon);

    const label = document.createElement("span");
    label.className = "label";
    label.textContent = resolveName(node);
    row.appendChild(label);

    item.appendChild(row);

    if (folderChildren.length > 0 && isExpanded) {
      const childrenList = document.createElement("ul");
      childrenList.className = "explorer-tree-children";
      folderChildren.forEach((childId) => {
        const childNode = getNode(childId);
        const childItem = createTreeItem(childNode);
        if (childItem) {
          childrenList.appendChild(childItem);
        }
      });
      if (childrenList.childElementCount > 0) {
        item.appendChild(childrenList);
      }
    }

    return item;
  }

  function renderBreadcrumb() {
    breadcrumbElement.innerHTML = "";
    const path = getFolderPath(uiState.selectedFolderId);
    if (!path.length) return;
    path.forEach((nodeId, index) => {
      const node = getNode(nodeId);
      if (!node) return;
      if (index > 0) {
        const separator = document.createElement("span");
        separator.className = "separator";
        separator.textContent = "›";
        breadcrumbElement.appendChild(separator);
      }
      if (index === path.length - 1) {
        const span = document.createElement("span");
        span.textContent = resolveName(node);
        span.dataset.nodeId = node.id;
        breadcrumbElement.appendChild(span);
      } else {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.nodeId = node.id;
        button.textContent = resolveName(node);
        breadcrumbElement.appendChild(button);
      }
    });
  }

  function renderList() {
    listContainer.innerHTML = "";
    listContainer.dataset.view = uiState.viewMode;
    const items = getVisibleItems();

    if (uiState.viewMode === VIEW_MODE_DETAILS) {
      const header = document.createElement("div");
      header.className = "explorer-list-header";
      header.innerHTML = [
        i18n.t("explorer.col.name"),
        i18n.t("explorer.col.type"),
        i18n.t("explorer.col.modified"),
        i18n.t("explorer.col.size"),
      ]
        .map((text) => `<span>${text}</span>`)
        .join("");
      listContainer.appendChild(header);
    }

    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      const key = uiState.searchQuery ? "explorer.status.searching" : "explorer.empty";
      empty.textContent = i18n.t(key);
      listContainer.appendChild(empty);
      return;
    }

    items.forEach((node) => {
      const element = createListItem(node);
      if (element) {
        listContainer.appendChild(element);
      }
    });
  }

  function createListItem(node) {
    if (!node || node.deleted) return null;
    const element = document.createElement("div");
    element.className = "explorer-item";
    element.dataset.nodeId = node.id;
    element.dataset.type = node.type;
    element.setAttribute("data-testid", "explorer-list-item");
    element.tabIndex = 0;
    if (uiState.selection.has(node.id)) {
      element.classList.add("is-selected");
      element.setAttribute("aria-selected", "true");
    } else {
      element.removeAttribute("aria-selected");
    }

    const preview = document.createElement("div");
    preview.className = "preview";
    preview.dataset.type = node.type;

    const labelFragment = createHighlightedLabel(resolveName(node), uiState.searchQuery);

    if (uiState.viewMode === VIEW_MODE_ICONS) {
      element.appendChild(preview);
      const label = document.createElement("span");
      label.className = "label";
      label.appendChild(labelFragment);
      element.appendChild(label);
    } else {
      const grid = document.createElement("div");
      grid.className = "details-grid";

      const nameCell = document.createElement("div");
      nameCell.className = "details-name";
      nameCell.appendChild(preview);
      const label = document.createElement("span");
      label.className = "label";
      label.appendChild(labelFragment);
      nameCell.appendChild(label);
      grid.appendChild(nameCell);

      const typeCell = document.createElement("div");
      typeCell.className = "details-type";
      typeCell.textContent = formatType(node.type);
      grid.appendChild(typeCell);

      const modifiedCell = document.createElement("div");
      modifiedCell.className = "details-modified";
      modifiedCell.textContent = formatModifiedDate(node.metadata?.modified);
      grid.appendChild(modifiedCell);

      const sizeCell = document.createElement("div");
      sizeCell.className = "details-size";
      sizeCell.textContent = formatSize(node.metadata?.size);
      grid.appendChild(sizeCell);

      element.appendChild(grid);
    }

    const fullPath = getReadablePath(node.id);
    if (fullPath) {
      element.title = fullPath;
    }
    return element;
  }

  function updateNavigationState() {
    backButton.disabled = uiState.history.index <= 0;
    forwardButton.disabled = uiState.history.index >= uiState.history.stack.length - 1;
    const parentId = parentsById[uiState.selectedFolderId];
    upButton.disabled = !parentId;
  }

  function updateStatusBar() {
    statusBar.innerHTML = "";
    const items = getVisibleItems();
    const parts = [
      i18n.t("explorer.status.items", { count: items.length }),
      i18n.t("explorer.status.selected", { count: uiState.selection.size }),
      i18n.t("explorer.status.freeSpace", { value: FREE_SPACE_DISPLAY }),
    ];
    if (uiState.searchQuery) {
      parts.splice(2, 0, i18n.t("explorer.status.filtered", { count: items.length }));
    }
    parts.forEach((text) => {
      const span = document.createElement("span");
      span.textContent = text;
      statusBar.appendChild(span);
    });
    if (transientMessage) {
      const span = document.createElement("span");
      span.textContent = transientMessage;
      statusBar.appendChild(span);
    }
  }

  function updatePathIndicator() {
    const readable = getReadablePath(uiState.selectedFolderId);
    pathElement.textContent = i18n.t("explorer.path.label", { path: readable || "" });
  }

  function updateToggleIndicators() {
    viewToggleButton.dataset.mode =
      uiState.viewMode === VIEW_MODE_DETAILS ? VIEW_MODE_DETAILS : VIEW_MODE_ICONS;
    sortDirectionButton.dataset.direction = uiState.sort.direction;
    sortSelect.value = uiState.sort.key;
    searchInput.value = uiState.searchQuery;
  }

  function getVisibleItems() {
    const selectedFolder = getNode(uiState.selectedFolderId);
    if (!selectedFolder) return [];
    let items = [];
    if (uiState.searchQuery) {
      const matches = searchNodes(
        fsSnapshot.nodesById,
        uiState.selectedFolderId,
        uiState.searchQuery,
        resolveName,
      );
      items = matches.map((id) => getNode(id)).filter((node) => node && !node.deleted);
    } else {
      items = (selectedFolder.children || [])
        .map((childId) => getNode(childId))
        .filter((node) => node && !node.deleted);
    }
    return sortNodes(items, uiState.sort, resolveName);
  }

  function resolveName(node) {
    if (!node) return "";
    if (node.nameKey) {
      return i18n.t(node.nameKey);
    }
    return node.name || node.id;
  }

  function formatType(type) {
    switch (type) {
      case "folder":
        return i18n.t("explorer.type.folder");
      case "text":
        return i18n.t("explorer.type.text");
      case "image":
        return i18n.t("explorer.type.image");
      case "pdf":
        return i18n.t("explorer.type.pdf");
      case "link":
        return i18n.t("explorer.type.link");
      default:
        return i18n.t("explorer.type.other");
    }
  }

  function formatModifiedDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    const locale = i18n.getLocale() === "ru" ? "ru-RU" : "en-US";
    return date.toLocaleString(locale, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function formatSize(size) {
    if (!size || size <= 0) return "—";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = size;
    let unitIndex = 0;
    while (value >= 1024 && unitIndex < units.length - 1) {
      value /= 1024;
      unitIndex += 1;
    }
    const formatted = value % 1 === 0 ? value : value.toFixed(1);
    return `${formatted} ${units[unitIndex]}`;
  }

  function createHighlightedLabel(text, query) {
    const fragment = document.createDocumentFragment();
    if (!query) {
      fragment.appendChild(document.createTextNode(text));
      return fragment;
    }
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const matcher = new RegExp(escaped, "gi");
    let lastIndex = 0;
    let match;
    while ((match = matcher.exec(text))) {
      const start = match.index;
      if (start > lastIndex) {
        fragment.appendChild(document.createTextNode(text.slice(lastIndex, start)));
      }
      const span = document.createElement("span");
      span.className = "text-highlight";
      span.textContent = text.slice(start, matcher.lastIndex);
      fragment.appendChild(span);
      lastIndex = matcher.lastIndex;
    }
    if (lastIndex < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
    return fragment;
  }

  function getNode(id) {
    return fsSnapshot.nodesById[id] || null;
  }

  function getFolderChildren(folderId) {
    const node = getNode(folderId);
    if (!node || node.type !== "folder" || !Array.isArray(node.children)) {
      return [];
    }
    return node.children.filter((childId) => {
      const child = getNode(childId);
      return child && !child.deleted && child.type === "folder";
    });
  }

  function getFolderPath(nodeId) {
    const path = [];
    let current = nodeId;
    while (current) {
      path.unshift(current);
      current = parentsById[current];
    }
    return path;
  }

  function getReadablePath(nodeId) {
    const ids = getFolderPath(nodeId);
    const names = ids.map((id) => resolveName(getNode(id)));
    return names.join(" \\ ");
  }

  function navigateToFolder(folderId, options = {}) {
    hideContextMenu();
    const node = getNode(folderId);
    if (!node || node.type !== "folder" || node.deleted) {
      return;
    }
    const { recordHistory = true, preserveSelection = false } = options;
    uiState.selectedFolderId = node.id;
    if (!preserveSelection) {
      uiState.selection.clear();
    }
    expandPath(node.id);
    if (recordHistory) {
      uiState.history = pushHistory(uiState.history, node.id, HISTORY_LIMIT);
    }
    renderAll();
    syncStores();
  }

  function expandPath(folderId) {
    let current = folderId;
    while (current) {
      uiState.expanded.add(current);
      current = parentsById[current];
    }
  }

  function toggleFolder(nodeId) {
    if (uiState.expanded.has(nodeId)) {
      if (nodeId !== fsSnapshot.rootId) {
        uiState.expanded.delete(nodeId);
      }
    } else {
      uiState.expanded.add(nodeId);
    }
    renderTree();
    syncStores();
  }

  function showContextMenu(nodeId, clientX, clientY) {
    contextMenu.dataset.nodeId = nodeId;
    contextMenu.classList.remove("hidden");
    const menuRect = contextMenu.getBoundingClientRect();
    const width = menuRect.width || 180;
    const height = menuRect.height || 160;
    const maxX = window.innerWidth - width - 8;
    const maxY = window.innerHeight - height - 8;
    contextMenu.style.left = `${Math.max(8, Math.min(clientX, maxX))}px`;
    contextMenu.style.top = `${Math.max(8, Math.min(clientY, maxY))}px`;
  }

  function showTransientStatus(message, duration = 2600) {
    window.clearTimeout(transientTimer);
    transientMessage = message;
    updateStatusBar();
    transientTimer = window.setTimeout(() => {
      transientMessage = null;
      updateStatusBar();
    }, duration);
  }

  function isDialogOpen() {
    return Boolean(dialogState);
  }

  function openRenameDialog(nodeId) {
    if (isDialogOpen()) return;
    const node = getNode(nodeId);
    if (!node || node.id === fsSnapshot.rootId) {
      return;
    }
    hideContextMenu();
    dialogState = { type: "rename", nodeId };
    dialogBody.innerHTML = "";

    const inputId = "explorer-rename-input";
    const label = document.createElement("label");
    label.className = "visually-hidden";
    label.setAttribute("for", inputId);

    dialogInput = document.createElement("input");
    dialogInput.type = "text";
    dialogInput.id = inputId;
    dialogInput.className = "explorer-dialog-input";
    dialogInput.value = resolveName(node);
    dialogInput.addEventListener("input", handleDialogInputChange);

    dialogBody.append(label, dialogInput);
    dialogConfirmButton.disabled = !dialogInput.value.trim();

    dialogElement.classList.remove("hidden");
    dialogElement.setAttribute("aria-hidden", "false");
    refreshDialogLocale();
    requestAnimationFrame(() => {
      dialogInput?.focus();
      dialogInput?.select();
    });
  }

  function openDeleteDialog(nodeId) {
    if (isDialogOpen()) return;
    const node = getNode(nodeId);
    if (!node || node.id === fsSnapshot.rootId) {
      return;
    }
    hideContextMenu();
    dialogState = { type: "delete", nodeId };
    dialogBody.innerHTML = "";
    dialogInput = null;
    const message = document.createElement("p");
    message.className = "explorer-dialog-message";
    message.dataset.role = "message";
    dialogBody.appendChild(message);
    dialogConfirmButton.disabled = false;

    dialogElement.classList.remove("hidden");
    dialogElement.setAttribute("aria-hidden", "false");
    refreshDialogLocale();
    requestAnimationFrame(() => {
      dialogConfirmButton.focus();
    });
  }

  function closeDialog() {
    if (!dialogState) return;
    if (dialogInput) {
      dialogInput.removeEventListener("input", handleDialogInputChange);
    }
    dialogInput = null;
    dialogState = null;
    dialogElement.classList.add("hidden");
    dialogElement.setAttribute("aria-hidden", "true");
  }

  function refreshDialogLocale() {
    if (!dialogState) return;
    const node = getNode(dialogState.nodeId);
    const name = node ? resolveName(node) : "";

    if (dialogState.type === "rename") {
      dialogTitle.textContent = i18n.t("explorer.rename.dialogTitle", { name });
      dialogCancelButton.textContent = i18n.t("explorer.rename.cancelButton");
      dialogConfirmButton.textContent = i18n.t("explorer.rename.confirmButton");
      if (dialogInput) {
        const placeholder = i18n.t("explorer.rename.placeholder");
        dialogInput.placeholder = placeholder;
        const label = dialogBody.querySelector("label");
        if (label) {
          label.textContent = placeholder;
        }
      }
    } else if (dialogState.type === "delete") {
      dialogTitle.textContent = i18n.t("explorer.delete.dialogTitle", { name });
      dialogCancelButton.textContent = i18n.t("explorer.delete.cancelButton");
      dialogConfirmButton.textContent = i18n.t("explorer.delete.confirmButton");
      const message = dialogBody.querySelector(".explorer-dialog-message");
      if (message) {
        message.textContent = i18n.t("explorer.delete.message");
      }
    }
  }

  function handleDialogConfirm() {
    if (!dialogState) return;
    if (dialogState.type === "rename") {
      const value = dialogInput ? dialogInput.value : "";
      const success = renameNodeExternal(dialogState.nodeId, value);
      if (success) {
        closeDialog();
      } else if (dialogInput) {
        dialogInput.focus();
        dialogInput.select();
      }
      return;
    }
    if (dialogState.type === "delete") {
      const success = deleteNodeFromFs(dialogState.nodeId);
      if (success) {
        closeDialog();
      }
    }
  }

  function handleDialogCancel(event) {
    event?.preventDefault();
    if (!dialogState) return;
    closeDialog();
  }

  function handleDialogOverlayClick(event) {
    if (event.target === dialogElement) {
      closeDialog();
    }
  }

  function handleDialogInputChange() {
    if (!dialogInput) return;
    dialogConfirmButton.disabled = !dialogInput.value.trim();
  }

  function syncStores() {
    internalStore.setState(() => ({
      fs: fsSnapshot,
      ui: serializeUiSnapshot(uiState),
    }));
    store.setState((current) => ({
      ...current,
      explorer: {
        selectedFolderId: uiState.selectedFolderId,
        viewMode: uiState.viewMode,
        sort: { ...uiState.sort },
        selection: Array.from(uiState.selection),
        history: {
          stack: [...uiState.history.stack],
          index: uiState.history.index,
        },
        searchQuery: uiState.searchQuery,
      },
    }));
  }

  function handleBackNavigation() {
    if (isDialogOpen()) return;
    if (uiState.history.index <= 0) return;
    uiState.history.index -= 1;
    const target = uiState.history.stack[uiState.history.index];
    navigateToFolder(target, { recordHistory: false, preserveSelection: false });
  }

  function handleForwardNavigation() {
    if (isDialogOpen()) return;
    if (uiState.history.index >= uiState.history.stack.length - 1) return;
    uiState.history.index += 1;
    const target = uiState.history.stack[uiState.history.index];
    navigateToFolder(target, { recordHistory: false, preserveSelection: false });
  }

  function handleUpNavigation() {
    if (isDialogOpen()) return;
    const parentId = parentsById[uiState.selectedFolderId];
    if (!parentId) return;
    navigateToFolder(parentId, { preserveSelection: false });
  }

  function handleSortChange(event) {
    if (isDialogOpen()) return;
    const { value } = event.target;
    if (!SORT_KEYS.includes(value)) {
      return;
    }
    uiState.sort.key = value;
    renderList();
    updateStatusBar();
    updateToggleIndicators();
    syncStores();
  }

  function toggleSortDirection() {
    if (isDialogOpen()) return;
    uiState.sort.direction = uiState.sort.direction === "asc" ? "desc" : "asc";
    renderList();
    updateStatusBar();
    updateToggleIndicators();
    syncStores();
  }

  function toggleViewMode() {
    if (isDialogOpen()) return;
    uiState.viewMode = uiState.viewMode === VIEW_MODE_ICONS ? VIEW_MODE_DETAILS : VIEW_MODE_ICONS;
    renderList();
    updateToggleIndicators();
    syncStores();
  }

  function handleSearchInput(event) {
    if (isDialogOpen()) {
      event.target.value = uiState.searchQuery;
      return;
    }
    uiState.searchQuery = (event.target.value || "").trim();
    renderList();
    updateStatusBar();
    updateToggleIndicators();
    syncStores();
  }

  function handleTreeClick(event) {
    if (isDialogOpen()) return;
    const nodeElement = event.target.closest(".explorer-tree-node");
    if (!nodeElement) return;
    const nodeId = nodeElement.dataset.nodeId;
    if (!nodeId) return;
    if (event.target.classList.contains("explorer-tree-toggle")) {
      toggleFolder(nodeId);
      return;
    }
    navigateToFolder(nodeId, { preserveSelection: false });
  }

  function handleBreadcrumbClick(event) {
    if (isDialogOpen()) return;
    const button = event.target.closest("button[data-node-id]");
    if (!button) return;
    const nodeId = button.dataset.nodeId;
    if (!nodeId) return;
    navigateToFolder(nodeId, { preserveSelection: false });
  }

  function handleTreeDoubleClick(event) {
    if (isDialogOpen()) return;
    const nodeElement = event.target.closest(".explorer-tree-node");
    if (!nodeElement) return;
    const nodeId = nodeElement.dataset.nodeId;
    if (!nodeId) return;
    navigateToFolder(nodeId, { preserveSelection: false });
  }

  function handleListClick(event) {
    if (isDialogOpen()) return;
    const item = event.target.closest(".explorer-item");
    if (!item) {
      uiState.selection.clear();
      renderList();
      updateStatusBar();
      syncStores();
      return;
    }
    const nodeId = item.dataset.nodeId;
    if (!nodeId) return;
    const isToggle = event.ctrlKey || event.metaKey;
    if (isToggle) {
      if (uiState.selection.has(nodeId)) {
        uiState.selection.delete(nodeId);
      } else {
        uiState.selection.add(nodeId);
      }
    } else {
      uiState.selection.clear();
      uiState.selection.add(nodeId);
    }
    renderList();
    updateStatusBar();
    syncStores();
  }

  function handleListDoubleClick(event) {
    if (isDialogOpen()) return;
    const item = event.target.closest(".explorer-item");
    if (!item) return;
    const nodeId = item.dataset.nodeId;
    if (!nodeId) return;
    openNode(nodeId);
  }
  function handleListContextMenu(event) {
    if (isDialogOpen()) {
      event.preventDefault();
      return;
    }
    const item = event.target.closest(".explorer-item");
    if (!item) {
      hideContextMenu();
      return;
    }
    event.preventDefault();
    const nodeId = item.dataset.nodeId;
    if (!nodeId) return;
    if (!uiState.selection.has(nodeId)) {
      uiState.selection.clear();
      uiState.selection.add(nodeId);
      renderList();
      updateStatusBar();
    }
    showContextMenu(nodeId, event.clientX, event.clientY);
  }

  function handleDocumentClick(event) {
    if (!dialogElement.classList.contains("hidden") && dialogElement.contains(event.target)) {
      return;
    }
    if (!contextMenu.contains(event.target)) {
      hideContextMenu();
    }
  }

  function handleDocumentContextMenu(event) {
    if (!dialogElement.classList.contains("hidden") && dialogElement.contains(event.target)) {
      event.preventDefault();
      return;
    }
    if (!windowElement.contains(event.target)) {
      hideContextMenu();
    }
  }
  function handleDocumentKeydown(event) {
    if (dialogState) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDialog();
      } else if (event.key === "Enter" && dialogState.type === "rename") {
        event.preventDefault();
        handleDialogConfirm();
      }
      return;
    }

    if (event.key === "Escape") {
      hideContextMenu();
      closePreview();
      return;
    }

    if (event.key === "Delete" && uiState.selection.size > 0) {
      event.preventDefault();
      const targetId = uiState.selection.values().next().value;
      if (targetId) {
        openDeleteDialog(targetId);
      }
      return;
    }

    if (event.key === "F2" && uiState.selection.size === 1) {
      event.preventDefault();
      const targetId = uiState.selection.values().next().value;
      if (targetId) {
        openRenameDialog(targetId);
      }
    }
  }
  function handleContextMenuClick(event) {
    if (isDialogOpen()) return;
    const button = event.target.closest("button");
    if (!button) return;
    const action = button.dataset.action;
    const nodeId = contextMenu.dataset.nodeId;
    hideContextMenu();
    if (action && nodeId) {
      handleContextMenuAction(action, nodeId);
    }
  }

  function handleContextMenuAction(action, nodeId) {
    switch (action) {
      case "open":
        openNode(nodeId);
        break;
      case "rename":
        openRenameDialog(nodeId);
        break;
      case "delete":
        openDeleteDialog(nodeId);
        break;
      case "properties":
        showProperties(nodeId);
        break;
      default:
        break;
    }
  }

  function hideContextMenu() {
    contextMenu.classList.add("hidden");
    delete contextMenu.dataset.nodeId;
  }

  function openNode(nodeId) {
    const node = getNode(nodeId);
    if (!node || node.deleted) {
      showTransientStatus(i18n.t("explorer.error.open"));
      return;
    }
    if (node.type === "folder") {
      navigateToFolder(node.id, { preserveSelection: true });
      return;
    }

    switch (node.type) {
      case "text":
        openTextNode(node);
        break;
      case "link":
        openLink(node);
        break;
      case "image":
      case "pdf":
      case "other":
      default:
        showPreview(node);
        break;
    }
  }

  function openTextNode(node) {
    const content = node.metadata?.content ?? "";
    bus.emit("notepad:openExternalFile", {
      id: node.id,
      name: resolveName(node),
      content,
      readOnly: true,
    });
  }

  function openLink(node) {
    const url = node.metadata?.url;
    if (!url) {
      showTransientStatus(i18n.t("explorer.error.open"));
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function showPreview(node) {
    if (!node) return;
    previewTitle.textContent = resolveName(node);
    previewBody.innerHTML = "";

    if (node.type === "image" && node.metadata?.preview) {
      const image = document.createElement("img");
      image.src = node.metadata.preview;
      image.alt = resolveName(node);
      previewBody.appendChild(image);
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "preview-placeholder";
      placeholder.textContent = i18n.t("explorer.preview.unavailable");
      previewBody.appendChild(placeholder);
    }

    const meta = document.createElement("div");
    meta.className = "meta";
    meta.innerHTML = [
      i18n.t("explorer.preview.meta.type", { value: formatType(node.type) }),
      i18n.t("explorer.preview.meta.size", { value: formatSize(node.metadata?.size) }),
      i18n.t("explorer.preview.meta.modified", { value: formatModifiedDate(node.metadata?.modified) }),
    ].join("<br />");
    previewBody.appendChild(meta);

    previewModal.classList.remove("hidden");
    previewModal.setAttribute("aria-hidden", "false");
  }

  function renameNodeExternal(nodeId, name) {
    const result = fileSystem.renameNode(nodeId, name);
    if (!result || !result.success) {
      switch (result?.reason) {
        case "empty":
          showTransientStatus(i18n.t("explorer.rename.empty"));
          break;
        case "conflict":
          showTransientStatus(i18n.t("explorer.rename.conflict"));
          break;
        case "notFound":
        case "locked":
          showTransientStatus(i18n.t("explorer.error.open"));
          break;
        default:
          break;
      }
      return false;
    }
    if (result.changed) {
      showTransientStatus(i18n.t("explorer.rename.success"));
    }
    return true;
  }

  function deleteNodeFromFs(nodeId) {
    const result = fileSystem.deleteNode(nodeId);
    if (!result || !result.success) {
      if (result?.reason === "locked" || result?.reason === "notFound") {
        showTransientStatus(i18n.t("explorer.error.open"));
      }
      return false;
    }
    showTransientStatus(i18n.t("explorer.delete.success"));
    return true;
  }

  function showProperties(nodeId) {
    const node = getNode(nodeId);
    if (!node) return;
    previewTitle.textContent = `${resolveName(node)} — ${i18n.t("explorer.context.properties")}`;
    previewBody.innerHTML = "";
    const info = document.createElement("div");
    info.className = "meta";
    info.innerHTML = [
      i18n.t("explorer.preview.meta.type", { value: formatType(node.type) }),
      i18n.t("explorer.preview.meta.size", { value: formatSize(node.metadata?.size) }),
      i18n.t("explorer.preview.meta.modified", { value: formatModifiedDate(node.metadata?.modified) }),
      i18n.t("explorer.path.label", { path: getReadablePath(node.id) }),
    ].join("<br />");
    previewBody.appendChild(info);
    previewModal.classList.remove("hidden");
    previewModal.setAttribute("aria-hidden", "false");
  }
  function closePreview() {
    previewModal.classList.add("hidden");
    previewModal.setAttribute("aria-hidden", "true");
  }
}

function createInitialUiState(rootId) {
  return {
    selectedFolderId: rootId,
    expanded: new Set([rootId]),
    viewMode: VIEW_MODE_DETAILS,
    sort: { key: "name", direction: "asc" },
    selection: new Set(),
    history: {
      stack: [rootId],
      index: 0,
    },
    searchQuery: "",
  };
}

function createContextMenuElement() {
  const menu = document.createElement("div");
  menu.className = "explorer-context-menu hidden";
  [
    { action: "open" },
    { action: "rename" },
    { action: "delete" },
    { action: "properties" },
  ].forEach(({ action }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.action = action;
    menu.appendChild(button);
  });
  menu.addEventListener("contextmenu", (event) => event.preventDefault());
  return menu;
}
