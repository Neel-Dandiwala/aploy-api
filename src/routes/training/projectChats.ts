import type { FastifyInstance } from 'fastify';
import axios from 'axios';
import OpenAI from 'openai';
import { getRequestEnvironment, getOrgId, isValidObjectId } from '../../lib/env';
import { Project } from '../../models/Project';
import { Chat } from '../../models/Chat';
import { ChatMessage } from '../../models/ChatMessage';
import { ProjectDataset } from '../../models/ProjectDataset';

const API_BASE = process.env.API_URL || 'http://localhost:4000';

const PROJECT_CHAT_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'generate_training_script',
      description: 'Generate a training script and config based on the conversation. Call when the user has described their dataset, goals, and desired results.',
      parameters: {
        type: 'object',
        properties: {
          dataset_id: { type: 'string', description: 'Dataset ID to use' },
          dataset_version_id: { type: 'string', description: 'Dataset version ID', default: 'dsv_1' },
          config: {
            type: 'object',
            properties: {
              epochs: { type: 'number', default: 3 },
              lora_rank: { type: 'number', default: 16 },
              batch_size: { type: 'number', default: 4 },
              learning_rate: { type: 'number', default: 5e-5 },
            },
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_project_datasets',
      description: 'List datasets linked to this project.',
      parameters: { type: 'object', properties: {} },
    },
  },
];

const GUIDED_PROMPTS = [
  { label: 'Attach dataset', prompt: 'I want to use a dataset for this project. How do I attach one?' },
  { label: 'Define goal', prompt: 'Help me define what I want to achieve with this model.' },
  { label: 'Pick evaluation metric', prompt: 'What evaluation metrics should I use for my training?' },
  { label: 'Generate script', prompt: 'Generate a training script based on my linked datasets and goals.' },
];

function getOpenAIClient(apiKey?: string): OpenAI {
  const key = process.env.OPENAI_API_KEY || apiKey;
  if (!key) throw new Error('OpenAI API key required. Set OPENAI_API_KEY or send openai_api_key.');
  return new OpenAI({ apiKey: key });
}

export async function register(fastify: FastifyInstance): Promise<void> {
  /** List chats for a project */
  fastify.get<{ Params: { id: string } }>('/:id/chats', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const chatId = (request.query as { chat_id?: string }).chat_id;

    if (env === 'sandbox') {
      if (chatId) {
        return reply.send({
          messages: [
            { id: 'm1', role: 'assistant', content: 'Describe your dataset and what you want to achieve. I\'ll help generate a training script.', created_at: new Date().toISOString() },
          ],
        });
      }
      return reply.send({
        chats: [
          { id: 'chat_1', title: 'New chat', created_at: new Date().toISOString(), last_message_preview: null },
        ],
        guided_prompts: GUIDED_PROMPTS,
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });

    const project = await Project.findOne({ _id: id, orgId }).lean();
    if (!project) return reply.code(404).send({ error: 'Not found' });

    if (chatId) {
      const chat = await Chat.findOne({ _id: chatId, projectId: id, orgId }).lean();
      if (!chat) return reply.code(404).send({ error: 'Chat not found' });
      const messages = await ChatMessage.find({ chatId }).sort({ createdAt: 1 }).lean();
      return reply.send({
        messages: messages.map((m) => ({
          id: String((m as { _id: unknown })._id),
          role: (m as { role: string }).role,
          content: (m as { content: string }).content,
          created_at: (m as { createdAt?: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
        })),
      });
    }

    const chats = await Chat.find({ projectId: id, orgId }).sort({ createdAt: -1 }).lean();
    const withPreview = await Promise.all(
      chats.map(async (c) => {
        const last = await ChatMessage.findOne({ chatId: (c as { _id: unknown })._id })
          .sort({ createdAt: -1 })
          .lean();
        return {
          id: String((c as { _id: unknown })._id),
          title: (c as { title?: string }).title || 'New chat',
          created_at: (c as { createdAt?: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
          last_message_preview: last ? ((last as { content: string }).content || '').slice(0, 80) : null,
        };
      })
    );
    return reply.send({
      chats: withPreview,
      guided_prompts: GUIDED_PROMPTS,
    });
  });

  /** Create chat or add message: POST with { content, chat_id? } */
  fastify.post<{
    Params: { id: string };
    Body?: { content: string; chat_id?: string; openai_api_key?: string };
  }>('/:id/chats', async (request, reply) => {
    const env = getRequestEnvironment(request);
    const { id } = request.params;
    const { content, chat_id, openai_api_key } = request.body || {};

    if (!content || typeof content !== 'string' || !content.trim()) {
      return reply.code(400).send({ error: 'Content is required' });
    }

    if (env === 'sandbox') {
      return reply.send({
        chat: { id: 'chat_1', title: 'New chat', created_at: new Date().toISOString() },
        user_message: { id: 'm1', role: 'user', content: content.trim(), created_at: new Date().toISOString() },
        assistant_message: {
          id: 'm2',
          role: 'assistant',
          content: 'In production, I would analyze your request and suggest a training script. Link a dataset to this project and describe your goals.',
          created_at: new Date().toISOString(),
        },
      });
    }

    const orgId = getOrgId(request);
    if (!orgId || !isValidObjectId(id)) return reply.code(404).send({ error: 'Not found' });

    const project = await Project.findOne({ _id: id, orgId }).lean();
    if (!project) return reply.code(404).send({ error: 'Not found' });

    const p = project as { _id: unknown; name: string; description?: string; base_model: string; objective: string };

    let chat: { _id: unknown; title?: string; createdAt?: Date };
    if (chat_id && isValidObjectId(chat_id)) {
      const existing = await Chat.findOne({ _id: chat_id, projectId: id, orgId });
      if (!existing) return reply.code(404).send({ error: 'Chat not found' });
      chat = existing;
    } else {
      chat = await Chat.create({
        orgId,
        projectId: id,
        title: content.trim().slice(0, 50) || 'New chat',
      });
    }

    const userMsg = await ChatMessage.create({
      chatId: chat._id,
      role: 'user',
      content: content.trim(),
    });

    const existingMessages = await ChatMessage.find({ chatId: chat._id }).sort({ createdAt: 1 }).lean();
    const projectDatasets = await ProjectDataset.find({ projectId: id, orgId })
      .populate('datasetId')
      .lean();
    const datasetNames = projectDatasets
      .map((pd) => {
        const ds = (pd as { datasetId?: { name?: string; _id?: unknown } }).datasetId;
        return ds ? `${(ds as { name: string }).name} (${(ds as { _id: unknown })._id})` : null;
      })
      .filter(Boolean)
      .join(', ');

    const projectContext = `Project: ${p.name}. Base model: ${p.base_model}. Objective: ${p.objective}. ${p.description ? `Description: ${p.description}` : ''}
Linked datasets: ${datasetNames || 'None yet. User can link datasets from the Datasets tab.'}

Help the user choose a dataset, configure training (epochs, LoRA rank, etc.), and describe desired results. When ready, use generate_training_script to produce a Python training script and config.`;

    const systemContent = `You are the Aploy project assistant. You help users configure training for this project. ${projectContext}
Keep replies concise. When the user has described their dataset and goals, generate a training script.`;

    const apiMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: systemContent },
      ...existingMessages.map((m) => ({
        role: (m as { role: string }).role as 'user' | 'assistant' | 'system',
        content: (m as { content: string }).content,
      })),
      { role: 'user', content: content.trim() },
    ];

    try {
      const client = getOpenAIClient(openai_api_key);
      let response = await client.chat.completions.create({
        model: process.env.OPENAI_CHAT_MODEL || 'gpt-4o-mini',
        messages: apiMessages,
        tools: PROJECT_CHAT_TOOLS,
        tool_choice: 'auto',
      });

      let lastMessage = response.choices[0]?.message;
      const actionsTaken: Array<{ action: string; result: unknown }> = [];

      while (lastMessage?.tool_calls?.length) {
        for (const tc of lastMessage.tool_calls) {
          const fn = (tc as { function?: { name?: string; arguments?: string } }).function;
          const name = fn?.name;
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(fn?.arguments || '{}') as Record<string, unknown>;
          } catch {
            // ignore
          }

          let result: unknown;
          const cookie = request.headers.cookie;

          if (name === 'generate_training_script') {
            const config = (args.config as Record<string, unknown>) || {};
            const defaultScript = `# Training script - DPO fine-tuning
# Generated for ${p.base_model}
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer
# Add your training loop here
# Config: epochs=${config.epochs ?? 3}, lora_rank=${config.lora_rank ?? 16}
`;
            const scriptRes = await axios.post(
              `${API_BASE}/api/projects/${id}/scripts`,
              {
                code: defaultScript,
                config: {
                  epochs: config.epochs ?? 3,
                  lora_rank: config.lora_rank ?? 16,
                  batch_size: config.batch_size ?? 4,
                  learning_rate: config.learning_rate ?? 5e-5,
                },
                dataset_version_id: args.dataset_version_id || 'dsv_1',
                source: 'ai_chat',
                change_summary: 'Generated from project chat assistant',
              },
              { headers: { cookie: cookie || '', 'Content-Type': 'application/json' }, validateStatus: () => true }
            );
            result = scriptRes.data;
            actionsTaken.push({ action: name, result: scriptRes.data });
          } else if (name === 'list_project_datasets') {
            const dsList = projectDatasets.map((pd) => {
              const ds = (pd as { datasetId?: { name?: string; _id?: unknown } }).datasetId;
              return ds ? { id: String((ds as { _id: unknown })._id), name: (ds as { name: string }).name } : null;
            }).filter(Boolean);
            result = { datasets: dsList };
          } else {
            result = { error: 'Unknown action' };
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
          tools: PROJECT_CHAT_TOOLS,
          tool_choice: 'auto',
        });
        lastMessage = response.choices[0]?.message;
      }

      const assistantContent = lastMessage?.content?.trim() || 'Done.';
      const assistantMsg = await ChatMessage.create({
        chatId: chat._id,
        role: 'assistant',
        content: assistantContent,
      });

      return reply.send({
        chat: {
          id: String(chat._id),
          title: chat.title || 'New chat',
          created_at: (chat as { createdAt?: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
        },
        user_message: {
          id: String(userMsg._id),
          role: 'user',
          content: userMsg.content,
          created_at: (userMsg as unknown as { createdAt: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
        },
        assistant_message: {
          id: String(assistantMsg._id),
          role: 'assistant',
          content: assistantMsg.content,
          created_at: (assistantMsg as unknown as { createdAt: Date }).createdAt?.toISOString?.() || new Date().toISOString(),
          actions: actionsTaken,
        },
      });
    } catch (err) {
      const e = err as Error;
      fastify.log.error(e);
      await ChatMessage.create({
        chatId: chat._id,
        role: 'assistant',
        content: `Sorry, I encountered an error: ${e.message}. Please try again.`,
      });
      return reply.code(400).send({
        error: e.message || 'Chat failed',
        code: 'CHAT_ERROR',
      });
    }
  });
}
