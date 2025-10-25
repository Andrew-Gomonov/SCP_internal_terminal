import { clamp } from "../../utils/dom.js";

const STORAGE_KEY = "scpDesktop.notepad.v2";
const AUTOSAVE_DELAY_MS = 1500;

export function createNotepadApp({
  bus,
  store,
  windowManager,
  storage,
  desktop,
  i18n,
}) {
  const windowElement = document.getElementById("notepad-window");
  const header = document.getElementById("notepad-window-header");
  const resizer = document.getElementById("notepad-window-resizer");
  const newButton = document.getElementById("notepad-new-file");
  const saveButton = document.getElementById("notepad-save-file");
  const renameButton = document.getElementById("notepad-rename-file");
  const deleteButton = document.getElementById("notepad-delete-file");
  const filesList = document.getElementById("notepad-files");
  const editor = document.getElementById("notepad-editor");
  const statusElement = document.getElementById("notepad-status");
  const searchInput = document.getElementById("notepad-search");
  const counterElement = document.getElementById("notepad-counter");

  if (
    !windowElement ||
    !header ||
    !resizer ||
    !newButton ||
    !saveButton ||
    !renameButton ||
    !deleteButton ||
    !filesList ||
    !editor ||
    !statusElement ||
    !searchInput ||
    !counterElement
  ) {
    throw new Error("Notepad DOM structure is incomplete.");
  }

  const windowId = "notepad";
  const notepadState = {
    files: [],
    selectedFileId: null,
    searchQuery: "",
    externalSession: null,
  };
  let fileCounter = 1;
  let autosaveTimer = null;
  let statusResetTimer = null;
  let isRestoringState = false;

  const subscriptions = [];

  windowManager.registerWindow(windowId, {
    element: windowElement,
    header,
    resizer,
    defaultBounds: { width: 560, height: 420, left: 280, top: 120 },
    taskbar: {
      label: i18n.t("app.notepad.label"),
      iconClass: "taskbar-icon-notepad",
    },
  });

  initialize();

  return {
    destroy,
    createFile: createNotepadFile,
  };

  function initialize() {
    attachEventHandlers();
    restoreState();
    refreshFileList();
    updateControlsState();
    updateMetrics();
    setStatus(getDefaultStatus());
    subscriptions.push(
      bus.on("app:launch", ({ appId }) => {
        if (appId === windowId) {
          launch();
        }
      }),
      bus.on("desktop:icon-open", ({ iconId }) => {
        if (iconId === windowId) {
          launch();
        }
      }),
      bus.on("desktop:action", ({ type, position }) => {
        if (type === "create-text") {
          createTextFile(position);
        }
      }),
      bus.on("desktop:file-open", ({ fileId }) => {
        if (findFile(fileId)) {
          openFile(fileId);
        }
      }),
      bus.on("desktop:file-rename", ({ fileId, name }) => {
        renameFile(fileId, name);
      }),
      bus.on("desktop:file-delete", ({ fileId }) => {
        deleteFile(fileId);
      }),
      bus.on("desktop:file-position-changed", ({ fileId, position }) => {
        updateFilePosition(fileId, position);
      }),
      bus.on("notepad:openExternalFile", (payload) => {
        if (payload && typeof payload === "object") {
          openExternalFile(payload);
        }
      }),
      i18n.onLocaleChange(() => handleLocaleChange()),
    );
    document.addEventListener("keydown", handleGlobalShortcuts);
    if (typeof window !== "undefined") {
      window.addEventListener("beforeunload", handleBeforeUnload);
    }
  }

  function destroy() {
    subscriptions.forEach((unsubscribe) => unsubscribe && unsubscribe());
    document.removeEventListener("keydown", handleGlobalShortcuts);
    clearTimeout(autosaveTimer);
    clearTimeout(statusResetTimer);
    if (typeof window !== "undefined") {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    }
  }

  function attachEventHandlers() {
    newButton.addEventListener("click", () => {
      launch();
      createNewFile();
    });
    saveButton.addEventListener("click", () => saveCurrentFile());
    renameButton.addEventListener("click", () => {
      const file = getCurrentFile();
      if (file) {
        desktop.showRenameForFile(file.id, file.name);
      }
    });
    deleteButton.addEventListener("click", handleDeleteRequest);
    searchInput.addEventListener("input", handleSearchInput);
    filesList.addEventListener("click", handleFilesListClick);
    filesList.addEventListener("dblclick", handleFilesListDoubleClick);
    editor.addEventListener("input", handleEditorInput);
    editor.addEventListener("blur", () => autoSaveCurrentFile());
  }

  function handleLocaleChange() {
    refreshFileList();
    updateMetrics();
    setStatus(getDefaultStatus());
  }

  function restoreState() {
    const stored = storage?.get(STORAGE_KEY, null);
    if (!stored || !Array.isArray(stored.files)) {
      return;
    }
    isRestoringState = true;
    notepadState.files = stored.files
      .map((raw) => hydrateFile(raw))
      .filter(Boolean);
    notepadState.selectedFileId =
      stored.selectedFileId && findFile(stored.selectedFileId)
        ? stored.selectedFileId
        : notepadState.files[0]?.id || null;
    notepadState.files.forEach((file) => {
      if (file.position) {
        desktop.createFileIcon(file, { position: file.position });
      }
    });
    fileCounter = Math.max(
      notepadState.files.length + 1,
      stored.fileCounter || notepadState.files.length + 1,
    );
    isRestoringState = false;
    syncStore();
  }

  function persistState() {
    if (!storage) return;
    if (isRestoringState) return;
    const payload = {
      files: notepadState.files.map(serializeFile),
      selectedFileId: notepadState.selectedFileId,
      fileCounter,
    };
    storage.set(STORAGE_KEY, payload);
  }

  function hydrateFile(raw) {
    if (!raw || typeof raw !== "object") {
      return null;
    }
    const now = Date.now();
    const id =
      typeof raw.id === "string" && raw.id
        ? raw.id
        : `text-${now}-${Math.random().toString(16).slice(2, 8)}`;
    const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : untitledName();
    const content = typeof raw.content === "string" ? raw.content : "";
    const createdAt =
      typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) ? raw.createdAt : now;
    const updatedAt =
      typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;
    const position =
      raw.position &&
      typeof raw.position.x === "number" &&
      Number.isFinite(raw.position.x) &&
      typeof raw.position.y === "number" &&
      Number.isFinite(raw.position.y)
        ? {
            x: clamp(Math.round(raw.position.x), 0, Number.MAX_SAFE_INTEGER),
            y: clamp(Math.round(raw.position.y), 0, Number.MAX_SAFE_INTEGER),
          }
        : null;
    const isDirty = Boolean(raw.isDirty);
    return { id, name, content, createdAt, updatedAt, position, isDirty };
  }

  function serializeFile(file) {
    return {
      id: file.id,
      name: file.name,
      content: file.content,
      createdAt: file.createdAt,
      updatedAt: file.updatedAt,
      position: file.position,
      isDirty: file.isDirty,
    };
  }

  function syncStore() {
    store.setState((current) => ({
      ...current,
      notepad: {
        files: notepadState.files.map((file) => ({
          id: file.id,
          name: file.name,
          position: file.position,
          updatedAt: file.updatedAt,
          isDirty: file.isDirty,
        })),
        selectedFileId: notepadState.selectedFileId,
        searchQuery: notepadState.searchQuery,
        externalSession: notepadState.externalSession
          ? {
              id: notepadState.externalSession.id,
              name: notepadState.externalSession.name,
              readOnly: Boolean(notepadState.externalSession.readOnly),
            }
          : null,
      },
    }));
  }

  function launch() {
    windowManager.open(windowId);
    if (notepadState.files.length === 0) {
      const file = createNewFile();
      if (file) {
        editor.focus();
      }
      return;
    }
    const targetId = notepadState.selectedFileId || notepadState.files[0]?.id;
    if (targetId) {
      openFile(targetId, { skipAutosave: true, deferWindow: true });
    }
  }

  function createNewFile() {
    clearExternalSession();
    autoSaveCurrentFile();
    const file = createNotepadFile();
    notepadState.selectedFileId = file.id;
    refreshFileList();
    openFile(file.id, { skipAutosave: true, silent: true });
    setStatus(i18n.t("notepad.status.newFile"), { tone: "info", temporary: 2400 });
    updateControlsState();
    syncStore();
    return file;
  }

  function createTextFile(position) {
    const desktopPosition = position || desktop.findAvailablePosition();
    const file = createNotepadFile({ position: desktopPosition });
    desktop.createFileIcon(file, { position: desktopPosition });
    notepadState.selectedFileId = file.id;
    refreshFileList();
    openFile(file.id, { skipAutosave: true, silent: true });
    windowManager.open(windowId);
    setStatus(i18n.t("notepad.status.newFile"), { tone: "info", temporary: 2400 });
    syncStore();
    editor.focus();
    return file;
  }

  function createNotepadFile(initial = {}) {
    const now = Date.now();
    const id =
      typeof initial.id === "string" && initial.id
        ? initial.id
        : `text-${now}-${Math.random().toString(16).slice(2, 10)}`;
    const baseName = initial.name?.trim() || defaultFileName();
    const name = makeUniqueFileName(baseName, id);
    const position =
      initial.position &&
      typeof initial.position.x === "number" &&
      Number.isFinite(initial.position.x) &&
      typeof initial.position.y === "number" &&
      Number.isFinite(initial.position.y)
        ? {
            x: Math.max(0, Math.round(initial.position.x)),
            y: Math.max(0, Math.round(initial.position.y)),
          }
        : null;
    const file = {
      id,
      name,
      content: typeof initial.content === "string" ? initial.content : "",
      createdAt:
        typeof initial.createdAt === "number" && Number.isFinite(initial.createdAt)
          ? initial.createdAt
          : now,
      updatedAt:
        typeof initial.updatedAt === "number" && Number.isFinite(initial.updatedAt)
          ? initial.updatedAt
          : now,
      position,
      isDirty: Boolean(initial.isDirty),
    };
    notepadState.files.push(file);
    persistState();
    return file;
  }

  function openExternalFile(payload) {
    const resolvedId = typeof payload.id === "string" && payload.id
      ? payload.id
      : `external-${Date.now()}`;
  const resolvedName = typeof payload.name === "string" && payload.name.trim()
    ? payload.name.trim()
    : untitledName();
  const resolvedContent = typeof payload.content === "string" ? payload.content : "";
  const isReadOnly = payload.readOnly !== false;

  clearExternalSession();
  autoSaveCurrentFile();
  notepadState.externalSession = {
    id: resolvedId,
      name: resolvedName,
      content: resolvedContent,
      readOnly: isReadOnly,
    };
    notepadState.selectedFileId = null;
    clearTimeout(autosaveTimer);
    if (editor) {
      editor.value = resolvedContent;
      if (isReadOnly) {
        editor.setAttribute("readonly", "readonly");
      } else {
        editor.removeAttribute("readonly");
      }
    }
    refreshFileList();
    updateControlsState();
    updateMetrics();
    setStatus(i18n.t("notepad.status.externalReadOnly"), { tone: "info", temporary: 3200 });
    syncStore();
    windowManager.open(windowId);
  }

  function clearExternalSession() {
    if (!notepadState.externalSession) {
      editor?.removeAttribute("readonly");
      return;
    }
    notepadState.externalSession = null;
    editor?.removeAttribute("readonly");
  }

  function defaultFileName() {
    let candidate = i18n.t("notepad.defaultFileName", { index: fileCounter++ });
    while (notepadState.files.some((file) => file.name === candidate)) {
      candidate = i18n.t("notepad.defaultFileName", { index: fileCounter++ });
    }
    return candidate;
  }

  function makeUniqueFileName(baseName, excludeId) {
    const fallback = baseName || untitledName();
    const registry = new Set(
      notepadState.files.filter((file) => file.id !== excludeId).map((file) => file.name),
    );
    if (!registry.has(fallback)) {
      return fallback;
    }
    const base = fallback.replace(/\s+\(\d+\)$/u, "");
    let counter = 2;
    let candidate = `${base} (${counter})`;
    while (registry.has(candidate)) {
      counter += 1;
      candidate = `${base} (${counter})`;
    }
    return candidate;
  }

  function untitledName() {
    return i18n.t("notepad.untitled");
  }

  function findFile(fileId) {
    if (!fileId) return null;
    return notepadState.files.find((file) => file.id === fileId) || null;
  }

  function getCurrentFile() {
    return findFile(notepadState.selectedFileId);
  }

  function refreshFileList() {
    filesList.innerHTML = "";
    const query = (notepadState.searchQuery || "").trim().toLowerCase();
    const visibleFiles = notepadState.files.filter((file) =>
      query ? file.name.toLowerCase().includes(query) : true,
    );
    if (!visibleFiles.length) {
      const emptyItem = document.createElement("li");
      emptyItem.className = "empty";
      emptyItem.textContent = notepadState.files.length
        ? i18n.t("notepad.empty.noResults")
        : i18n.t("notepad.empty.noFiles");
      filesList.appendChild(emptyItem);
      return;
    }
    visibleFiles.forEach((file) => {
      const item = document.createElement("li");
      item.dataset.fileId = file.id;
      if (file.id === notepadState.selectedFileId) {
        item.classList.add("selected");
      }
      if (file.isDirty) {
        item.classList.add("dirty");
      }
      const nameSpan = document.createElement("span");
      nameSpan.className = "file-name";
      nameSpan.textContent = file.name;
      const metaSpan = document.createElement("span");
      metaSpan.className = "file-meta";
      const timestamp = formatTimestamp(file.updatedAt);
      const metaText = file.isDirty ? i18n.t("notepad.meta.draft") : timestamp || "—";
      metaSpan.textContent = metaText;
      item.title = `${file.name} — ${metaText}`;
      item.append(nameSpan, metaSpan);
      filesList.appendChild(item);
    });
  }

  function updateControlsState() {
    const file = getCurrentFile();
    const hasFile = Boolean(file);
    const isDirty = Boolean(file?.isDirty);
    toggleButton(renameButton, hasFile);
    toggleButton(deleteButton, hasFile);
    toggleButton(saveButton, hasFile && isDirty);
  }

  function toggleButton(button, enabled) {
    if (!button) return;
    if (enabled) {
      button.removeAttribute("disabled");
    } else {
      button.setAttribute("disabled", "disabled");
    }
  }

  function openFile(fileId, options = {}) {
    if (!fileId) return;
    const { deferWindow = false, skipAutosave = false, silent = false } = options;
    if (!skipAutosave) {
      autoSaveCurrentFile();
    }
    clearExternalSession();
    const file = findFile(fileId);
    if (!file) return;
    notepadState.selectedFileId = fileId;
    clearTimeout(autosaveTimer);
    if (editor) {
      editor.value = file.content || "";
    }
    updateMetrics();
    if (file.isDirty) {
      setStatus(i18n.t("notepad.status.unsaved"), { tone: "warn" });
    } else if (!silent) {
      setStatus(getDefaultStatus(), { tone: "neutral" });
    }
    refreshFileList();
    updateControlsState();
    persistState();
    syncStore();
    if (!deferWindow && !windowManager.getState(windowId)?.isOpen) {
      windowManager.open(windowId);
    }
  }

  function saveCurrentFile(options = {}) {
    const { silent = false, autosave = false, force = false } = options;
    const file = getCurrentFile();
    if (!file || !editor || notepadState.externalSession) return;
    if (!force && !file.isDirty) {
      if (!silent && !autosave) {
        setStatus(getDefaultStatus(), { tone: "neutral" });
      }
      return;
    }
    file.content = editor.value;
    file.updatedAt = Date.now();
    file.isDirty = false;
    clearTimeout(autosaveTimer);
    persistState();
    refreshFileList();
    updateControlsState();
    saveButton.setAttribute("disabled", "disabled");
    const tone = autosave ? "info" : "success";
    const message = autosave
      ? i18n.t("notepad.status.autosaved")
      : i18n.t("notepad.status.savedManual");
    setStatus(message, { tone, temporary: autosave ? 2200 : 3200 });
    syncStore();
  }

  function autoSaveCurrentFile() {
    if (notepadState.externalSession) {
      return;
    }
    const file = getCurrentFile();
    if (!file || !file.isDirty) {
      return;
    }
    saveCurrentFile({ autosave: true, silent: true });
  }

  function scheduleAutosave() {
    clearTimeout(autosaveTimer);
    autosaveTimer = window.setTimeout(() => {
      saveCurrentFile({ autosave: true, silent: true });
    }, AUTOSAVE_DELAY_MS);
  }

  function handleEditorInput() {
    if (notepadState.externalSession) {
      return;
    }
    const file = getCurrentFile();
    if (!file) return;
    file.isDirty = true;
    saveButton.removeAttribute("disabled");
    refreshFileList();
    updateControlsState();
    setStatus(i18n.t("notepad.status.unsaved"), { tone: "warn" });
    scheduleAutosave();
    updateMetrics();
    syncStore();
  }

  function handleSearchInput(event) {
    notepadState.searchQuery = event.target.value || "";
    refreshFileList();
    syncStore();
  }

  function handleFilesListClick(event) {
    const item = event.target.closest("li[data-file-id]");
    if (!item || item.classList.contains("empty")) {
      return;
    }
    const fileId = item.dataset.fileId;
    if (fileId) {
      openFile(fileId);
    }
  }

  function handleFilesListDoubleClick(event) {
    const item = event.target.closest("li[data-file-id]");
    if (!item || item.classList.contains("empty")) {
      return;
    }
    const fileId = item.dataset.fileId;
    if (fileId) {
      desktop.showRenameForFile(fileId, findFile(fileId)?.name);
    }
  }

  function handleDeleteRequest() {
    const file = getCurrentFile();
    if (!file) return;
    const confirmed = window.confirm(i18n.t("notepad.deleteConfirm", { name: file.name }));
    if (!confirmed) {
      return;
    }
    deleteFile(file.id);
    setStatus(i18n.t("notepad.status.deleted"), { tone: "info", temporary: 3000 });
  }

  function handleBeforeUnload(event) {
    if (notepadState.files.some((file) => file.isDirty)) {
      event.preventDefault();
      event.returnValue = "";
    }
  }

  function deleteFile(fileId) {
    const index = notepadState.files.findIndex((file) => file.id === fileId);
    if (index === -1) return;
    notepadState.files.splice(index, 1);
    desktop.removeFileIcon(fileId);
    if (notepadState.selectedFileId === fileId) {
      notepadState.selectedFileId = notepadState.files[0]?.id || null;
      if (notepadState.selectedFileId && windowManager.getState(windowId)?.isOpen) {
        openFile(notepadState.selectedFileId, { skipAutosave: true });
      } else if (!notepadState.selectedFileId) {
        editor.value = "";
        updateMetrics();
        clearTimeout(autosaveTimer);
        setStatus(getDefaultStatus(), { tone: "neutral" });
      }
    }
    persistState();
    refreshFileList();
    updateControlsState();
    syncStore();
  }

  function renameFile(fileId, newName) {
    const file = findFile(fileId);
    if (!file) return;
    const trimmed = (newName || "").trim();
    if (!trimmed) {
      setStatus(i18n.t("notepad.status.nameEmpty"), { tone: "warn", temporary: 2600 });
      return;
    }
    const previousName = file.name;
    const resolved = makeUniqueFileName(trimmed, fileId);
    if (resolved === previousName) {
      setStatus(i18n.t("notepad.status.nameUnchanged"), { tone: "info", temporary: 2200 });
      return;
    }
    file.name = resolved;
    file.updatedAt = Date.now();
    refreshFileList();
    updateControlsState();
    persistState();
    desktop.renameFileIcon(fileId, resolved);
    if (resolved !== trimmed) {
      setStatus(i18n.t("notepad.status.nameOccupied", { name: resolved }), {
        tone: "info",
        temporary: 3200,
      });
    } else {
      setStatus(i18n.t("notepad.status.nameUpdated"), { tone: "success", temporary: 2200 });
    }
    syncStore();
  }

  function updateFilePosition(fileId, position) {
    const file = findFile(fileId);
    if (!file || !position) {
      return;
    }
    file.position = {
      x: Math.round(position.x),
      y: Math.round(position.y),
    };
    persistState();
    syncStore();
  }

  function handleGlobalShortcuts(event) {
    const state = windowManager.getState(windowId);
    if (!state?.isOpen) {
      return;
    }
    const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
    const modKey = isMacLike() ? event.metaKey : event.ctrlKey;
    const activeElement = document.activeElement;
    const activeInsideNotepad = !!(windowElement && activeElement && windowElement.contains(activeElement));

    if (!activeInsideNotepad) {
      return;
    }

    if (modKey && key === "s") {
      event.preventDefault();
      saveCurrentFile();
      return;
    }
    if (modKey && key === "n") {
      event.preventDefault();
      const file = createNewFile();
      if (file) {
        editor.focus();
      }
      return;
    }
    if (event.key === "F2" && notepadState.selectedFileId) {
      event.preventDefault();
      desktop.showRenameForFile(notepadState.selectedFileId, getCurrentFile()?.name);
      return;
    }
    const deleteRequested =
      event.key === "Delete" || (isMacLike() && event.key === "Backspace" && event.metaKey);
    if (!modKey && deleteRequested) {
      event.preventDefault();
      handleDeleteRequest();
    }
  }

  function updateMetrics() {
    const text = editor.value || "";
    const characters = text.length;
    const words = text.trim() ? text.trim().split(/\s+/u).length : 0;
    const lines = text ? text.split(/\r\n|\r|\n/).length : 1;
    counterElement.textContent = i18n.t("notepad.metrics", {
      characters,
      words,
      lines,
    });
  }

  function formatTimestamp(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return "";
    }
    try {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) {
        return "";
      }
      const locale = i18n.getLocale() === "ru" ? "ru-RU" : "en-US";
      const now = new Date();
      const sameDay = date.toDateString() === now.toDateString();
      const options = sameDay
        ? { hour: "2-digit", minute: "2-digit" }
        : { day: "2-digit", month: "short" };
      return date.toLocaleString(locale, options);
    } catch (error) {
      return "";
    }
  }

  function setStatus(message, options = {}) {
    if (!statusElement) return;
    const { tone = "neutral", temporary = 0 } = options;
    statusElement.textContent = message;
    statusElement.dataset.tone = tone;
    if (statusResetTimer) {
      clearTimeout(statusResetTimer);
      statusResetTimer = null;
    }
    if (temporary > 0) {
      statusResetTimer = window.setTimeout(() => {
        setStatus(getDefaultStatus(), { tone: "neutral" });
      }, temporary);
    }
  }

  function getDefaultStatus() {
    return i18n.t("status.saved");
  }

  function isMacLike() {
    return /mac|ipad|iphone/i.test(
      (navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || "").toLowerCase(),
    );
  }

}
