import { createEventBus } from "./infrastructure/eventBus.js";
import { createStateStore } from "./infrastructure/stateStore.js";
import { createStorageService } from "./infrastructure/storageService.js";
import { createI18n } from "./infrastructure/i18n.js";
import { createCacheService } from "./services/cacheService.js";
import { createWallpaperService } from "./services/wallpaperService.js";
import { createWindowManager } from "./core/windows/windowManager.js";
import { createTaskbarController } from "./core/taskbar/taskbarController.js";
import { createStartMenuController } from "./core/start-menu/startMenuController.js";
import { createDesktopController } from "./core/desktop/desktopController.js";
import { ICON_DEFINITIONS, DESKTOP_WALLPAPERS } from "./core/desktop/config.js";
import { createFileSystem } from "./core/filesystem/fileSystemService.mjs";
import { createNotepadApp } from "./apps/notepad/notepadApp.js";
import { createExplorerApp } from "./apps/explorer/explorerApp.js";
import { createScpViewerApp } from "./apps/scp-viewer/scpViewerApp.js";
import { createPowerManager } from "./system/powerManager.js";

const CACHE_NAMESPACE = "scp-cache";
const CACHE_TTL_MS = 10 * 60 * 1000;

function bootstrap() {
  const bus = createEventBus();
  const store = createStateStore({});
  const storage = createStorageService({ namespace: "scpDesktop" });
  const i18n = createI18n({ locale: detectLocale() });
  const cache = createCacheService(storage, { namespace: CACHE_NAMESPACE, ttl: CACHE_TTL_MS });
  const wallpaperService = createWallpaperService({ storage, wallpapers: DESKTOP_WALLPAPERS });
  const fileSystem = createFileSystem({ bus, store });

  const windowManager = createWindowManager({ bus, store });
  const desktop = createDesktopController({
    bus,
    store,
    i18n,
    wallpaperService,
    iconDefinitions: ICON_DEFINITIONS,
  });
  createTaskbarController({ bus, windowManager, i18n });
  createStartMenuController({ bus });
  createPowerManager({ bus, windowManager, store, i18n });
  createExplorerApp({ bus, store, windowManager, i18n, fileSystem });
  createNotepadApp({ bus, store, windowManager, storage, desktop, i18n });
  createScpViewerApp({ bus, store, windowManager, cache, i18n });

  if (typeof window !== "undefined") {
    const isDevelopment = typeof process !== "undefined" && process.env?.NODE_ENV !== "production";
    if (isDevelopment) {
      window.__SCP_DESKTOP__ = { bus, store, windowManager, i18n, fileSystem };
    }
  }
}

function detectLocale() {
  const language = navigator.language || navigator.userLanguage || "ru";
  return language.startsWith("ru") ? "ru" : "en";
}

bootstrap();
