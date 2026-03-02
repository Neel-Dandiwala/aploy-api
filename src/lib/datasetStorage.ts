/**
 * Local file storage for uploaded datasets.
 * Stores files in DATA_DIR/datasets/{datasetId}/ with proper naming.
 */

import { mkdir, writeFile, readFile } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const DATASETS_DIR = path.join(DATA_DIR, 'datasets');

export function getDatasetDir(datasetId: string): string {
  return path.join(DATASETS_DIR, String(datasetId));
}

function sanitizeFilename(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 100) || 'data';
}

/**
 * Ensure the dataset directory exists.
 */
export async function ensureDatasetDir(datasetId: string): Promise<string> {
  const dir = getDatasetDir(datasetId);
  await mkdir(dir, { recursive: true });
  return dir;
}

/**
 * Store an uploaded file. Returns the relative path (e.g. datasets/{id}/v1_train.jsonl).
 */
export async function storeDatasetFile(
  datasetId: string,
  versionTag: string,
  originalFilename: string,
  buffer: Buffer
): Promise<string> {
  const dir = await ensureDatasetDir(datasetId);
  const base = sanitizeFilename(path.basename(originalFilename, path.extname(originalFilename)));
  const ext = path.extname(originalFilename) || '.jsonl';
  const safeExt = ext.toLowerCase() === '.jsonl' ? '.jsonl' : '.jsonl';
  const filename = `${versionTag}_${base}${safeExt}`;
  const filePath = path.join(dir, filename);
  await writeFile(filePath, buffer);
  return path.relative(DATA_DIR, filePath).split(path.sep).join('/');
}

/**
 * Resolve a stored path (relative to DATA_DIR) to an absolute path.
 */
export function resolveDatasetPath(relativePath: string): string {
  const normalized = relativePath.replace(/\//g, path.sep);
  return path.join(DATA_DIR, normalized);
}

/**
 * Check if a dataset file exists.
 */
export function datasetFileExists(relativePath: string): boolean {
  return existsSync(resolveDatasetPath(relativePath));
}

/**
 * Read dataset file contents.
 */
export async function readDatasetFile(relativePath: string): Promise<Buffer> {
  const absPath = resolveDatasetPath(relativePath);
  return readFile(absPath);
}
