import { authorizeActor } from "@venore/plugin-sdk/rbac";
import { listImageFolders } from "./service";
import type { ListImageFoldersResult } from "./types";

// broadcast.manage OU broadcast.playlists.manage — mesmo racional de inspect-videos-folder:
// leitura genérica da pasta compartilhada, não escrita num recurso.
export async function listImageFoldersHandler(): Promise<ListImageFoldersResult> {
  const full = await authorizeActor("broadcast.manage");
  if (full.authorized) return listImageFolders();

  const scoped = await authorizeActor("broadcast.playlists.manage");
  if (scoped.authorized) return listImageFolders();

  return { success: false, error: scoped.error };
}
