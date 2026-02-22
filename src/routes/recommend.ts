import type { FastifyInstance } from 'fastify';

interface RecommendContext {
  model_size?: string;
  region?: string;
  base_model?: string;
  objective?: string;
  dataset_rows?: number;
}

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.get('/base-models', async (_request, reply) => {
    return reply.send({ base_models: [...RECOMMENDED_BASE_MODELS] });
  });

  fastify.post<{ Body?: { goal?: string; context?: RecommendContext } }>('/', async (request, reply) => {
    const { goal = 'training', context = {} } = request.body || {};
    const { model_size, region, base_model, objective, dataset_rows } = context;

    if (goal === 'deployment') {
      const modelSize = model_size || '7B';
      const isLarge = ['70B', '72B'].some((s) => String(modelSize).includes(s));
      return reply.send({
        config: {
          runtime: 'vLLM',
          instance_type: isLarge ? '4x A100 80GB' : '1x A100 40GB',
          replicas: 1,
          region: region || 'us-east-1',
          max_batch_size: 32,
          scale_to_zero_after_min: 10,
        },
        packages: ['vLLM', 'transformers', 'torch'],
        rationale: `For ${modelSize} we recommend vLLM for continuous batching. ${isLarge ? 'Multi-GPU' : 'Single A100 40GB'} fits this size. Region ${region || 'us-east-1'} selected.`,
      });
    }

    const rows = Number(dataset_rows) || 10000;
    const obj = objective || 'dpo';
    const loraRank = rows < 50000 ? 16 : 32;
    const batchSize = rows < 20000 ? 4 : 8;
    return reply.send({
      config: {
        lora_rank: loraRank,
        batch_size: batchSize,
        learning_rate: 5e-5,
        epochs: 3,
        eval_split: 0.05,
      },
      packages: ['peft', 'transformers', 'datasets', 'trl', 'accelerate'],
      rationale: `For ${obj} with ~${rows.toLocaleString()} examples we suggest LoRA rank ${loraRank} and batch size ${batchSize}. Packages: peft (LoRA), trl (DPO/RLHF), accelerate (distributed).`,
    });
  });

  fastify.post<{ Body?: { goal?: string } }>('/configure', async (request, reply) => {
    const { goal } = request.body || {};
    const rec =
      goal === 'deployment'
        ? { config: { runtime: 'vLLM', instance_type: '1x A100 40GB', region: 'us-east-1' }, rationale: 'Default deployment.' }
        : { config: { lora_rank: 16, batch_size: 4, epochs: 3 }, rationale: 'Default training.' };
    return reply.send({
      ...rec,
      aploy_config: rec.config,
      warnings: [],
    });
  });
}
