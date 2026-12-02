import type { OperationResult } from "@venore/plugin-sdk";

// Subpastas de public/broadcast/images — alimenta o seletor "Pasta" do fluxo "Imagens da pasta"
// (v1.11). path é relativo a BROADCAST_IMAGES_FOLDER_PATH, com "/" ("formatura/turma-a").
// imageCount conta só as imagens soltas direto na pasta (o scan de imagem não é recursivo).
export type ImageFolderEntry = { path: string; imageCount: number };

export type ImageFoldersListing = {
  exists: boolean;
  // Imagens soltas direto em images/ (fora de qualquer subpasta).
  rootImageCount: number;
  folders: ImageFolderEntry[];
};

export type ListImageFoldersResult = OperationResult<ImageFoldersListing>;
