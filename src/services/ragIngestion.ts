import type { Types } from 'mongoose';
import OpenAI from 'openai';
import * as cheerio from 'cheerio';
import { PDFParse } from 'pdf-parse';
import { S3Client, ListObjectsV2Command, GetObjectCommand } from '@aws-sdk/client-s3';
import { Storage } from '@google-cloud/storage';
import { KnowledgeBase } from '../models/KnowledgeBase';
import { OrgCredential } from '../models/OrgCredential';
import { decryptCredentials } from '../lib/encrypt';
import { upsertVectors, deleteNamespace, type ChunkRecord } from '../lib/pinecone';

const OPENAI_KEY = process.env.OPENAI_API_KEY;
const EMBED_BATCH = 100;
const MAX_FILES_S3_GCS = 200;

export interface IngestResult {
  status: 'ready' | 'failed';
  chunkCount: number;
  errorMessage?: string;
}

export interface DocPart {
  content: string;
  metadata?: { source?: string; page?: number };
}

function chunkText(text: string, size: number, overlap: number): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    const end = Math.min(start + size, text.length);
    chunks.push(text.slice(start, end).trim());
    if (end >= text.length) {
      break;
    }
    start = end - overlap;
  }
  return chunks.filter((c) => c.length > 0);
}

async function parseBuffer(
  buffer: Buffer,
  filename: string,
  mime?: string
): Promise<DocPart[]> {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const parts: DocPart[] = [];

  if (mime === 'application/pdf' || ext === 'pdf') {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const textResult = await parser.getText();
      parts.push({
        content: textResult.text ?? '',
        metadata: { source: filename },
      });
    } finally {
      await parser.destroy();
    }
    return parts;
  }
  if (
    mime === 'text/html' ||
    ext === 'html' ||
    ext === 'htm'
  ) {
    const $ = cheerio.load(buffer.toString('utf8'));
    const text = $('body').text().replace(/\s+/g, ' ').trim();
    parts.push({ content: text, metadata: { source: filename } });
    return parts;
  }
  if (mime === 'text/markdown' || ext === 'md' || ext === 'markdown' || mime === 'text/plain' || ext === 'txt') {
    parts.push({
      content: buffer.toString('utf8'),
      metadata: { source: filename },
    });
    return parts;
  }
  // fallback: treat as text
  parts.push({
    content: buffer.toString('utf8'),
    metadata: { source: filename },
  });
  return parts;
}

async function embedChunks(
  model: string,
  texts: string[]
): Promise<number[][]> {
  if (!OPENAI_KEY) throw new Error('OPENAI_API_KEY is not set');
  const openai = new OpenAI({ apiKey: OPENAI_KEY });
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    const batch = texts.slice(i, i + EMBED_BATCH);
    const res = await openai.embeddings.create({
      model: model === 'text-embedding-3-small' ? 'text-embedding-3-small' : model,
      input: batch,
    });
    const order = res.data.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    for (const d of order) {
      if (d.embedding) out.push(d.embedding);
    }
  }
  return out;
}

async function fetchDocsFromS3(
  source: { bucket: string; prefix?: string },
  cred: { accessKeyId: string; secretAccessKey: string; region?: string }
): Promise<DocPart[]> {
  const client = new S3Client({
    region: cred.region || 'us-east-1',
    credentials: {
      accessKeyId: cred.accessKeyId,
      secretAccessKey: cred.secretAccessKey,
    },
  });
  const list = await client.send(
    new ListObjectsV2Command({
      Bucket: source.bucket,
      Prefix: source.prefix || '',
      MaxKeys: MAX_FILES_S3_GCS,
    })
  );
  const keys = (list.Contents ?? []).map((c) => c.Key).filter(Boolean) as string[];
  const allParts: DocPart[] = [];
  for (const key of keys) {
    const obj = await client.send(new GetObjectCommand({ Bucket: source.bucket, Key: key }));
    const body = obj.Body;
    if (!body) continue;
    const buf = await streamToBuffer(body as AsyncIterable<Uint8Array>);
    const parts = await parseBuffer(buf, key);
    allParts.push(...parts);
  }
  return allParts;
}

async function fetchDocsFromGcs(
  source: { bucket: string; prefix?: string },
  cred: { serviceAccountKey: object }
): Promise<DocPart[]> {
  const storage = new Storage({ credentials: cred.serviceAccountKey });
  const [files] = await storage
    .bucket(source.bucket)
    .getFiles({ prefix: source.prefix || '', maxResults: MAX_FILES_S3_GCS });
  const allParts: DocPart[] = [];
  for (const file of files) {
    const [buf] = await file.download();
    const parts = await parseBuffer(buf as Buffer, file.name);
    allParts.push(...parts);
  }
  return allParts;
}

async function streamToBuffer(stream: AsyncIterable<Uint8Array>): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}

export async function runKnowledgeBaseIngestion(
  knowledgeBaseId: Types.ObjectId,
  orgId: Types.ObjectId,
  fileBuffers?: { filename: string; buffer: Buffer; mime?: string }[]
): Promise<IngestResult> {
  const kb = await KnowledgeBase.findById(knowledgeBaseId);
  if (!kb) throw new Error('Knowledge base not found');
  const k = kb as {
    orgId: Types.ObjectId;
    source?: { type?: string; bucket?: string; prefix?: string; credentialId?: Types.ObjectId };
    chunkConfig?: { size?: number; overlap?: number };
    embeddingModel?: string;
  };
  if (k.orgId.toString() !== orgId.toString()) throw new Error('Knowledge base not found');

  await KnowledgeBase.updateOne(
    { _id: knowledgeBaseId },
    { $set: { status: 'ingesting', errorMessage: undefined } }
  );

  const size = k.chunkConfig?.size ?? 512;
  const overlap = k.chunkConfig?.overlap ?? 64;
  const model = k.embeddingModel ?? 'text-embedding-3-small';
  const namespace = String(knowledgeBaseId);

  try {
    let docParts: DocPart[] = [];

    if (fileBuffers && fileBuffers.length > 0) {
      for (const f of fileBuffers) {
        const parts = await parseBuffer(f.buffer, f.filename, f.mime);
        docParts.push(...parts);
      }
    } else {
      const source = k.source ?? { type: 'upload' };
      if (source.type === 's3' && source.bucket) {
        const credId = source.credentialId;
        if (!credId) throw new Error('S3 source requires credentialId');
        const cred = await OrgCredential.findOne({ _id: credId, orgId });
        if (!cred) throw new Error('Credential not found');
        const payload = decryptCredentials(cred.encryptedPayload) as {
          accessKeyId: string;
          secretAccessKey: string;
          region?: string;
        };
        docParts = await fetchDocsFromS3(
          { bucket: source.bucket, prefix: source.prefix },
          payload
        );
      } else if (source.type === 'gcs' && source.bucket) {
        const credId = source.credentialId;
        if (!credId) throw new Error('GCS source requires credentialId');
        const cred = await OrgCredential.findOne({ _id: credId, orgId });
        if (!cred) throw new Error('Credential not found');
        const payload = decryptCredentials(cred.encryptedPayload) as { serviceAccountKey: object };
        docParts = await fetchDocsFromGcs(
          { bucket: source.bucket, prefix: source.prefix },
          payload
        );
      }
      // upload with no files and no s3/gcs => 0 docs
    }

    const allTexts: string[] = [];
    const metaList: { source?: string; page?: number }[] = [];
    for (const part of docParts) {
      const chunks = chunkText(part.content, size, overlap);
      for (const c of chunks) {
        allTexts.push(c);
        metaList.push(part.metadata ?? {});
      }
    }

    await deleteNamespace(namespace);

    if (allTexts.length === 0) {
      await KnowledgeBase.updateOne(
        { _id: knowledgeBaseId },
        { $set: { status: 'ready', chunkCount: 0, errorMessage: undefined } }
      );
      return { status: 'ready', chunkCount: 0 };
    }

    const vectors = await embedChunks(model, allTexts);
    const records: ChunkRecord[] = allTexts.map((text, i) => ({
      id: `${namespace}-${i}-${Date.now()}`,
      values: vectors[i] ?? [],
      metadata: { text, ...metaList[i] },
    }));

    // upsert in batches
    for (let i = 0; i < records.length; i += 100) {
      await upsertVectors(namespace, records.slice(i, i + 100));
    }

    await KnowledgeBase.updateOne(
      { _id: knowledgeBaseId },
      { $set: { status: 'ready', chunkCount: records.length, errorMessage: undefined } }
    );
    return { status: 'ready', chunkCount: records.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await KnowledgeBase.updateOne(
      { _id: knowledgeBaseId },
      { $set: { status: 'failed', errorMessage: msg } }
    );
    return { status: 'failed', chunkCount: 0, errorMessage: msg };
  }
}
