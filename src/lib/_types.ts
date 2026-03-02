export interface ChunkRecord {
  id: string;
  values: number[];
  metadata?: { text?: string; source?: string; page?: number; [key: string]: unknown };
}

export interface QueryResult {
  id: string;
  score?: number;
  metadata?: { text?: string; [key: string]: unknown };
}
