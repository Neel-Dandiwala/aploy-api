import type { FastifyInstance } from 'fastify';
import OpenAI from 'openai';

const API_BASE = process.env.API_URL || 'http://localhost:4000';

const TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'create_project',
      description: 'Create a new training project. Call when the user wants to create or set up a project.',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Project name' },
          description: { type: 'string', description: 'Optional description' },
          base_model: { type: 'string', description: 'e.g. mistralai/Mistral-7B-v0.2, meta-llama/Llama-3.2-3B' },
          objective: { type: 'string', enum: ['sft', 'dpo', 'rlhf', 'continued_pretraining'], description: 'Training objective' },
        },
        required: ['name', 'base_model', 'objective'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_projects',
      description: 'List all projects. Call when user asks what projects exist or to see their projects.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'add_dataset',
      description: 'Create/add a new dataset. Call when user wants to add or create a dataset (upload or connect source).',
      parameters: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Dataset name' },
          source_type: { type: 'string', enum: ['upload', 's3', 'gcs'], description: 'Source type' },
          bucket: { type: 'string', description: 'Bucket name if s3/gcs' },
          prefix: { type: 'string', description: 'Optional prefix' },
          schema_ref: { type: 'string', description: 'e.g. chat, instruction', default: 'chat' },
        },
        required: ['name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_datasets',
      description: 'List all datasets.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'start_training',
      description: 'Start a training run. Call when user wants to start or run training.',
      parameters: {
        type: 'object',
        properties: {
          project_id: { type: 'string', description: 'Project ID' },
          dataset_version_id: { type: 'string', description: 'Dataset version ID', default: 'dsv_1' },
          epochs: { type: 'number', description: 'Number of epochs', default: 3 },
          lora_rank: { type: 'number', description: 'LoRA rank', default: 16 },
          compute_mode: { type: 'string', enum: ['auto', 'manual'], default: 'auto' },
        },
        required: ['project_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_runs',
      description: 'List training runs.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'deploy',
      description: 'Deploy a model version to an API endpoint. Call when user wants to deploy or ship their model.',
      parameters: {
        type: 'object',
        properties: {
          model_version_id: { type: 'string', description: 'Model version ID', default: 'mv_1' },
          type: { type: 'string', enum: ['api', 'export'], default: 'api' },
          region: { type: 'string', default: 'us-east-1' },
        },
        required: [],
      },
    },
  },
];

const SYSTEM_PROMPT = `You are the Aploy assistant. You help users create projects, add datasets, run training, and deploy models on the Aploy LLM training platform.

When the user asks to create something or do something (e.g. "create a DPO project for support chat", "add a dataset", "start training", "deploy my model"), use the appropriate tool. After running a tool, summarize what was done in a short, friendly reply and suggest the next step if relevant (e.g. "I created project X. Next you can add a dataset under Datasets, or I can add one for you.").

If the user asks what something means (e.g. "What is LoRA?", "What's the difference between SFT and DPO?", "What are epochs?"), answer in one or two short, plain-language sentences. Examples: LoRA = adapter size; higher can fit more nuance, default 16 is usually best. SFT = train on example conversations; DPO = train from good vs bad answer pairs; RLHF = train with human ratings. Epochs = how many times we go through the data; 3 is a good start.

When the user says they want to train or start training, suggest they use "Use recommended settings" on the Configure training page if they're not sure about epochs or LoRA rank.

If the user's request is vague, ask one short clarifying question (e.g. project name, base model) then call the tool. Prefer sensible defaults: base_model mistralai/Mistral-7B-v0.2, objective dpo for preference tuning, schema_ref chat for chat data.

You can list projects, datasets, and runs when the user asks what they have. Keep replies concise and actionable. Do not mention API keys or .env in the main flow; if they need to configure something technical, point them to Settings or the API Explorer.`;

interface CallOwnApiResult {
  status: number;
  data: unknown;
}

async function callOwnApi(
  method: string,
  path: string,
  body: object | null,
  cookie: string | undefined
): Promise<CallOwnApiResult> {
  const url = `${API_BASE}${path}`;
  const opts: RequestInit = {
    method,
    headers: { 'Content-Type': 'application/json', cookie: cookie || '' },
  };
  if (body && (method === 'POST' || method === 'PUT')) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  const text = await res.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

function getOpenAIClient(apiKey?: string): OpenAI {
  const key = apiKey || process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OpenAI API key required. Set OPENAI_API_KEY in .env or send openai_api_key in the request.');
  return new OpenAI({ apiKey: key });
}

interface ChatRequestBody {
  messages?: Array<{ role: string; content: string }>;
  openai_api_key?: string;
}

interface ToolArgs {
  name?: string;
  description?: string;
  base_model?: string;
  objective?: string;
  source_type?: string;
  bucket?: string;
  prefix?: string;
  schema_ref?: string;
  project_id?: string;
  dataset_version_id?: string;
  epochs?: number;
  lora_rank?: number;
  compute_mode?: string;
  model_version_id?: string;
  type?: string;
  region?: string;
}

export async function register(fastify: FastifyInstance): Promise<void> {
  fastify.post<{ Body?: ChatRequestBody }>('/', async (request, reply) => {
    try {
      const { messages = [], openai_api_key } = request.body || {};
      const cookie = request.headers.cookie;

      const client = getOpenAIClient(openai_api_key);

      const apiMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
        { role: 'system', content: SYSTEM_PROMPT },
        ...messages.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content || '' })),
      ];

      let response = await client.chat.completions.create({
        model: process.env.OPENAI_CHAT_MODEL || 'gpt-4o-mini',
        messages: apiMessages,
        tools: TOOLS,
        tool_choice: 'auto',
      });

      const actionsTaken: Array<{ action: string; result: unknown }> = [];
      let lastMessage = response.choices[0]?.message;

      while (lastMessage?.tool_calls?.length) {
        for (const tc of lastMessage.tool_calls) {
          const fn = (tc as { function?: { name?: string; arguments?: string } }).function;
          const name = fn?.name;
          let args: ToolArgs = {};
          try {
            args = JSON.parse(fn?.arguments || '{}') as ToolArgs;
          } catch {
            // ignore
          }

          let result: unknown;
          if (name === 'create_project') {
            const r = await callOwnApi(
              'POST',
              '/api/projects',
              {
                name: args.name,
                description: args.description,
                base_model: args.base_model || 'mistralai/Mistral-7B-v0.2',
                objective: args.objective || 'sft',
              },
              cookie
            );
            result = r.data;
            actionsTaken.push({ action: name, result: r.data });
          } else if (name === 'list_projects') {
            const r = await callOwnApi('GET', '/api/projects', null, cookie);
            result = r.data;
          } else if (name === 'add_dataset') {
            const source =
              args.source_type === 's3' || args.source_type === 'gcs'
                ? { type: args.source_type, bucket: args.bucket, prefix: args.prefix }
                : { type: 'upload' };
            const r = await callOwnApi(
              'POST',
              '/api/datasets',
              { name: args.name, source, schema_ref: args.schema_ref || 'chat' },
              cookie
            );
            result = r.data;
            actionsTaken.push({ action: name, result: r.data });
          } else if (name === 'list_datasets') {
            const r = await callOwnApi('GET', '/api/datasets', null, cookie);
            result = r.data;
          } else if (name === 'start_training') {
            const r = await callOwnApi(
              'POST',
              '/api/runs',
              {
                project_id: args.project_id,
                dataset_version_id: args.dataset_version_id || 'dsv_1',
                config: { epochs: args.epochs ?? 3, lora_rank: args.lora_rank ?? 16 },
                compute: { mode: args.compute_mode || 'auto' },
              },
              cookie
            );
            result = r.data;
            actionsTaken.push({ action: name, result: r.data });
          } else if (name === 'list_runs') {
            const r = await callOwnApi('GET', '/api/runs', null, cookie);
            result = r.data;
          } else if (name === 'deploy') {
            const r = await callOwnApi(
              'POST',
              '/api/deploy',
              {
                model_version_id: args.model_version_id || 'mv_1',
                type: args.type || 'api',
                config: { region: args.region || 'us-east-1' },
              },
              cookie
            );
            result = r.data;
            actionsTaken.push({ action: name, result: r.data });
          } else {
            result = { error: 'Unknown action: ' + name };
          }

          apiMessages.push(lastMessage as OpenAI.Chat.Completions.ChatCompletionAssistantMessageParam);
apiMessages.push({
          role: 'tool',
          tool_call_id: (tc as { id: string }).id,
          content: JSON.stringify(result),
        });
        }

        response = await client.chat.completions.create({
          model: process.env.OPENAI_CHAT_MODEL || 'gpt-4o-mini',
          messages: apiMessages,
          tools: TOOLS,
          tool_choice: 'auto',
        });
        lastMessage = response.choices[0]?.message;
      }

      const replyText = lastMessage?.content?.trim() || 'Done.';
      return reply.send({ reply: replyText, actions_taken: actionsTaken });
    } catch (err) {
      const e = err as Error & { code?: string };
      fastify.log.error(e);
      return reply.code(400).send({
        error: e.message || 'Chat failed',
        code: e.code === 'invalid_api_key' ? 'INVALID_OPENAI_KEY' : 'CHAT_ERROR',
      });
    }
  });
}
