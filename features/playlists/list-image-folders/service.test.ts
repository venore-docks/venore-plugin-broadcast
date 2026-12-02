import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BROADCAST_ROOT_FOLDER } from "../../../shared/settings";

const readdir = vi.fn();
vi.mock("node:fs/promises", () => ({
  readdir: (...args: unknown[]) => readdir(...args),
}));

const IMAGES = path.join(path.resolve(BROADCAST_ROOT_FOLDER), "images");

function fileEntry(name: string) {
  return { name, isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false };
}
function dirEntry(name: string) {
  return { name, isFile: () => false, isDirectory: () => true, isSymbolicLink: () => false };
}
function linkEntry(name: string) {
  return { name, isFile: () => false, isDirectory: () => true, isSymbolicLink: () => true };
}

describe("listImageFolders", () => {
  beforeEach(() => {
    readdir.mockReset();
  });

  it("lists nested subfolders with their own direct image count, skipping hidden folders and symlinks", async () => {
    readdir.mockImplementation(async (dir: string) => {
      if (dir === IMAGES)
        return [fileEntry("a.png"), fileEntry("notes.txt"), dirEntry("formatura"), dirEntry(".thumbs"), linkEntry("fora"), dirEntry("avisos")];
      if (dir === path.join(IMAGES, "formatura")) return [fileEntry("1.jpg"), fileEntry("2.jpg"), dirEntry("turma-a")];
      if (dir === path.join(IMAGES, "formatura", "turma-a")) return [fileEntry("x.webp")];
      if (dir === path.join(IMAGES, "avisos")) return [];
      throw new Error(`unexpected readdir(${dir})`);
    });

    const { listImageFolders } = await import("./service");
    const result = await listImageFolders();

    expect(result).toEqual({
      success: true,
      data: {
        exists: true,
        rootImageCount: 1,
        folders: [
          { path: "avisos", imageCount: 0 },
          { path: "formatura", imageCount: 2 },
          { path: "formatura/turma-a", imageCount: 1 },
        ],
      },
    });
  });

  it("reports a missing images folder as exists=false instead of failing", async () => {
    readdir.mockRejectedValue(new Error("ENOENT"));

    const { listImageFolders } = await import("./service");
    const result = await listImageFolders();

    expect(result).toEqual({ success: true, data: { exists: false, rootImageCount: 0, folders: [] } });
  });
});
