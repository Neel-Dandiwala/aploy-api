import axios from 'axios';
import { S3Client, ListObjectsV2Command, GetObjectCommand } from '@aws-sdk/client-s3';
import { Storage } from '@google-cloud/storage';
import { decryptCredentials } from '../lib/encrypt';
import { DatasetVersion } from '../models/DatasetVersion';
import { Dataset } from '../models/Dataset';
import { OrgCredential } from '../models/OrgCredential';
import { readDatasetFile, datasetFileExists } from '../lib/datasetStorage';
import type { Types } from 'mongoose';
import type { IngestionResult } from './_types';

const MAX_FILES_TO_SAMPLE = 50;
const MAX_ROWS_CAP = 10_000_000;

async function countJsonlLinesFromStream(stream: AsyncIterable<Uint8Array> | Iterable<Uint8Array>): Promise<number> {
  let count = 0;
  let buffer = '';
  for await (const chunk of stream as AsyncIterable<Uint8Array>) {
    const str = Buffer.from(chunk).toString('utf8');
    buffer += str;
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    count += lines.filter((l) => l.trim().length > 0).length;
  }
  if (buffer.trim()) count += 1;
  return count;
}

async function ingestFromS3(
  source: { bucket: string; prefix?: string },
  credentialPayload: { accessKeyId: string; secretAccessKey: string; region?: string }
): Promise<{ row_count: number }> {
  const client = new S3Client({
    region: credentialPayload.region || 'us-east-1',
    credentials: {
      accessKeyId: credentialPayload.accessKeyId,
      secretAccessKey: credentialPayload.secretAccessKey,
    },
  });
  const list = await client.send(
    new ListObjectsV2Command({
      Bucket: source.bucket,
      Prefix: source.prefix || '',
      MaxKeys: MAX_FILES_TO_SAMPLE,
    })
  );
  const keys = (list.Contents || []).map((c) => c.Key).filter(Boolean) as string[];
  let total = 0;
  for (const key of keys) {
    const obj = await client.send(new GetObjectCommand({ Bucket: source.bucket, Key: key! }));
    const body = obj.Body;
    if (!body) {
      continue;
    };
    const stream = body as AsyncIterable<Uint8Array>;
    const count = await countJsonlLinesFromStream(stream);
    total += count;
    if (total >= MAX_ROWS_CAP) {
      break;
    }
  }
  return { row_count: Math.min(total, MAX_ROWS_CAP) };
}

async function ingestFromGcs(
  source: { bucket: string; prefix?: string },
  credentialPayload: { serviceAccountKey: object }
): Promise<{ row_count: number }> {
  const storage = new Storage({ credentials: credentialPayload.serviceAccountKey });
  const [files] = await storage.bucket(source.bucket).getFiles({ prefix: source.prefix || '', maxResults: MAX_FILES_TO_SAMPLE });
  let total = 0;
  for (const file of files) {
    const [content] = await file.download();
    const lines = content.toString('utf8').split('\n').filter((l) => l.trim().length > 0);
    total += lines.length;
    if (total >= MAX_ROWS_CAP) {
      break;
    }
  }
  return { row_count: Math.min(total, MAX_ROWS_CAP) };
}

async function ingestFromHf(
  source: { dataset?: string; datasetName?: string },
  credentialPayload: { token: string }
): Promise<{ row_count: number }> {
  const datasetName = source.dataset || source.datasetName || '';
  if (!datasetName) throw new Error('HF source must include dataset (e.g. repo_id/dataset_name)');
  const url = `https://datasets-server.huggingface.co/info?dataset=${encodeURIComponent(datasetName)}`;
  const res = await axios.get<{ splits?: Array<{ num_examples?: number }> }>(url, {
    headers: { Authorization: `Bearer ${credentialPayload.token}` },
    validateStatus: () => true,
  });
  if (res.status !== 200) throw new Error(`HF datasets server returned ${res.status}`);
  const info = res.data;
  const splits = info.splits || [];
  const row_count = splits.reduce((sum, s) => sum + (s.num_examples || 0), 0);
  return { row_count };
}

export async function runIngestion(
  datasetId: Types.ObjectId,
  orgId: Types.ObjectId
): Promise<IngestionResult> {
  const dataset = await Dataset.findById(datasetId).lean();
  if (!dataset) throw new Error('Dataset not found');
  const d = dataset as {
    orgId: Types.ObjectId;
    source?: { type: string; credentialId?: string; bucket?: string; prefix?: string; dataset?: string; datasetName?: string };
  };
  if (d.orgId.toString() !== orgId.toString()) throw new Error('Dataset not found');

  const source = d.source || { type: 'upload' };
  const lastVersion = await DatasetVersion.findOne({ datasetId }).sort({ createdAt: -1 }).lean();
  const nextTag = lastVersion ? `${(lastVersion as { tag: string }).tag}_${Date.now()}` : 'v1';

  const newVersion = await DatasetVersion.create({
    datasetId,
    tag: nextTag,
    status: 'ingesting',
    row_count: null,
  });

  try {
    if (source.type === 'upload') {
      const localPath = (source as { localPath?: string }).localPath;
      if (localPath && datasetFileExists(localPath)) {
        const buf = await readDatasetFile(localPath);
        const lines = buf.toString('utf8').split('\n').filter((l) => l.trim().length > 0);
        const row_count = Math.min(lines.length, MAX_ROWS_CAP);
        await DatasetVersion.updateOne(
          { _id: newVersion._id },
          { $set: { status: 'ready', row_count, sourceSnapshot: { type: 'upload', localPath } } }
        );
        await Dataset.updateOne(
          { _id: datasetId },
          { $set: { status: 'ready', row_count } }
        );
        return { status: 'ready', row_count };
      }
      await DatasetVersion.updateOne(
        { _id: newVersion._id },
        { $set: { status: 'ready', row_count: 0 } }
      );
      await Dataset.updateOne(
        { _id: datasetId },
        { $set: { status: 'ready', row_count: 0 } }
      );
      return { status: 'ready', row_count: 0 };
    }

    if (source.type === 's3' || source.type === 'gcs' || source.type === 'hf') {
      const credentialId = source.credentialId;
      if (!credentialId) throw new Error(`Source ${source.type} requires credentialId`);
      const cred = await OrgCredential.findOne({ _id: credentialId, orgId });
      if (!cred) throw new Error('Credential not found');
      const payload = (await import('../lib/encrypt')).decryptCredentials(cred.encryptedPayload) as Record<string, unknown>;

      let result: { row_count: number };
      if (source.type === 's3') {
        result = await ingestFromS3(
          { bucket: source.bucket!, prefix: source.prefix },
          payload as { accessKeyId: string; secretAccessKey: string; region?: string }
        );
      } else if (source.type === 'gcs') {
        result = await ingestFromGcs(
          { bucket: source.bucket!, prefix: source.prefix },
          payload as { serviceAccountKey: object }
        );
      } else {
        result = await ingestFromHf(
          { datasetName: source.datasetName || source.dataset },
          payload as { token: string }
        );
      }

      await DatasetVersion.updateOne(
        { _id: newVersion._id },
        { $set: { status: 'ready', row_count: result.row_count } }
      );
      await Dataset.updateOne(
        { _id: datasetId },
        { $set: { status: 'ready', row_count: result.row_count } }
      );
      return { status: 'ready', row_count: result.row_count };
    }

    throw new Error(`Unknown source type: ${(source as { type?: string }).type}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await DatasetVersion.updateOne(
      { _id: newVersion._id },
      { $set: { status: 'failed', errorMessage: msg } }
    );
    await Dataset.updateOne(
      { _id: datasetId },
      { $set: { status: 'failed' } }
    );
    return { status: 'failed', row_count: 0, errorMessage: msg };
  }
}
