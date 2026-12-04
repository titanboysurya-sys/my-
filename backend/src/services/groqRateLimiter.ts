import crypto from 'node:crypto';

export interface GroqModelRateState {
  cooldownUntil: number;
  dailyExhaustedUntil: number;
  tpmLimit: number | null;
  remainingTokens: number | null;
  tokensResetAt: number;
  remainingRequests: number | null;
  requestsResetAt: number;
  lastRequestAt: number;
}

export interface GroqModelSelection {
  model: string;
  waitMs: number;
  reason: 'ready' | 'spacing' | 'cooldown_wait';
}

/**
 * Estimates prompt token count conservatively for both ASCII (English) and
 * multi-byte scripts (Hindi Devanagari, Japanese, etc. which use ~2.5-3.5 tokens/word).
 */
export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  let asciiChars = 0;
  let nonAsciiChars = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) <= 127) {
      asciiChars++;
    } else {
      nonAsciiChars++;
    }
  }
  return Math.ceil(asciiChars / 3.6 + nonAsciiChars / 1.4) + 16;
}

/**
 * Parses Groq duration strings from headers (`retry-after`, `x-ratelimit-reset-tokens`,
 * `x-ratelimit-reset-requests`) or error bodies (`"Please try again in 8.42s"` / `"1m12.5s"` / `"450ms"`).
 */
export function parseGroqDurationMs(raw: string | null | undefined): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;

  // Plain numeric seconds (e.g. Retry-After: "12" or "4.5")
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return Math.ceil(Number(trimmed) * 1000);
  }

  // Compound Go-style durations: e.g. "2h3m4.5s", "1m12.3s", "7.66s", "450ms"
  let totalMs = 0;
  let matched = false;
  const tokenRegex = /(\d+(?:\.\d+)?)(ms|h|m|s)/gi;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(trimmed)) !== null) {
    matched = true;
    const val = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (unit === 'h') totalMs += val * 3600_000;
    else if (unit === 'm') totalMs += val * 60_000;
    else if (unit === 's') totalMs += val * 1000;
    else if (unit === 'ms') totalMs += val;
  }
  return matched ? Math.ceil(totalMs) : 0;
}

/**
 * Extracts a wait duration hint embedded in Groq 429 error text, e.g.
 * "Rate limit reached ... Please try again in 8.42s."
 */
export function parseWaitMsFromErrorBody(errText: string): number {
  if (!errText) return 0;
  const match = errText.match(/try again in\s+([0-9hms.]+)/i);
  if (!match?.[1]) return 0;
  return parseGroqDurationMs(match[1]);
}

/**
 * Parses numeric TPM ceiling from a Groq 413/429 message like "Limit 8000, Requested 10512".
 */
export function parseLimitTokensFromErrorBody(errText: string): number | null {
  if (!errText) return null;
  const match = errText.match(/limit\s+(\d{3,6})/i);
  if (!match?.[1]) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed >= 1000 ? parsed : null;
}

/**
 * Detects whether a Groq 429 error indicates daily quota exhaustion (TPD / RPD)
 * rather than a short per-minute (TPM / RPM) window.
 */
export function isGroqDailyLimitError(errText: string): boolean {
  const lower = (errText || '').toLowerCase();
  return (
    lower.includes('tokens per day') ||
    lower.includes('requests per day') ||
    lower.includes('(tpd)') ||
    lower.includes('(rpd)') ||
    lower.includes('daily limit')
  );
}

/**
 * Returns whether a Groq model is a reasoning model that benefits from `reasoning_effort: "low"`
 * so simple structured JSON tasks don't burn thousands of hidden reasoning tokens.
 */
export function isGroqReasoningModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return lower.includes('gpt-oss') || lower.includes('qwen3') || lower.includes('qwen-qwq') || lower.includes('deepseek-r1');
}

/**
 * Conservative default Free-Tier TPM ceilings (automatically refined live from Groq response headers).
 */
export function getDefaultSafeTpmForGroqModel(modelId: string): number {
  const lower = modelId.toLowerCase();
  if (lower.includes('llama-4-scout')) return 28_000;
  if (lower.includes('llama-3.3-70b')) return 11_500;
  if (lower.includes('gpt-oss-120b') || lower.includes('gpt-oss-20b')) return 7_600;
  if (lower.includes('qwen') || lower.includes('llama-3.1-8b') || lower.includes('llama-4-maverick')) {
    return 5_800;
  }
  return 6_000;
}

/**
 * Computes a safe `max_tokens` cap so `estimatedInputTokens + max_tokens` never triggers
 * Groq HTTP 413 ("Request too large for model ... Limit 8000/6000").
 */
export function computeSafeMaxTokensForGroq(
  modelId: string,
  estimatedInputTokens: number,
  requestedMaxTokens: number,
  knownTpmLimit?: number | null
): number {
  const effectiveTpm = Math.max(4000, knownTpmLimit || getDefaultSafeTpmForGroqModel(modelId));
  const headroom = Math.min(750, Math.round(effectiveTpm * 0.12));
  const maxByTpm = Math.max(450, effectiveTpm - estimatedInputTokens - headroom);
  return Math.max(450, Math.min(requestedMaxTokens, maxByTpm));
}

function keyFingerprint(apiKey: string): string {
  return crypto.createHash('sha256').update(apiKey.trim()).digest('hex').slice(0, 12);
}

/**
 * Per-API-key, per-model TPM/RPM governor for Groq.
 * Tracks live remaining token buckets, parses Retry-After / reset headers, avoids
 * spamming exhausted models, rotates across healthy models, and paces requests cleanly.
 */
export class GroqRateLimitTracker {
  private readonly modelStates = new Map<string, GroqModelRateState>();
  private readonly lastKeyRequestAt = new Map<string, number>();

  constructor(private readonly minKeySpacingMs = 950) {}

  private stateKey(apiKey: string, modelId: string): string {
    return `${keyFingerprint(apiKey)}::${modelId.toLowerCase()}`;
  }

  private getOrCreateState(apiKey: string, modelId: string): GroqModelRateState {
    const k = this.stateKey(apiKey, modelId);
    let state = this.modelStates.get(k);
    if (!state) {
      state = {
        cooldownUntil: 0,
        dailyExhaustedUntil: 0,
        tpmLimit: null,
        remainingTokens: null,
        tokensResetAt: 0,
        remainingRequests: null,
        requestsResetAt: 0,
        lastRequestAt: 0,
      };
      this.modelStates.set(k, state);
    }
    return state;
  }

  getKnownTpmLimit(apiKey: string, modelId: string): number | null {
    return this.getOrCreateState(apiKey, modelId).tpmLimit;
  }

  markRequestStarted(apiKey: string, modelId: string, now = Date.now()): void {
    const state = this.getOrCreateState(apiKey, modelId);
    state.lastRequestAt = now;
    this.lastKeyRequestAt.set(keyFingerprint(apiKey), now);
  }

  recordResponseHeaders(
    apiKey: string,
    modelId: string,
    headers: Pick<Headers, 'get'>,
    now = Date.now()
  ): void {
    const state = this.getOrCreateState(apiKey, modelId);

    const limitTokensRaw = headers.get('x-ratelimit-limit-tokens');
    if (limitTokensRaw && /^\d+$/.test(limitTokensRaw.trim())) {
      const parsed = Number(limitTokensRaw.trim());
      if (parsed >= 1000) state.tpmLimit = parsed;
    }

    const remTokensRaw = headers.get('x-ratelimit-remaining-tokens');
    if (remTokensRaw && /^\d+$/.test(remTokensRaw.trim())) {
      state.remainingTokens = Number(remTokensRaw.trim());
    }

    const resetTokensMs = parseGroqDurationMs(headers.get('x-ratelimit-reset-tokens'));
    if (resetTokensMs > 0) {
      state.tokensResetAt = now + resetTokensMs;
    }

    const remReqRaw = headers.get('x-ratelimit-remaining-requests');
    if (remReqRaw && /^\d+$/.test(remReqRaw.trim())) {
      state.remainingRequests = Number(remReqRaw.trim());
    }

    const resetReqMs = parseGroqDurationMs(headers.get('x-ratelimit-reset-requests'));
    if (resetReqMs > 0) {
      state.requestsResetAt = now + resetReqMs;
    }
  }

  recordRateLimitHit(
    apiKey: string,
    modelId: string,
    status: number,
    headers: Pick<Headers, 'get'>,
    errText: string,
    now = Date.now()
  ): { isDaily: boolean; waitMs: number } {
    this.recordResponseHeaders(apiKey, modelId, headers, now);
    const state = this.getOrCreateState(apiKey, modelId);

    if (status === 413) {
      const parsedLimit = parseLimitTokensFromErrorBody(errText);
      const tightened = parsedLimit
        ? Math.max(3500, Math.round(parsedLimit * 0.92))
        : Math.min(state.tpmLimit || 5800, 5200);
      state.tpmLimit = tightened;
      state.cooldownUntil = Math.max(state.cooldownUntil, now + 2000);
      return { isDaily: false, waitMs: 2000 };
    }

    if (isGroqDailyLimitError(errText)) {
      state.dailyExhaustedUntil = now + 15 * 60_000;
      state.cooldownUntil = state.dailyExhaustedUntil;
      return { isDaily: true, waitMs: 15 * 60_000 };
    }

    const retryAfterMs = parseGroqDurationMs(headers.get('retry-after'));
    const resetTokensMs = parseGroqDurationMs(headers.get('x-ratelimit-reset-tokens'));
    const bodyWaitMs = parseWaitMsFromErrorBody(errText);
    const rawWait = Math.max(retryAfterMs, bodyWaitMs, resetTokensMs > 0 && resetTokensMs <= 65_000 ? resetTokensMs : 0);
    const waitMs = Math.max(4000, Math.min(rawWait || 10_000, 55_000));

    state.cooldownUntil = Math.max(state.cooldownUntil, now + waitMs + 400);
    state.remainingTokens = 0;
    return { isDaily: false, waitMs: waitMs + 400 };
  }

  /**
   * Selects the healthiest Groq model from `candidates` that currently has enough TPM budget.
   * Spreads load across models when one is running low on tokens, and returns the exact
   * shortest wait time if all models are briefly cooling down.
   */
  pickBestModel(
    apiKey: string,
    candidates: string[],
    estimatedTotalTokens: number,
    excludedModels: Set<string>,
    now = Date.now()
  ): GroqModelSelection | null {
    const keyFp = keyFingerprint(apiKey);
    const lastKeyReq = this.lastKeyRequestAt.get(keyFp) || 0;
    const spacingWait = Math.max(0, lastKeyReq + this.minKeySpacingMs - now);

    const readyModels: Array<{ model: string; priorityIdx: number; score: number }> = [];
    let earliestWaiting: { model: string; waitMs: number } | null = null;

    for (let idx = 0; idx < candidates.length; idx++) {
      const model = candidates[idx];
      if (excludedModels.has(model)) continue;
      const state = this.getOrCreateState(apiKey, model);

      if (state.dailyExhaustedUntil > now) {
        continue;
      }

      // Compute when this model is ready (cooldown + token bucket + request bucket)
      let modelReadyAt = state.cooldownUntil;
      if (
        state.tokensResetAt > now &&
        state.remainingTokens !== null &&
        state.remainingTokens < estimatedTotalTokens
      ) {
        modelReadyAt = Math.max(modelReadyAt, state.tokensResetAt + 350);
      }
      if (
        state.requestsResetAt > now &&
        state.remainingRequests !== null &&
        state.remainingRequests <= 0
      ) {
        modelReadyAt = Math.max(modelReadyAt, state.requestsResetAt + 350);
      }

      if (modelReadyAt <= now) {
        const effectiveTpm = state.tpmLimit || getDefaultSafeTpmForGroqModel(model);
        const rem =
          state.tokensResetAt > now && state.remainingTokens !== null
            ? state.remainingTokens
            : effectiveTpm;
        // Prefer high remaining headroom and gentle rotation away from the model hit < 2s ago
        const recentlyHitPenalty = now - state.lastRequestAt < 2500 ? 1800 : 0;
        const rankBonus = Math.max(0, (candidates.length - idx) * 600);
        readyModels.push({
          model,
          priorityIdx: idx,
          score: rem + rankBonus - recentlyHitPenalty,
        });
      } else {
        const waitMs = modelReadyAt - now;
        if (!earliestWaiting || waitMs < earliestWaiting.waitMs) {
          earliestWaiting = { model, waitMs };
        }
      }
    }

    if (readyModels.length > 0) {
      readyModels.sort((a, b) => b.score - a.score || a.priorityIdx - b.priorityIdx);
      return {
        model: readyModels[0].model,
        waitMs: spacingWait,
        reason: spacingWait > 0 ? 'spacing' : 'ready',
      };
    }

    if (earliestWaiting) {
      return {
        model: earliestWaiting.model,
        waitMs: Math.max(spacingWait, earliestWaiting.waitMs),
        reason: 'cooldown_wait',
      };
    }

    return null;
  }

  resetForTests(): void {
    this.modelStates.clear();
    this.lastKeyRequestAt.clear();
  }
}

export const sharedGroqRateLimiter = new GroqRateLimitTracker();
