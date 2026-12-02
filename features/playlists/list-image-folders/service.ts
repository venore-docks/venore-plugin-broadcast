import { readdir } from "node:fs/promises";
import path from "node:path";
import { BROADCAST_IMAGES_FOLDER_PATH, BROADCAST_ROOT_FOLDER } from "../../../shared/settings";
import { resolveWithinRoot } from "../../../shared/sandboxed-path";
import { isImageExtension } from "../../../shared/video-extensions";
import type { ImageFolderEntry, ImageFoldersListing, ListImageFoldersResult } from "./types";

const EMPTY: ImageFoldersListing = { exists: false, rootImageCount: 0, folders: [] };

// Só leitura. Mesmas regras de scan-playlist-folder: nunca segue symlink (escaparia da raiz) e
// pula pasta oculta (".thumbs", ".git"…) — normalizeImageSubfolder também recusa esses nomes no scan.
async function walk(dir: string, relative: string, folders: ImageFolderEntry[]): Promise<number> {
  const entries = await readdir(dir, { withFileTypes: true });
  let imageCount = 0;
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (entry.name.startsWith(".")) continue;
      const childRelative = relative ? `${relative}/${entry.name}` : entry.name;
      const childEntry: ImageFolderEntry = { path: childRelative, imageCount: 0 };
      folders.push(childEntry);
      try {
        childEntry.imageCount = await walk(path.join(dir, entry.name), childRelative, folders);
      } catch {
        // subpasta sem permissão de leitura / sumiu no meio — continua listando as outras
      }
      continue;
    }
    if (entry.isFile() && isImageExtension(path.extname(entry.name))) imageCount += 1;
  }
  return imageCount;
}

export async function listImageFolders(): Promise<ListImageFoldersResult> {
  const dir = resolveWithinRoot(BROADCAST_ROOT_FOLDER, BROADCAST_IMAGES_FOLDER_PATH);
  if (!dir) return { success: true, data: { ...EMPTY } };

  const folders: ImageFolderEntry[] = [];
  let rootImageCount: number;
  try {
    rootImageCount = await walk(dir, "", folders);
  } catch {
    return { success: true, data: { ...EMPTY } };
  }

  folders.sort((a, b) => a.path.localeCompare(b.path, "pt-BR"));
  return { success: true, data: { exists: true, rootImageCount, folders } };
}
