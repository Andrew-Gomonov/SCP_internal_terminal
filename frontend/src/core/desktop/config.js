export const DESKTOP_WALLPAPERS = [
  [
    "radial-gradient(circle at 20% 20%, rgba(30, 70, 120, 0.4), transparent 55%)",
    "radial-gradient(circle at 80% 15%, rgba(10, 70, 150, 0.3), transparent 45%)",
    "linear-gradient(180deg, #0f2547 0%, #082038 100%)",
  ].join(", "),
  [
    "radial-gradient(circle at 50% 10%, rgba(90, 140, 210, 0.45), transparent 60%)",
    "radial-gradient(circle at 10% 80%, rgba(16, 94, 140, 0.3), transparent 45%)",
    "linear-gradient(180deg, #032a44 0%, #071323 100%)",
  ].join(", "),
  [
    "radial-gradient(circle at 30% 70%, rgba(150, 70, 180, 0.45), transparent 58%)",
    "radial-gradient(circle at 80% 25%, rgba(255, 185, 80, 0.35), transparent 52%)",
    "linear-gradient(180deg, #1a2540 0%, #0a111f 100%)",
  ].join(", "),
  [
    "radial-gradient(circle at 25% 30%, rgba(60, 150, 120, 0.45), transparent 60%)",
    "radial-gradient(circle at 80% 85%, rgba(30, 75, 160, 0.28), transparent 55%)",
    "linear-gradient(180deg, #0b1f2a 0%, #051017 100%)",
  ].join(", "),
];

export const ICON_DEFINITIONS = {
  "scp-viewer": {
    domId: "scp-viewer-shortcut",
    labelKey: "app.scpViewer.label",
    defaultLabel: "SCP Viewer",
    defaultPosition: { x: 24, y: 24 },
  },
  explorer: {
    domId: "explorer-shortcut",
    labelKey: "app.explorer.label",
    defaultLabel: "Explorer",
    defaultPosition: { x: 24, y: 140 },
  },
  notepad: {
    domId: "notepad-shortcut",
    labelKey: "app.notepad.label",
    defaultLabel: "Блокнот",
    defaultPosition: { x: 24, y: 256 },
  },
};
