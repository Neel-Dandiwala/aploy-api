import type { FastifyInstance } from 'fastify';
import multipart from '@fastify/multipart';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { Dataset } from '../../models/Dataset';
import { DatasetVersion } from '../../models/DatasetVersion';
import { runIngestion } from '../../services/ingestion';
import { storeDatasetFile } from '../../lib/datasetStorage';
import { csvToJsonl } from '../../lib/csvToJsonl';

export async function register(fastify: FastifyInstance): Promise<void> {
  await fastify.register(multipart, { limits: { fileSize: 100 * 1024 * 1024 } }); // 100 MB
  fastify.post<{ Body?: { name?: string; source?: object; schema_ref?: string } }>('/', async (request, reply) => {
    const env = getRequestEnvironment(request);
    let name = '';
    let source: object = { type: 'upload' };
    let schema_ref = 'chat';
    let fileBuf: Buffer | null = null;
    let filename = 'data.jsonl';

    const contentType = request.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
      try {
        let part = await request.file();
        while (part) {
          if (part.fieldname === 'file') {
            fileBuf = await part.toBuffer();
            filename = part.filename || filename;
          } else if (part.fieldname === 'name') {
            name = (await part.toBuffer()).toString('utf8').trim();
          }
          part = await request.file();
        }
      } catch (err) {
        fastify.log.warn(err);
      }
    } else {
      const body = request.body || {};
      name = (body as { name?: string }).name || '';
      source = (body as { source?: object }).source || { type: 'upload' };
      schema_ref = (body as { schema_ref?: string }).schema_ref || 'chat';
    }

    const orgId = getOrgId(request);
    const userId = (request.user as { _id: import('mongoose').Types.ObjectId })?._id;
    if (!orgId || !userId) {
      if (env === 'sandbox') {
        const id = `ds_${Date.now().toString(36)}`;
        return reply.code(201).send({
          id,
          name: name || 'Untitled dataset',
          source: source || { type: 'upload' },
          schema_ref: schema_ref || 'chat',
          status: fileBuf ? 'ready' : 'ingesting',
          row_count: fileBuf ? 100 : undefined,
          created_at: new Date().toISOString(),
        });
      }
      return reply.code(400).send({ error: 'No workspace; ensure user has default org' });
    }

    const dataset = await Dataset.create({
      orgId,
      userId,
      name: name || 'Untitled dataset',
      source: source || { type: 'upload' },
      schema_ref: schema_ref || 'chat',
      status: 'ingesting',
    });

    if (fileBuf && fileBuf.length > 0) {
      try {
        const isCsv = filename.toLowerCase().endsWith('.csv');
        const buffer = isCsv ? csvToJsonl(fileBuf) : fileBuf;
        const storeFilename = isCsv ? filename.replace(/\.csv$/i, '.jsonl') : filename;
        const relativePath = await storeDatasetFile(String(dataset._id), 'v1', storeFilename, buffer);
        await Dataset.updateOne(
          { _id: dataset._id },
          { $set: { source: { type: 'upload', localPath: relativePath } } }
        );
        const result = await runIngestion(dataset._id as import('mongoose').Types.ObjectId, orgId);
        await Dataset.updateOne(
          { _id: dataset._id },
          { $set: { status: result.status, row_count: result.row_count } }
        );
      } catch (err) {
        const e = err as Error;
        fastify.log.warn(e);
        await Dataset.updateOne({ _id: dataset._id }, { $set: { status: 'failed' } });
        return reply.code(400).send({ error: e.message || 'Upload failed' });
      }
    }

    const updated = await Dataset.findById(dataset._id).lean();
    const d = updated || dataset;
    const doc = d as { _id: unknown; name: string; source?: object; schema_ref?: string; status: string; row_count?: number; createdAt: Date };
    return reply.code(201).send({
      id: String(doc._id),
      name: doc.name,
      source: doc.source || { type: 'upload' },
      schema_ref: doc.schema_ref || 'chat',
      status: doc.status,
      row_count: doc.row_count,
      created_at: doc.createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.get('/', async (request, reply) => {
    const orgId = getOrgId(request);
    if (!orgId) {
      const env = getRequestEnvironment(request);
      if (env === 'sandbox') {
        return reply.send({
          datasets: [
            { id: 'ds_demo1', name: 'Support chat v1', status: 'ready', row_count: 10200, created_at: new Date(Date.now() - 86400000).toISOString() },
          ],
        });
      }
      return reply.send({ datasets: [] });
    }
    const list = await Dataset.find({ orgId }).sort({ createdAt: -1 }).lean();
    return reply.send({
      datasets: list.map((d) => {
        const doc = d as { _id: unknown; name: string; status: string; row_count?: number; createdAt?: Date };
        return {
          id: String(doc._id),
          name: doc.name,
          status: doc.status,
          row_count: doc.row_count,
          created_at: doc.createdAt?.toISOString?.() || new Date().toISOString(),
        };
      }),
    });
  });

  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') {
      return reply.send({
        id,
        name: 'Support chat v1',
        status: 'ready',
        source: { type: 's3', bucket: 'my-bucket', prefix: 'data/' },
        schema_ref: 'chat',
        row_count: 10200,
        quality: { duplication_pct: 2, pii_flagged: 0 },
        versions: [{ id: 'dsv_1', tag: 'v1', created_at: new Date().toISOString() }],
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const dataset = await Dataset.findOne({ _id: id, orgId }).lean();
    if (!dataset) return reply.code(404).send({ error: 'Not found' });
    const versions = await DatasetVersion.find({ datasetId: id }).sort({ createdAt: -1 }).lean();
    const d = dataset as { _id: unknown; name: string; status: string; source?: object; schema_ref?: string; row_count?: number; quality?: object; createdAt?: Date };
    return reply.send({
      id: String(d._id),
      name: d.name,
      status: d.status,
      source: d.source || { type: 'upload' },
      schema_ref: d.schema_ref || 'chat',
      row_count: d.row_count,
      quality: d.quality,
      versions: versions.map((v) => {
        const x = v as { _id: unknown; tag: string; status: string; row_count?: number; createdAt?: Date };
        return { id: String(x._id), tag: x.tag, status: x.status, row_count: x.row_count, created_at: x.createdAt?.toISOString?.() || null };
      }),
      created_at: d.createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.post<{ Params: { id: string } }>('/:id/upload', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') {
      return reply.send({ status: 'ready', row_count: 100, message: 'Sandbox: mock upload' });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const dataset = await Dataset.findOne({ _id: id, orgId }).lean();
    if (!dataset) return reply.code(404).send({ error: 'Not found' });

    const source = (dataset as { source?: { type?: string } }).source || {};
    if (source.type !== 'upload') {
      return reply.code(400).send({ error: 'Upload only supported for datasets with source type "upload"' });
    }

    let fileBuf: Buffer | null = null;
    let filename = 'data.jsonl';
    try {
      const part = await request.file();
      if (part) {
        fileBuf = await part.toBuffer();
        filename = part.filename || filename;
      }
    } catch (err) {
      fastify.log.warn(err);
    }

    if (!fileBuf || fileBuf.length === 0) {
      return reply.code(400).send({ error: 'No file provided. Send a multipart/form-data request with a file.' });
    }

    const lastVersion = await DatasetVersion.findOne({ datasetId: id }).sort({ createdAt: -1 }).lean();
    const nextTag = lastVersion ? `v${Date.now()}` : 'v1';

    const isCsv = filename.toLowerCase().endsWith('.csv');
    const buffer = isCsv ? csvToJsonl(fileBuf) : fileBuf;
    const storeFilename = isCsv ? filename.replace(/\.csv$/i, '.jsonl') : filename;

    try {
      const relativePath = await storeDatasetFile(id, nextTag, storeFilename, buffer);
      await Dataset.updateOne(
        { _id: id, orgId },
        { $set: { source: { type: 'upload', localPath: relativePath } } }
      );

      const result = await runIngestion(dataset._id as import('mongoose').Types.ObjectId, orgId);
      return reply.send({
        status: result.status,
        row_count: result.row_count,
        error_message: result.errorMessage,
        file_path: relativePath,
      });
    } catch (err) {
      const e = err as Error;
      fastify.log.warn(e);
      return reply.code(400).send({ error: e.message || 'Upload failed' });
    }
  });

  fastify.post<{ Params: { id: string } }>('/:id/ingest', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') {
      return reply.send({ status: 'ready', row_count: 100, message: 'Sandbox: mock ingestion' });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const dataset = await Dataset.findOne({ _id: id, orgId });
    if (!dataset) return reply.code(404).send({ error: 'Not found' });

    try {
      const result = await runIngestion(dataset._id as import('mongoose').Types.ObjectId, orgId);
      return reply.send({
        status: result.status,
        row_count: result.row_count,
        error_message: result.errorMessage,
      });
    } catch (err) {
      const e = err as Error;
      request.log.warn(e);
      return reply.code(400).send({ error: e.message || 'Ingestion failed' });
    }
  });

  fastify.get<{ Params: { id: string; versionId: string } }>('/:id/versions/:versionId/preview', async (request, reply) => {
    const env = getRequestEnvironment(request);
    if (env === 'sandbox') {
      return reply.send({
        rows: [
          { messages: [{ role: 'user', content: 'How do I reset password?' }, { role: 'assistant', content: 'Go to Settings > Security...' }] },
          { messages: [{ role: 'user', content: 'Refund?' }, { role: 'assistant', content: 'Please contact support@...' }] },
        ],
        total: 10200,
      });
    }
    return reply.send({ rows: [], total: 0 });
  });

  fastify.patch<{
    Params: { id: string };
    Body?: { name?: string; status?: string; row_count?: number; quality?: object };
  }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const body = request.body || {};

    if (env === 'sandbox') {
      return reply.send({
        id,
        name: body.name || 'Support chat v1',
        status: body.status || 'ready',
        source: { type: 'upload' },
        schema_ref: 'chat',
        row_count: body.row_count || 10200,
        quality: body.quality,
        created_at: new Date().toISOString(),
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const dataset = await Dataset.findOneAndUpdate(
      { _id: id, orgId },
      { $set: body as Record<string, unknown> },
      { new: true }
    ).lean();
    if (!dataset) return reply.code(404).send({ error: 'Not found' });
    const d = dataset as { _id: unknown; name: string; status: string; source?: object; schema_ref?: string; row_count?: number; quality?: object; createdAt?: Date };
    return reply.send({
      id: String(d._id),
      name: d.name,
      status: d.status,
      source: d.source || { type: 'upload' },
      schema_ref: d.schema_ref || 'chat',
      row_count: d.row_count,
      quality: d.quality,
      created_at: d.createdAt?.toISOString?.() || new Date().toISOString(),
    });
  });

  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') return reply.code(204).send();

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });
    const deleted = await Dataset.findOneAndDelete({ _id: id, orgId });
    if (!deleted) return reply.code(404).send({ error: 'Not found' });
    return reply.code(204).send();
  });
}
