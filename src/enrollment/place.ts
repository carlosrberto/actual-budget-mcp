// Whether a file is in a folder, by its name and by its real place: the
// sealing key and what it seals must not end up side by side (decision
// 0021).

import { basename, dirname, isAbsolute, join, relative } from "node:path";

/** A path with every link followed; throws when nothing is there. */
export type RealPath = (path: string) => string;

/** A file's path by the real name of its folder; the file needn't exist. */
export const inRealFolder = (path: string, realPath: RealPath): string =>
  join(realPath(dirname(path)), basename(path));

/** Directly in it or anywhere below. */
export function isInside(path: string, folder: string): boolean {
  const way = relative(folder, path);
  return way !== "" && !way.startsWith("..") && !isAbsolute(way);
}

/**
 * Whether a new file would be in the folder of the key's file. False when
 * either folder isn't there: then nothing can be written.
 */
export function isBesideKey(
  path: string,
  keyPath: string,
  realPath: RealPath,
): boolean {
  try {
    const file = inRealFolder(path, realPath);
    return [inRealFolder(keyPath, realPath), realPath(keyPath)].some((key) =>
      isInside(file, dirname(key)),
    );
  } catch {
    return false;
  }
}
