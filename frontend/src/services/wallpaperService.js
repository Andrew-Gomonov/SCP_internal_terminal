const WALLPAPER_STORAGE_KEY = "scpDesktop.wallpaper";

export function createWallpaperService({ storage, wallpapers }) {
  if (!Array.isArray(wallpapers) || wallpapers.length === 0) {
    throw new Error("Wallpaper service requires at least one wallpaper definition.");
  }

  let currentIndex = 0;

  function apply(index, { persist = true } = {}) {
    if (typeof index !== "number" || Number.isNaN(index)) {
      return;
    }
    const normalized = ((index % wallpapers.length) + wallpapers.length) % wallpapers.length;
    currentIndex = normalized;
    const value = wallpapers[normalized];
    if (value && document?.body?.style) {
      document.body.style.setProperty("--desktop-background", value);
    }
    if (persist && storage) {
      try {
        storage.set(WALLPAPER_STORAGE_KEY, { index: normalized });
      } catch (error) {
        console.warn("Failed to persist wallpaper selection", error);
      }
    }
  }

  function cycle() {
    apply(currentIndex + 1);
  }

  function restore() {
    if (!storage) {
      apply(0, { persist: false });
      return;
    }
    const record = storage.get(WALLPAPER_STORAGE_KEY, null);
    const nextIndex =
      record && typeof record.index === "number" ? record.index : currentIndex;
    apply(nextIndex, { persist: false });
  }

  return Object.freeze({
    apply,
    cycle,
    restore,
    getIndex: () => currentIndex,
  });
}
