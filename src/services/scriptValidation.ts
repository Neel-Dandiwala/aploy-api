export interface ValidationIssue {
  code: string;
  message: string;
  severity: 'error' | 'warning';
  line?: number;
}

export interface ScriptValidationResult {
  passed: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  checks: {
    blocked_imports: boolean;
    blocked_calls: boolean;
    config_sanity: boolean;
    dataset_compatibility: boolean;
  };
}

export interface ScriptValidationInput {
  code: string;
  config?: Record<string, unknown>;
  datasetSchemaRef?: string;
}

const BLOCKED_IMPORTS: Array<{ pattern: RegExp; code: string; message: string }> = [
  { pattern: /^\s*import\s+subprocess\b/m, code: 'BLOCKED_IMPORT', message: 'subprocess import is blocked by execution policy' },
  { pattern: /^\s*from\s+subprocess\s+import\b/m, code: 'BLOCKED_IMPORT', message: 'subprocess import is blocked by execution policy' },
  { pattern: /^\s*import\s+socket\b/m, code: 'BLOCKED_IMPORT', message: 'socket import is blocked by execution policy' },
  { pattern: /^\s*from\s+socket\s+import\b/m, code: 'BLOCKED_IMPORT', message: 'socket import is blocked by execution policy' },
  { pattern: /^\s*import\s+telnetlib\b/m, code: 'BLOCKED_IMPORT', message: 'telnetlib import is blocked by execution policy' },
  { pattern: /^\s*from\s+telnetlib\s+import\b/m, code: 'BLOCKED_IMPORT', message: 'telnetlib import is blocked by execution policy' },
];

const BLOCKED_CALLS: Array<{ pattern: RegExp; code: string; message: string }> = [
  { pattern: /\bos\.system\s*\(/m, code: 'BLOCKED_CALL', message: 'os.system is blocked by execution policy' },
  { pattern: /\beval\s*\(/m, code: 'BLOCKED_CALL', message: 'eval() is blocked by execution policy' },
  { pattern: /\bexec\s*\(/m, code: 'BLOCKED_CALL', message: 'exec() is blocked by execution policy' },
  { pattern: /\b__import__\s*\(/m, code: 'BLOCKED_CALL', message: '__import__ is blocked by execution policy' },
  { pattern: /pip\s+install\s+/m, code: 'BLOCKED_DEP_INSTALL', message: 'Runtime dependency installation is not allowed in scripts' },
];

function findLineNumber(code: string, pattern: RegExp): number | undefined {
  const match = code.match(pattern);
  if (!match || match.index == null) return undefined;
  const before = code.slice(0, match.index);
  return before.split('\n').length;
}

function validateConfig(config: Record<string, unknown> | undefined): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const epochs = config?.epochs;
  const batchSize = config?.batch_size;
  const loraRank = config?.lora_rank;
  const learningRate = config?.learning_rate;

  if (epochs !== undefined && (typeof epochs !== 'number' || !Number.isFinite(epochs) || epochs <= 0)) {
    issues.push({
      code: 'INVALID_CONFIG',
      message: 'epochs must be a positive number',
      severity: 'error',
    });
  }
  if (batchSize !== undefined && (typeof batchSize !== 'number' || !Number.isFinite(batchSize) || batchSize <= 0)) {
    issues.push({
      code: 'INVALID_CONFIG',
      message: 'batch_size must be a positive number',
      severity: 'error',
    });
  }
  if (loraRank !== undefined && (typeof loraRank !== 'number' || !Number.isFinite(loraRank) || loraRank <= 0)) {
    issues.push({
      code: 'INVALID_CONFIG',
      message: 'lora_rank must be a positive number',
      severity: 'error',
    });
  }
  if (
    learningRate !== undefined &&
    (typeof learningRate !== 'number' || !Number.isFinite(learningRate) || learningRate <= 0 || learningRate > 1)
  ) {
    issues.push({
      code: 'INVALID_CONFIG',
      message: 'learning_rate must be a number between 0 and 1',
      severity: 'error',
    });
  }

  return issues;
}

function validateDatasetCompatibility(code: string, datasetSchemaRef?: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!datasetSchemaRef) return issues;

  if (datasetSchemaRef === 'chat') {
    const touchesChatShape = /\bmessages\b|\bconversation\b|\bprompt\b|\bcompletion\b/m.test(code);
    if (!touchesChatShape) {
      issues.push({
        code: 'SCHEMA_WARNING',
        message: 'Dataset schema is chat but script does not appear to reference chat-like fields',
        severity: 'warning',
      });
    }
  }

  if (/\bwhile\s+True\s*:/m.test(code)) {
    issues.push({
      code: 'RUNTIME_WARNING',
      message: 'Found "while True" loop; ensure your script exits with bounded work',
      severity: 'warning',
    });
  }

  return issues;
}

export function validateTrainingScript(input: ScriptValidationInput): ScriptValidationResult {
  const code = (input.code || '').trim();
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (!code) {
    errors.push({
      code: 'EMPTY_SCRIPT',
      message: 'Script code cannot be empty',
      severity: 'error',
    });
  }

  for (const rule of BLOCKED_IMPORTS) {
    if (rule.pattern.test(code)) {
      errors.push({
        code: rule.code,
        message: rule.message,
        severity: 'error',
        line: findLineNumber(code, rule.pattern),
      });
    }
  }

  for (const rule of BLOCKED_CALLS) {
    if (rule.pattern.test(code)) {
      errors.push({
        code: rule.code,
        message: rule.message,
        severity: 'error',
        line: findLineNumber(code, rule.pattern),
      });
    }
  }

  for (const issue of validateConfig(input.config)) {
    if (issue.severity === 'error') errors.push(issue);
    else warnings.push(issue);
  }

  for (const issue of validateDatasetCompatibility(code, input.datasetSchemaRef)) {
    if (issue.severity === 'error') errors.push(issue);
    else warnings.push(issue);
  }

  return {
    passed: errors.length === 0,
    errors,
    warnings,
    checks: {
      blocked_imports: !errors.some((e) => e.code === 'BLOCKED_IMPORT'),
      blocked_calls: !errors.some((e) => e.code === 'BLOCKED_CALL' || e.code === 'BLOCKED_DEP_INSTALL'),
      config_sanity: !errors.some((e) => e.code === 'INVALID_CONFIG'),
      dataset_compatibility: !errors.some((e) => e.code === 'SCHEMA_INCOMPATIBLE'),
    },
  };
}
