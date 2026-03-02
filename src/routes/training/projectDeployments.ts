import type { FastifyInstance } from 'fastify';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { Project } from '../../models/Project';
import { ModelVersion } from '../../models/ModelVersion';
import { Deployment } from '../../models/Deployment';

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.get<{ Params: { id: string } }>('/:id/deployments', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;

    if (env === 'sandbox') {
      return reply.send({
        deployments: [
          { id: 'dep_1', model_version_id: 'mv_1', status: 'ready', endpoint_url: 'https://api.aploy.io/v1/models/mv_1/invoke', created_at: new Date().toISOString() },
        ],
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });

    const project = await Project.findOne({ _id: id, orgId }).lean();
    if (!project) return reply.code(404).send({ error: 'Not found' });

    const modelVersions = await ModelVersion.find({ projectId: id }).lean();
    const mvIds = modelVersions.map((m) => String((m as { _id: unknown })._id));
    if (mvIds.length === 0) return reply.send({ deployments: [] });

    const deployments = await Deployment.find({ modelVersionId: { $in: mvIds }, orgId }).sort({ createdAt: -1 }).lean();
    return reply.send({
      deployments: deployments.map((d) => ({
        id: String((d as { _id: unknown })._id),
        model_version_id: (d as { modelVersionId: string }).modelVersionId,
        status: (d as { status: string }).status,
        endpoint_url: (d as { endpoint_url?: string | null }).endpoint_url,
        created_at: (d as { createdAt?: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
      })),
    });
  });
}
