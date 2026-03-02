export type KBDoc = {
  _id: unknown;
  name: string;
  source?: { type?: string; bucket?: string; prefix?: string; credentialId?: unknown };
  chunkConfig?: { size?: number; overlap?: number };
  embeddingModel?: string;
  embeddingDimension?: number;
  status?: string;
  chunkCount?: number;
  errorMessage?: string;
  createdAt?: Date;
};
