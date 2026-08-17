import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { sep } from 'node:path'

/** Hash one file's bytes (sha256 hex). */
export async function sha256File(absPath: string): Promise<string> {
  const buf = await readFile(absPath)
  return createHash('sha256').update(buf).digest('hex')
}

export async function isFile(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isFile()
  } catch {
    return false
  }
}

export async function isDirectory(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory()
  } catch {
    return false
  }
}

/** Normalize a path to forward slashes for portable manifests. */
export function toPosix(p: string): string {
  return sep === '/' ? p : p.split(sep).join('/')
}
