/**
 * Error recovery for training runs. Implements loop guards and AI-assisted fixes.
 */

const MAX_AUTO_FIX_ATTEMPTS = 3;
const MAX_SCRIPT_VERSIONS = 5;
const SAME_ERROR_THRESHOLD = 2;

export interface RecoveryContext {
  runId: string;
  projectId: string;
  scriptVersionId?: string;
  error: string;
  attemptCount: number;
  scriptVersionCount: number;
  recentErrors: string[];
}

export interface RecoveryResult {
  shouldRetry: boolean;
  suggestedConfig?: Record<string, unknown>;
  suggestedCodeChange?: string;
  escalationMessage?: string;
}

export function canAutoRecover(ctx: RecoveryContext, autoFixEnabled: boolean): boolean {
  if (!autoFixEnabled) return false;
  if (ctx.attemptCount >= MAX_AUTO_FIX_ATTEMPTS) return false;
  if (ctx.scriptVersionCount >= MAX_SCRIPT_VERSIONS) return false;

  const sameErrorCount = ctx.recentErrors.filter((e) =>
    normalizeError(e) === normalizeError(ctx.error)
  ).length;
  if (sameErrorCount >= SAME_ERROR_THRESHOLD) return false;

  return true;
}

function normalizeError(err: string): string {
  return err
    .toLowerCase()
    .replace(/\d+/g, 'N')
    .replace(/\s+/g, ' ')
    .slice(0, 100);
}

export function getRecoveryResult(ctx: RecoveryContext, autoFixEnabled: boolean): RecoveryResult {
  if (!canAutoRecover(ctx, autoFixEnabled)) {
    return {
      shouldRetry: false,
      escalationMessage: `We tried ${ctx.attemptCount} times and couldn't fix. Please review the error and script.`,
    };
  }

  const err = ctx.error.toLowerCase();

  if (err.includes('oom') || err.includes('out of memory')) {
    return {
      shouldRetry: true,
      suggestedConfig: { batch_size: 2 },
    };
  }

  if (err.includes('learning rate') || err.includes('nan')) {
    return {
      shouldRetry: true,
      suggestedConfig: { learning_rate: 5e-5 },
    };
  }

  return {
    shouldRetry: true,
    suggestedConfig: { epochs: Math.max(1, 2) },
  };
}
