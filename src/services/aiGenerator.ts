/**
 * AI generator service. Produces training scripts and config from project context.
 * On failure events, produces patches/new versions.
 */

export interface ProjectContext {
  projectId: string;
  projectName: string;
  baseModel: string;
  objective: string;
  description?: string;
  datasetIds: string[];
  datasetNames: string[];
  lastChatMessages: Array<{ role: string; content: string }>;
  desiredMetrics?: string[];
}

export interface GenerateResult {
  code: string;
  config: Record<string, unknown>;
  change_summary: string;
}

export interface FixContext {
  projectId: string;
  baseModel: string;
  currentCode: string;
  currentConfig: Record<string, unknown>;
  currentVersion: number;
  error: string;
  errorSignature: string;
  logs: string[];
}

export interface FixResult {
  code: string;
  config: Record<string, unknown>;
  change_summary: string;
  suggestedReason: string;
}

/**
 * Generate script and config from project context.
 * In production, would call an LLM. Here we produce a sensible default.
 */
export function generateScript(ctx: ProjectContext): GenerateResult {
  const { baseModel, objective, datasetNames } = ctx;
  const config = {
    epochs: 3,
    lora_rank: 16,
    batch_size: 4,
    learning_rate: 5e-5,
  };

  const code = `# Training script
# Generated for ${baseModel}
# Objective: ${objective}
# Datasets: ${datasetNames.length ? datasetNames.join(', ') : 'none'}

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

# Add your training loop here
# Config: epochs=${config.epochs}, lora_rank=${config.lora_rank}, batch_size=${config.batch_size}
`;

  return {
    code,
    config,
    change_summary: `Generated initial script for ${baseModel} (${objective})`,
  };
}

/**
 * Produce a fix (patch) for a failed run.
 * Uses heuristics; in production would call an LLM with logs + error.
 */
export function generateFix(ctx: FixContext): FixResult {
  const { currentCode, currentConfig, error } = ctx;
  const err = error.toLowerCase();

  let config = { ...currentConfig };
  let reason = 'Adjusted config based on error';

  if (err.includes('oom') || err.includes('out of memory')) {
    config = { ...config, batch_size: Math.max(1, ((config.batch_size as number) || 4) - 2) };
    reason = 'Reduced batch_size to avoid OOM';
  } else if (err.includes('learning rate') || err.includes('nan')) {
    config = { ...config, learning_rate: 5e-5 };
    reason = 'Adjusted learning_rate to stabilize training';
  } else {
    config = { ...config, epochs: Math.max(1, ((config.epochs as number) || 3) - 1) };
    reason = 'Reduced epochs as fallback';
  }

  return {
    code: currentCode,
    config,
    change_summary: reason,
    suggestedReason: reason,
  };
}
