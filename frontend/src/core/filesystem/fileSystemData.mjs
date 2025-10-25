export const ROOT_NODE_ID = "root";
export const DESKTOP_FOLDER_ID = "desktop";
export const DOCUMENTS_FOLDER_ID = "documents";
export const DOWNLOADS_FOLDER_ID = "downloads";
export const SCP_FILES_FOLDER_ID = "scp-files";
export const PICTURES_FOLDER_ID = "pictures";

const IMAGE_PLACEHOLDER_BLUE =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='160' viewBox='0 0 240 160'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0%' y1='0%' x2='100%' y2='100%'%3E%3Cstop offset='0%' stop-color='%23a7c9ff'/%3E%3Cstop offset='100%' stop-color='%23335a9f'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect x='0' y='0' width='240' height='160' rx='18' fill='url(%23g)'/%3E%3Cpath d='M46 118l38-44 28 26 24-28 58 68H46z' fill='rgba(255,255,255,0.55)'/%3E%3Ccircle cx='76' cy='50' r='14' fill='rgba(255,255,255,0.8)'/%3E%3C/svg%3E";

const IMAGE_PLACEHOLDER_GOLD =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='160' viewBox='0 0 240 160'%3E%3Cdefs%3E%3ClinearGradient id='g2' x1='0%' y1='0%' x2='100%' y2='100%'%3E%3Cstop offset='0%' stop-color='%23ffe6a3'/%3E%3Cstop offset='100%' stop-color='%23d39a2d'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect x='0' y='0' width='240' height='160' rx='18' fill='url(%23g2)'/%3E%3Cpath d='M34 122l34-36 26 20 24-30 64 78H34z' fill='rgba(255,255,255,0.4)'/%3E%3Ccircle cx='170' cy='48' r='18' fill='rgba(255,255,255,0.72)'/%3E%3C/svg%3E";

export function createInitialFileSystem() {
  const nodesById = {
    [ROOT_NODE_ID]: {
      id: ROOT_NODE_ID,
      name: "Computer",
      nameKey: "explorer.node.computer",
      type: "folder",
      children: [
        DESKTOP_FOLDER_ID,
        DOCUMENTS_FOLDER_ID,
        DOWNLOADS_FOLDER_ID,
        SCP_FILES_FOLDER_ID,
        PICTURES_FOLDER_ID,
      ],
      metadata: {
        iconId: "computer",
        modified: "2024-01-12T09:24:00.000Z",
      },
    },
    [DESKTOP_FOLDER_ID]: {
      id: DESKTOP_FOLDER_ID,
      name: "Desktop",
      nameKey: "explorer.node.desktop",
      type: "folder",
      children: [],
      metadata: {
        iconId: "desktop",
        modified: "2024-01-08T08:30:00.000Z",
      },
    },
    [DOCUMENTS_FOLDER_ID]: {
      id: DOCUMENTS_FOLDER_ID,
      name: "Documents",
      nameKey: "explorer.node.documents",
      type: "folder",
      children: ["readme", "handbook"],
      metadata: {
        iconId: "folder-documents",
        modified: "2024-01-08T11:10:00.000Z",
      },
    },
    readme: {
      id: "readme",
      name: "readme.txt",
      type: "text",
      metadata: {
        size: 1845,
        modified: "2024-01-07T18:42:00.000Z",
        iconId: "text-file",
        mime: "text/plain",
        content: [
          "# SCP Desktop Explorer",
          "",
          "This document is read-only.",
          "",
          "- Double-click items to open them in the right application.",
          "- The search bar scans the current folder and its descendants.",
          "- Right-click opens the context menu with additional actions.",
          "",
          "Welcome to the virtual Explorer window!",
        ].join("\n"),
      },
    },
    handbook: {
      id: "handbook",
      name: "handbook.pdf",
      type: "pdf",
      metadata: {
        size: 325678,
        modified: "2023-12-19T07:18:00.000Z",
        mime: "application/pdf",
        iconId: "pdf",
      },
    },
    [DOWNLOADS_FOLDER_ID]: {
      id: DOWNLOADS_FOLDER_ID,
      name: "Downloads",
      nameKey: "explorer.node.downloads",
      type: "folder",
      children: [],
      metadata: {
        iconId: "folder-downloads",
        modified: "2024-01-09T09:00:00.000Z",
      },
    },
    [SCP_FILES_FOLDER_ID]: {
      id: SCP_FILES_FOLDER_ID,
      name: "SCP Files",
      nameKey: "explorer.node.scpFiles",
      type: "folder",
      children: ["scp-087", "scp-914", "scp-500", "scp-reference"],
      metadata: {
        iconId: "folder-archive",
        modified: "2024-01-10T14:55:00.000Z",
      },
    },
    "scp-087": {
      id: "scp-087",
      name: "SCP-087 Notes.txt",
      type: "text",
      metadata: {
        size: 2456,
        modified: "2023-11-23T22:14:00.000Z",
        mime: "text/plain",
        iconId: "text-file",
        content: [
          "SCP-087 Field Notes",
          "",
          "Observation stairwell descent attempt. Audio log attached separately.",
          "",
          "- Personnel reported distant vocalizations after 17 flights.",
          "- Lighting remained at 14 lux with portable lamp.",
          "- Expedition halted at 21 flights due to unknown entity proximity.",
          "",
          "See containment procedures for follow-up.",
        ].join("\n"),
      },
    },
    "scp-914": {
      id: "scp-914",
      name: "SCP-914 Log.txt",
      type: "text",
      metadata: {
        size: 3142,
        modified: "2023-11-18T15:04:00.000Z",
        mime: "text/plain",
        iconId: "text-file",
        content: [
          "SCP-914 Test Log (Excerpt)",
          "",
          "Input: Wristwatch",
          "Setting: Very Fine",
          "Output: Wristwatch capable of counting down to zero and rewinding fifteen seconds of local time.",
          "",
          "Input: Disposable cup of coffee",
          "Setting: Fine",
          "Output: Cup of coffee with increased caffeine concentration (~300mg).",
          "",
          "Refer to secure archives for a full list of experiments.",
        ].join("\n"),
      },
    },
    "scp-500": {
      id: "scp-500",
      name: "SCP-500 Overview.txt",
      type: "text",
      metadata: {
        size: 1986,
        modified: "2023-12-02T09:52:00.000Z",
        mime: "text/plain",
        iconId: "text-file",
        content: [
          "SCP-500 Overview",
          "",
          "Description: A small plastic can filled with red pills. Each pill cures any disease when ingested.",
          "",
          "Known Limitations:",
          "- Does not reverse physical trauma.",
          "- Only viable while subject is alive.",
          "- Quantity strictly monitored by medical division.",
        ].join("\n"),
      },
    },
    "scp-reference": {
      id: "scp-reference",
      name: "SCP Archive.url",
      type: "link",
      metadata: {
        size: 512,
        modified: "2023-12-28T12:24:00.000Z",
        mime: "text/url",
        url: "https://scp-wiki.wikidot.com/",
        iconId: "link",
      },
    },
    [PICTURES_FOLDER_ID]: {
      id: PICTURES_FOLDER_ID,
      name: "Pictures",
      nameKey: "explorer.node.pictures",
      type: "folder",
      children: ["expedition-photo", "containment-blueprint"],
      metadata: {
        iconId: "folder-images",
        modified: "2024-01-11T16:42:00.000Z",
      },
    },
    "expedition-photo": {
      id: "expedition-photo",
      name: "expedition.jpg",
      type: "image",
      metadata: {
        size: 50234,
        modified: "2023-10-28T13:30:00.000Z",
        mime: "image/svg+xml",
        preview: IMAGE_PLACEHOLDER_BLUE,
        iconId: "image",
      },
    },
    "containment-blueprint": {
      id: "containment-blueprint",
      name: "containment-plan.jpg",
      type: "image",
      metadata: {
        size: 43892,
        modified: "2023-10-18T08:05:00.000Z",
        mime: "image/svg+xml",
        preview: IMAGE_PLACEHOLDER_GOLD,
        iconId: "image",
      },
    },
  };

  return {
    rootId: ROOT_NODE_ID,
    nodesById,
  };
}
