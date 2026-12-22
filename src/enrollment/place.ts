// Whether a file is in a folder, by its name and by its real place: the
// sealing key and what it seals must not end up side by side (decision
// 0021).

import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";

/** A path with every link followed; throws when nothing is there. */
export type RealPath = (path: string) => string;

/** A file's path by the real name of its folder; the file needn't exist. */
export const inRealFolder = (path: string, realPath: RealPath): string =>
  join(realPath(dirname(path)), basename(path));

/** Directly in it or anywhere below. */
export function isInside(path: string, folder: string): boolean {
  const way = relative(folder, path);
  // A name may start with two dots: only a whole ".." leads out.
  const leadsOut = way === ".." || way.startsWith(`..${sep}`);
  return way !== "" && !leadsOut && !isAbsolute(way);
}

/**
 * Whether a new file would be in the folder of the key's file, by the name
 * the key has or by its real place. A folder that isn't there has nothing
 * beside it, and a key's file that isn't there only its name.
 */
export function isBesideKey(
  path: string,
  keyPath: string,
  realPath: RealPath,
): boolean {
  const orNull = (find: () => string) => {
    try {
      return find();
    } catch {
      return null;
    }
  };
  const file = orNull(() => inRealFolder(path, realPath));
  if (file === null) return false;
  return [
    orNull(() => inRealFolder(keyPath, realPath)),
    orNull(() => realPath(keyPath)),
  ].some((key) => key !== null && isInside(file, dirname(key)));
}
