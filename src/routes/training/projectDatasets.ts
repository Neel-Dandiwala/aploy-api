import type { FastifyInstance } from 'fastify';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { Project } from '../../models/Project';
import { ProjectDataset } from '../../models/ProjectDataset';
import { Dataset } from '../../models/Dataset';
import { DatasetVersion } from '../../models/DatasetVersion';

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.get<{ Params: { id: string } }>('/:id/datasets', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') {
      return reply.send({
        datasets: [
          { id: 'ds_1', name: 'Support chat v1', status: 'ready', row_count: 10200, versions: [{ id: 'dsv_1', tag: 'v1', status: 'ready' }] },
        ],
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });

    const project = await Project.findOne({ _id: id, orgId }).lean();
    if (!project) return reply.code(404).send({ error: 'Not found' });

    const links = await ProjectDataset.find({ projectId: id, orgId }).lean();
    const datasetIds = links.map((l) => (l as { datasetId: unknown }).datasetId);

    const datasets = await Dataset.find({ _id: { $in: datasetIds }, orgId }).lean();
    const versionsByDataset = await DatasetVersion.find({ datasetId: { $in: datasetIds } }).sort({ createdAt: -1 }).lean();

    const result = datasets.map((d) => {
      const doc = d as { _id: unknown; name: string; status?: string; row_count?: number };
      const versions = versionsByDataset
        .filter((v) => String((v as { datasetId: unknown }).datasetId) === String(doc._id))
        .slice(0, 5)
        .map((v) => ({
          id: String((v as { _id: unknown })._id),
          tag: (v as { tag?: string }).tag || 'v1',
          status: (v as { status: string }).status,
        }));
      return {
        id: String(doc._id),
        name: doc.name,
        status: doc.status || 'unknown',
        row_count: doc.row_count,
        versions,
      };
    });

    return reply.send({ datasets: result });
  });

  fastify.post<{
    Params: { id: string };
    Body?: { dataset_id: string };
  }>('/:id/datasets', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const { dataset_id } = request.body || {};

    if (!dataset_id) return reply.code(400).send({ error: 'dataset_id is required' });

    if (env === 'sandbox') {
      return reply.code(201).send({ id: 'pd_1', project_id: id, dataset_id });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id) || !isValidObjectId(dataset_id)) return reply.code(404).send({ error: 'Not found' });

    const project = await Project.findOne({ _id: id, orgId }).lean();
    if (!project) return reply.code(404).send({ error: 'Not found' });

    const dataset = await Dataset.findOne({ _id: dataset_id, orgId }).lean();
    if (!dataset) return reply.code(404).send({ error: 'Dataset not found' });

    const existing = await ProjectDataset.findOne({ projectId: id, datasetId: dataset_id }).lean();
    if (existing) return reply.code(409).send({ error: 'Dataset already linked to this project' });

    const link = await ProjectDataset.create({
      orgId,
      projectId: id,
      datasetId: dataset_id,
    });

    return reply.code(201).send({
      id: String(link._id),
      project_id: id,
      dataset_id,
    });
  });

  fastify.delete<{ Params: { id: string }; Querystring: { dataset_id: string } }>('/:id/datasets', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const { dataset_id } = request.query || {};

    if (!dataset_id) return reply.code(400).send({ error: 'dataset_id query param is required' });

    if (env === 'sandbox') return reply.code(204).send();

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id) || !isValidObjectId(dataset_id)) return reply.code(404).send({ error: 'Not found' });

    const deleted = await ProjectDataset.findOneAndDelete({ projectId: id, datasetId: dataset_id, orgId });
    if (!deleted) return reply.code(404).send({ error: 'Link not found' });

    return reply.code(204).send();
  });
}
