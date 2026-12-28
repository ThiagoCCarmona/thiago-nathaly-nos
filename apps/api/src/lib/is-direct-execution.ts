import fs from 'node:fs';
import path from 'node:path';

function normalizeEntryPath(filePath: string): string {
  let resolved = path.resolve(filePath);
  try {
    resolved = fs.realpathSync(resolved);
  } catch {
    // Keep path.resolve result when path does not exist on disk.
  }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** Returns true when `metaFilename` is the module directly executed by Node.js. */
export function isDirectExecution(metaFilename: string): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return normalizeEntryPath(entry) === normalizeEntryPath(metaFilename);
}
