export interface ExecutionContext {
  input: unknown;
  steps: Record<string, unknown>;
}

export interface IngestionResult {
  status: 'ready' | 'failed';
  row_count: number;
  errorMessage?: string;
}

export interface IngestResult {
  status: 'ready' | 'failed';
  chunkCount: number;
  errorMessage?: string;
}

export interface DocPart {
  content: string;
  metadata?: { source?: string; page?: number };
}

export interface RetrievedChunk {
  text: string;
  metadata?: { source?: string; page?: number; [key: string]: unknown };
}

export interface RetrieveResult {
  chunks: RetrievedChunk[];
}
