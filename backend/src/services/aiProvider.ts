import { sanitizeErrorMessage } from '../config/env.js';
import { getSupabaseAdmin } from '../db/supabase.js';
import { assertSafeExternalUrl } from '../security/urlGuard.js';
import {
  DEFAULT_GROQ_MODEL,
  GROQ_BASE_URL,
  resolveUserProviderKey,
} from './credentialService.js';
import {
  VIDEO_VISUAL_INSTRUCTIONS_END,
  VIDEO_VISUAL_INSTRUCTIONS_START,
  VOICEOVER_SCRIPT_END,
  VOICEOVER_SCRIPT_START,
  formatDelimitedScriptDocument,
  parseDelimitedScriptSections,
  sanitizeSpokenNarration,
} from './narrationSanitizer.js';
import {
  buildMultiSpeakerScriptPromptInstructions,
  parseMultiSpeakerDialogueTurns,
  stripMultiSpeakerLabelsForSubtitles,
  type VoiceCastConfig,
} from './multiSpeakerService.js';
import {
  isModelRetiredOrUnsupportedError,
  markGeminiTextModelRetired,
  markGroqModelRetired,
  resolveActiveGeminiTextModels,
  resolveActiveGroqModels,
} from './modelResolver.js';
import {
  computeSafeMaxTokensForGroq,
  estimateTokenCount,
  isGroqReasoningModel,
  sharedGroqRateLimiter,
} from './groqRateLimiter.js';

export type LLMProviderName = 'gemini' | 'groq' | 'openai_compatible';

export interface TopicResearchInput {
  niche: string;
  language: string;
  audienceCountry: string;
  contentStyle: string;
  durationSeconds: number;
  topicType: 'evergreen' | 'trending' | 'news';
  count: number;
  avoidedTopics?: string[];
  preferredTopics?: string[];
  recentTopics?: string[];
}

export interface ResearchReference {
  title: string;
  source: string;
  url: string;
  publishedAt: string;
}

export interface VerifiedWikipediaFact {
  title: string;
  url: string;
  summary: string;
  language: string;
}

export interface ScriptVerificationResult {
  verified: boolean;
  confidenceScore: number;
  factCheckPassed: boolean;
  storyCompletePassed: boolean;
  clarityPassed: boolean;
  hasExactDatePlaceWhoOutcome: boolean;
  issues: string[];
  correctedFactsNote: string;
  attemptsUsed: number;
}

export interface TopicSuggestion {
  topic: string;
  angle: string;
  whyNow: string;
  references: ResearchReference[];
}

export interface GeneratedScript {
  titleIdea: string;
  hook: string;
  narrationText: string;
  fullScript: string;
  visualInstructions?: string;
  ending: string;
  callToAction: string;
  wordCount: number;
}

export interface GeneratedScene {
  sceneNumber: number;
  narration: string;
  estimatedDuration: number;
  visualDescription: string;
  primaryKeyword: string;
  alternativeKeywords: string[];
  mediaTypePreference: 'video' | 'image';
  transition: string;
  subtitleText: string;
}

export interface GeneratedSeoMetadata {
  title: string;
  description: string;
  tags: string[];
  hashtags: string[];
  categoryId: string;
  thumbnailHeadline: string;
  thumbnailVisualPrompt: string;
}

export interface GenerateJsonOptions {
  maxOutputTokens?: number;
}

export interface AIProviderClient {
  readonly name: string;
  generateJson<T>(
    systemPrompt: string,
    userPrompt: string,
    options?: GenerateJsonOptions
  ): Promise<T>;
}

const NICHE_RSS_FEEDS: Record<string, string[]> = {
  'AI News': [
    'https://techcrunch.com/category/artificial-intelligence/feed/',
    'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml',
  ],
  Technology: [
    'https://feeds.arstechnica.com/arstechnica/technology-lab',
    'https://techcrunch.com/feed/',
  ],
  Science: [
    'https://www.sciencedaily.com/rss/top/science.xml',
    'https://www.nasa.gov/rss/dyn/breaking_news.rss',
  ],
  Business: ['https://feeds.bbci.co.uk/news/business/rss.xml'],
  Finance: ['https://feeds.bbci.co.uk/news/business/rss.xml'],
  default: [
    'https://feeds.bbci.co.uk/news/world/rss.xml',
    'https://feeds.npr.org/1001/rss.xml',
  ],
};

/**
 * Fetches verified RSS headlines + dates + links so news/trending research never hallucinates facts.
 */
export async function fetchVerifiedRssItems(
  niche: string,
  maxItems = 8
): Promise<ResearchReference[]> {
  const feeds = NICHE_RSS_FEEDS[niche] || NICHE_RSS_FEEDS.default;
  const collected: ResearchReference[] = [];

  for (const feedUrl of feeds) {
    try {
      const safeUrl = assertSafeExternalUrl(feedUrl, 'rss');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(safeUrl.toString(), {
        headers: { 'User-Agent': 'AutoTubeStudio/1.0 (+https://autotubestudio.app)' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) continue;

      const xml = await res.text();
      const itemRegex = /<(?:item|entry)[\s\S]*?<\/(?:item|entry)>/gi;
      const matches = xml.match(itemRegex) || [];

      for (const block of matches.slice(0, maxItems)) {
        const title = extractXmlTag(block, 'title');
        const link = extractXmlTag(block, 'link') || extractHrefAttr(block);
        const pubDate =
          extractXmlTag(block, 'pubDate') ||
          extractXmlTag(block, 'updated') ||
          new Date().toISOString();

        if (title && link && link.startsWith('https://')) {
          collected.push({
            title: cleanXmlText(title),
            source: safeUrl.hostname,
            url: link.trim(),
            publishedAt: pubDate.trim(),
          });
        }
        if (collected.length >= maxItems) break;
      }
    } catch {
      // Continue with other feeds if one feed times out
    }
    if (collected.length >= maxItems) break;
  }

  return collected;
}

function extractXmlTag(xml: string, tag: string): string {
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = xml.match(regex);
  return match?.[1] || '';
}

function extractHrefAttr(xml: string): string {
  const match = xml.match(/<link[^>]*href=["'](https:\/\/[^"']+)["']/i);
  return match?.[1] || '';
}

function cleanXmlText(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

const FACTUAL_HISTORICAL_NICHE_RE =
  /\b(history|historical|facts?|stories|story|documentary|science|educational|biography|mystery|crime|war|space|ancient|india|world)\b/i;

export function isFactualHistoricalNiche(niche: string, contentStyle = ''): boolean {
  return FACTUAL_HISTORICAL_NICHE_RE.test(`${niche} ${contentStyle}`);
}

export function mergeResearchReferences(...lists: Array<ResearchReference[] | undefined>): ResearchReference[] {
  const seen = new Set<string>();
  const merged: ResearchReference[] = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const ref of list) {
      if (!ref || typeof ref.url !== 'string' || !ref.url.trim()) continue;
      const key = ref.url.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({
        title: String(ref.title || '').trim(),
        source: String(ref.source || 'reference').trim(),
        url: ref.url.trim(),
        publishedAt: String(ref.publishedAt || '').trim(),
      });
    }
  }
  return merged;
}

export function wikipediaFactsToResearchReferences(facts: VerifiedWikipediaFact[]): ResearchReference[] {
  return facts.map((f) => ({
    title: f.title,
    source: `${f.language}.wikipedia.org`,
    url: f.url,
    publishedAt: 'Verified Encyclopedia Summary',
  }));
}

async function queryWikipediaHost(
  wikiLang: string,
  searchQuery: string,
  maxResults: number
): Promise<VerifiedWikipediaFact[]> {
  const cleanQuery = searchQuery.trim().slice(0, 140);
  if (cleanQuery.length < 2) return [];

  const searchUrl = assertSafeExternalUrl(
    `https://${wikiLang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      cleanQuery
    )}&utf8=&format=json&srlimit=${Math.min(Math.max(1, maxResults * 2), 6)}`,
    'rss'
  );

  const collected: VerifiedWikipediaFact[] = [];
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    const searchRes = await fetch(searchUrl.toString(), {
      headers: { 'User-Agent': 'AutoTubeStudio/1.0 (+https://autotubestudio.app)' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!searchRes.ok) return [];

    const searchJson = (await searchRes.json()) as {
      query?: { search?: Array<{ title?: string }> };
    };
    const titles = (searchJson?.query?.search || [])
      .map((item) => String(item.title || '').trim())
      .filter(Boolean)
      .slice(0, maxResults + 2);

    for (const title of titles) {
      if (collected.length >= maxResults) break;
      try {
        const slug = encodeURIComponent(title.replace(/\s+/g, '_'));
        const summaryUrl = assertSafeExternalUrl(
          `https://${wikiLang}.wikipedia.org/api/rest_v1/page/summary/${slug}`,
          'rss'
        );
        const sCtrl = new AbortController();
        const sTimer = setTimeout(() => sCtrl.abort(), 5500);
        const summaryRes = await fetch(summaryUrl.toString(), {
          headers: { 'User-Agent': 'AutoTubeStudio/1.0 (+https://autotubestudio.app)' },
          signal: sCtrl.signal,
        });
        clearTimeout(sTimer);
        if (!summaryRes.ok) continue;

        const summaryData = (await summaryRes.json()) as {
          type?: string;
          title?: string;
          extract?: string;
          content_urls?: { desktop?: { page?: string } };
        };
        if (summaryData.type === 'disambiguation') continue;
        const extract = String(summaryData.extract || '').trim();
        if (extract.length < 40) continue;

        const pageUrl =
          summaryData.content_urls?.desktop?.page ||
          `https://${wikiLang}.wikipedia.org/wiki/${slug}`;
        const validatedPageUrl = assertSafeExternalUrl(pageUrl, 'rss').toString();

        collected.push({
          title: String(summaryData.title || title).trim(),
          url: validatedPageUrl,
          summary: extract.slice(0, 950),
          language: wikiLang,
        });
      } catch {
        // Skip single summary failure gracefully
      }
    }
  } catch {
    return [];
  }

  return collected;
}

/**
 * Queries Wikipedia's official Search & REST Summary APIs (validated via SSRF URL guard)
 * to ground historical & true-story scripts in verified dates, locations, people, and outcomes.
 */
export async function fetchVerifiedWikipediaFacts(
  query: string,
  language = 'en',
  maxResults = 3
): Promise<VerifiedWikipediaFact[]> {
  const cleanQuery = query.trim();
  if (cleanQuery.length < 2) return [];

  const normalizedLang = (language || 'en').trim().toLowerCase();
  const primaryWikiLang =
    normalizedLang.startsWith('hi') && !normalizedLang.includes('inglish')
      ? 'hi'
      : 'en';

  // Always prefer English Wikipedia too for historical detail depth when primary is non-English
  const primaryFacts = await queryWikipediaHost(primaryWikiLang, cleanQuery, maxResults);
  if (primaryWikiLang === 'en' || primaryFacts.length >= maxResults) {
    return primaryFacts.slice(0, maxResults);
  }

  const englishFacts = await queryWikipediaHost(
    'en',
    cleanQuery,
    Math.max(1, maxResults - primaryFacts.length)
  );
  const seenUrls = new Set(primaryFacts.map((f) => f.url.toLowerCase()));
  const combined = [...primaryFacts];
  for (const ef of englishFacts) {
    if (!seenUrls.has(ef.url.toLowerCase())) {
      seenUrls.add(ef.url.toLowerCase());
      combined.push(ef);
    }
  }
  return combined.slice(0, maxResults);
}

class GeminiAIProvider implements AIProviderClient {
  readonly name = 'gemini';
  private readonly preferredModel?: string;

  constructor(private readonly apiKey: string, model?: string) {
    const clean = (model || '').trim();
    this.preferredModel = clean && clean.toLowerCase() !== 'auto' ? clean : undefined;
  }

  async generateJson<T>(
    systemPrompt: string,
    userPrompt: string,
    options?: GenerateJsonOptions
  ): Promise<T> {
    const candidates = (
      await resolveActiveGeminiTextModels(this.apiKey, this.preferredModel)
    ).slice(0, 4);
    const maxOutputTokens = options?.maxOutputTokens
      ? Math.min(8192, Math.max(512, options.maxOutputTokens))
      : 8192;
    const errors: string[] = [];
    let sawRateLimit = false;

    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i];
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (res.ok) {
        const payload = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) {
          errors.push(`${model}: empty response`);
          continue;
        }
        return parseJsonLoose<T>(rawText);
      }

      const errText = await res.text().catch(() => '');
      if (res.status === 401 || res.status === 403) {
        throw new Error('Invalid Gemini API key. Update your key in API Settings.');
      }

      if (isModelRetiredOrUnsupportedError(res.status, errText)) {
        console.warn(
          `[AutoTube AI] Gemini model "${model}" retired/unsupported (${res.status}); auto-switching to next active model.`
        );
        markGeminiTextModelRetired(this.apiKey, model);
        errors.push(`${model}: retired/unsupported (${res.status})`);
        continue;
      }

      if (res.status === 429) {
        sawRateLimit = true;
        errors.push(`${model}: HTTP 429`);
        // Try another active Gemini model (e.g. flash-lite) before falling over to Groq
        if (i + 1 < candidates.length) {
          continue;
        }
        throw new Error('Gemini API quota or rate limit exceeded (HTTP 429).');
      }

      throw new Error(
        `Gemini request failed on ${model} (${res.status}): ${sanitizeErrorMessage(errText)}`
      );
    }

    if (sawRateLimit) {
      throw new Error('Gemini API quota or rate limit exceeded (HTTP 429).');
    }
    throw new Error(`Gemini request failed across active models (${errors.join('; ')})`);
  }
}

class OpenAICompatibleProvider implements AIProviderClient {
  readonly name = 'openai_compatible';
  private readonly baseUrl: string;
  private readonly model: string;

  constructor(
    private readonly apiKey: string,
    baseUrl = 'https://api.openai.com/v1',
    model = 'gpt-4o-mini'
  ) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.model = model;
  }

  async generateJson<T>(
    systemPrompt: string,
    userPrompt: string,
    options?: GenerateJsonOptions
  ): Promise<T> {
    const maxTokens = options?.maxOutputTokens
      ? Math.min(8192, Math.max(512, options.maxOutputTokens))
      : 4096;
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.7,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      if (res.status === 429) {
        throw new Error('AI provider rate limit exceeded (HTTP 429).');
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error('Invalid AI provider API key.');
      }
      throw new Error(`AI provider error (${res.status})`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawText = data.choices?.[0]?.message?.content;
    if (!rawText) {
      throw new Error('AI provider returned empty completion.');
    }
    return parseJsonLoose<T>(rawText);
  }
}

export class GroqAIProvider implements AIProviderClient {
  readonly name = 'groq';
  private readonly preference: string;

  constructor(private readonly apiKey: string, preference = DEFAULT_GROQ_MODEL) {
    this.preference = (preference || DEFAULT_GROQ_MODEL).trim();
  }

  private async requestGroqChat(
    model: string,
    systemPrompt: string,
    userPrompt: string,
    opts: { useJsonObjectFormat: boolean; maxTokens: number; useLowReasoning: boolean }
  ): Promise<Response> {
    const body: Record<string, unknown> = {
      model,
      temperature: 0.65,
      max_tokens: opts.maxTokens,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    };
    if (opts.useJsonObjectFormat) {
      body.response_format = { type: 'json_object' };
    }
    if (opts.useLowReasoning) {
      body.reasoning_effort = 'low';
    }
    sharedGroqRateLimiter.markRequestStarted(this.apiKey, model);
    return fetch(`${GROQ_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });
  }

  async generateJson<T>(
    systemPrompt: string,
    userPrompt: string,
    options?: GenerateJsonOptions
  ): Promise<T> {
    const ensuredSystem = /json/i.test(systemPrompt)
      ? systemPrompt
      : `${systemPrompt}\nReturn strictly valid JSON.`;
    const candidates = (await resolveActiveGroqModels(this.apiKey, this.preference)).slice(0, 8);
    const estimatedInputTokens = estimateTokenCount(ensuredSystem) + estimateTokenCount(userPrompt);
    const requestedMaxTokens = options?.maxOutputTokens
      ? Math.min(4096, Math.max(500, options.maxOutputTokens))
      : 2048;
    const estimatedTotalTokens = estimatedInputTokens + Math.min(requestedMaxTokens, 1600);

    const errors: string[] = [];
    const excludedModels = new Set<string>();
    const transientRateLimitedModels = new Set<string>();
    let sawRateLimit = false;
    let cooldownWaits = 0;
    const maxCooldownWaits = 2;
    const maxAttempts = Math.max(candidates.length + 3, 10);

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      let selection = sharedGroqRateLimiter.pickBestModel(
        this.apiKey,
        candidates,
        estimatedTotalTokens,
        excludedModels
      );

      // If every model tried so far only hit short-term TPM/RPM cooldown (not daily limit),
      // unlock those transient models so we can wait cleanly for the earliest token refill window.
      if (!selection && transientRateLimitedModels.size > 0 && cooldownWaits < maxCooldownWaits) {
        for (const m of transientRateLimitedModels) {
          excludedModels.delete(m);
        }
        transientRateLimitedModels.clear();
        selection = sharedGroqRateLimiter.pickBestModel(
          this.apiKey,
          candidates,
          estimatedTotalTokens,
          excludedModels
        );
      }

      if (!selection) {
        break;
      }

      if (selection.waitMs > 0) {
        if (selection.reason === 'cooldown_wait') {
          if (selection.waitMs > 42_000 || cooldownWaits >= maxCooldownWaits) {
            sawRateLimit = true;
            break;
          }
          cooldownWaits++;
          console.warn(
            `[AutoTube AI] Groq TPM pacing: waiting ${(selection.waitMs / 1000).toFixed(1)}s for "${selection.model}" bucket refill...`
          );
        }
        await new Promise((r) => setTimeout(r, selection.waitMs));
      }

      const model = selection.model;
      const safeMaxTokens = computeSafeMaxTokensForGroq(
        model,
        estimatedInputTokens,
        requestedMaxTokens,
        sharedGroqRateLimiter.getKnownTpmLimit(this.apiKey, model)
      );
      let useJsonFormat = true;
      let useLowReasoning = isGroqReasoningModel(model);

      let res = await this.requestGroqChat(model, ensuredSystem, userPrompt, {
        useJsonObjectFormat: useJsonFormat,
        maxTokens: safeMaxTokens,
        useLowReasoning,
      });
      sharedGroqRateLimiter.recordResponseHeaders(this.apiKey, model, res.headers);

      // Handle 400 quirks (unsupported reasoning_effort, strict json_validate_failed, or retired model)
      if (res.status === 400) {
        const firstErr = await res.text().catch(() => '');
        if (isModelRetiredOrUnsupportedError(res.status, firstErr)) {
          console.warn(
            `[AutoTube AI] Groq model "${model}" retired/decommissioned; auto-switching to next active model.`
          );
          markGroqModelRetired(this.apiKey, model);
          excludedModels.add(model);
          errors.push(`${model}: retired (${res.status})`);
          continue;
        }
        if (/reasoning_effort/i.test(firstErr) && useLowReasoning) {
          useLowReasoning = false;
          res = await this.requestGroqChat(model, ensuredSystem, userPrompt, {
            useJsonObjectFormat: useJsonFormat,
            maxTokens: safeMaxTokens,
            useLowReasoning: false,
          });
          sharedGroqRateLimiter.recordResponseHeaders(this.apiKey, model, res.headers);
        }
        if (res.status === 400) {
          const secondErr = await res.text().catch(() => firstErr);
          if (/json_validate_failed|response_format/i.test(secondErr)) {
            useJsonFormat = false;
            res = await this.requestGroqChat(model, ensuredSystem, userPrompt, {
              useJsonObjectFormat: false,
              maxTokens: safeMaxTokens,
              useLowReasoning,
            });
            sharedGroqRateLimiter.recordResponseHeaders(this.apiKey, model, res.headers);
          } else {
            excludedModels.add(model);
            errors.push(`${model}: HTTP 400 (${sanitizeErrorMessage(secondErr)})`);
            continue;
          }
        }
      }

      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const rawText = data.choices?.[0]?.message?.content;
        if (!rawText) {
          excludedModels.add(model);
          errors.push(`${model}: empty completion`);
          continue;
        }
        try {
          return parseJsonLoose<T>(rawText);
        } catch {
          excludedModels.add(model);
          errors.push(`${model}: malformed JSON output`);
          continue;
        }
      }

      if (res.status === 401 || res.status === 403) {
        throw new Error('Invalid Groq API key. Update your key in API Settings.');
      }

      const errText = await res.text().catch(() => '');
      if (isModelRetiredOrUnsupportedError(res.status, errText)) {
        console.warn(
          `[AutoTube AI] Groq model "${model}" retired/unavailable (${res.status}); auto-switching to next active model.`
        );
        markGroqModelRetired(this.apiKey, model);
        excludedModels.add(model);
        errors.push(`${model}: retired (${res.status})`);
        continue;
      }

      if (res.status === 413) {
        sawRateLimit = true;
        sharedGroqRateLimiter.recordRateLimitHit(this.apiKey, model, 413, res.headers, errText);
        excludedModels.add(model);
        errors.push(`${model}: HTTP 413 (request exceeded model TPM ceiling)`);
        console.warn(
          `[AutoTube AI] Groq model "${model}" returned HTTP 413 (TPM ceiling); switching to higher-TPM model.`
        );
        continue;
      }

      if (res.status === 429) {
        sawRateLimit = true;
        const hit = sharedGroqRateLimiter.recordRateLimitHit(
          this.apiKey,
          model,
          429,
          res.headers,
          errText
        );
        excludedModels.add(model);
        if (!hit.isDaily) {
          transientRateLimitedModels.add(model);
        }
        errors.push(`${model}: HTTP 429 (${hit.isDaily ? 'daily' : `${Math.round(hit.waitMs / 1000)}s cooldown`})`);
        continue;
      }

      excludedModels.add(model);
      errors.push(`${model}: HTTP ${res.status} (${sanitizeErrorMessage(errText)})`);
    }

    if (sawRateLimit) {
      throw new Error('Groq API quota or rate limit exceeded (HTTP 429).');
    }
    throw new Error(`Groq request failed across active models (${errors.join('; ')})`);
  }
}

export function isFailoverEligibleError(err: unknown): boolean {
  const msg = sanitizeErrorMessage(err).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('413') ||
    msg.includes('too large') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('resource_exhausted') ||
    msg.includes('retired') ||
    msg.includes('decommission') ||
    msg.includes('deprecated') ||
    msg.includes('temporarily unavailable') ||
    msg.includes('empty response') ||
    msg.includes('empty completion') ||
    msg.includes('(500)') ||
    msg.includes('(502)') ||
    msg.includes('(503)') ||
    msg.includes('(504)') ||
    msg.includes('timeout')
  );
}

/**
 * Wraps multiple configured AI providers so HTTP 429 / quota exhaustion on one provider
 * (e.g., Gemini Free Tier after 3-4 videos) seamlessly fails over to the next configured provider
 * (e.g., Groq) without aborting the pipeline.
 */
export class FallbackAIProvider implements AIProviderClient {
  readonly name: string;

  constructor(private readonly providers: AIProviderClient[]) {
    this.name = providers.map((p) => p.name).join('>');
  }

  async generateJson<T>(
    systemPrompt: string,
    userPrompt: string,
    options?: GenerateJsonOptions
  ): Promise<T> {
    const errors: string[] = [];
    for (let i = 0; i < this.providers.length; i++) {
      const provider = this.providers[i];
      try {
        return await provider.generateJson<T>(systemPrompt, userPrompt, options);
      } catch (err) {
        const msg = sanitizeErrorMessage(err);
        errors.push(`${provider.name}: ${msg}`);
        const hasNext = i + 1 < this.providers.length;
        if (hasNext && isFailoverEligibleError(err)) {
          console.warn(
            `[AutoTube AI] ${provider.name} hit limit/transient error (${msg}); failing over to ${this.providers[i + 1].name}.`
          );
          continue;
        }
        throw err;
      }
    }
    throw new Error(`All configured AI providers failed (${errors.join(' | ')})`);
  }
}

export function parseJsonLoose<T>(text: string): T {
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error('Could not parse JSON from model response.');
  }
}

async function resolvePreferredLLMFromProfile(userId: string): Promise<LLMProviderName | null> {
  try {
    const supabase = getSupabaseAdmin();
    const { data } = await supabase
      .from('profiles')
      .select('preferences')
      .eq('user_id', userId)
      .maybeSingle();
    const prefs = (data?.preferences as Record<string, unknown>) || {};
    const pref = String(prefs.script_provider || prefs.research_provider || '').trim().toLowerCase();
    if (pref === 'groq' || pref === 'gemini' || pref === 'openai_compatible') {
      return pref;
    }
  } catch {
    // Non-fatal: fall back to default provider priority
  }
  return null;
}

export async function createAIProviderForUser(
  userId: string,
  preferred?: LLMProviderName
): Promise<AIProviderClient> {
  const selectedPrimary = preferred || (await resolvePreferredLLMFromProfile(userId)) || 'gemini';
  const defaultOrder: LLMProviderName[] = ['groq', 'gemini', 'openai_compatible'];
  const ordered: LLMProviderName[] = [
    selectedPrimary,
    ...defaultOrder.filter((p) => p !== selectedPrimary),
  ];

  const resolvedClients: AIProviderClient[] = [];
  for (const name of ordered) {
    const cred = await resolveUserProviderKey(userId, name);
    if (!cred) continue;
    if (name === 'groq') {
      resolvedClients.push(
        new GroqAIProvider(cred.apiKey, String(cred.providerConfig.model || DEFAULT_GROQ_MODEL))
      );
    } else if (name === 'openai_compatible') {
      resolvedClients.push(
        new OpenAICompatibleProvider(
          cred.apiKey,
          String(cred.providerConfig.base_url || 'https://api.openai.com/v1'),
          String(cred.providerConfig.model || 'gpt-4o-mini')
        )
      );
    } else {
      resolvedClients.push(
        new GeminiAIProvider(
          cred.apiKey,
          typeof cred.providerConfig.model === 'string' ? cred.providerConfig.model : undefined
        )
      );
    }
  }

  if (resolvedClients.length === 1) {
    return resolvedClients[0];
  }
  if (resolvedClients.length > 1) {
    return new FallbackAIProvider(resolvedClients);
  }

  throw new Error(
    'No AI provider key configured. Add your Groq or Gemini API key in Settings -> AI Providers & API Keys.'
  );
}

export interface LanguageMeta {
  code: string;
  name: string;
  ttsName: string;
  scriptInstruction: string;
}

const LANGUAGE_MAP: Record<string, LanguageMeta> = {
  en: {
    code: 'en',
    name: 'English',
    ttsName: 'English',
    scriptInstruction: 'Write strictly in natural, fluent English.',
  },
  hi: {
    code: 'hi',
    name: 'Hindi (Devanagari)',
    ttsName: 'Hindi',
    scriptInstruction:
      'Write strictly in natural spoken Hindi using Devanagari script (हिंदी). Do NOT write sentences in English; only keep unavoidable brand/tech names.',
  },
  hinglish: {
    code: 'hinglish',
    name: 'Hinglish (Hindi in Roman script)',
    ttsName: 'Hindi',
    scriptInstruction:
      'Write strictly in natural conversational Hindi written in Roman/Latin script (Hinglish, e.g. "Aaj hum janenge ki..."). Do NOT write pure English and do NOT use Devanagari characters.',
  },
  es: {
    code: 'es',
    name: 'Spanish',
    ttsName: 'Spanish',
    scriptInstruction: 'Write strictly in natural, engaging Spanish (Español). Do NOT write in English.',
  },
  fr: {
    code: 'fr',
    name: 'French',
    ttsName: 'French',
    scriptInstruction: 'Write strictly in natural, engaging French (Français). Do NOT write in English.',
  },
  de: {
    code: 'de',
    name: 'German',
    ttsName: 'German',
    scriptInstruction: 'Write strictly in natural, engaging German (Deutsch). Do NOT write in English.',
  },
  ja: {
    code: 'ja',
    name: 'Japanese',
    ttsName: 'Japanese',
    scriptInstruction: 'Write strictly in natural Japanese (日本語). Do NOT write in English.',
  },
  pt: {
    code: 'pt',
    name: 'Portuguese',
    ttsName: 'Portuguese',
    scriptInstruction: 'Write strictly in natural Portuguese (Português). Do NOT write in English.',
  },
};

export function resolveLanguageMeta(rawCode: string): LanguageMeta {
  const normalized = (rawCode || 'en').trim().toLowerCase();
  if (LANGUAGE_MAP[normalized]) return LANGUAGE_MAP[normalized];
  if (normalized.startsWith('hi') && normalized.includes('inglish')) return LANGUAGE_MAP.hinglish;
  if (normalized.startsWith('hi') || normalized.includes('hindi')) return LANGUAGE_MAP.hi;
  if (normalized.startsWith('es') || normalized.includes('span')) return LANGUAGE_MAP.es;
  if (normalized.startsWith('fr') || normalized.includes('fren')) return LANGUAGE_MAP.fr;
  if (normalized.startsWith('de') || normalized.includes('germ')) return LANGUAGE_MAP.de;
  if (normalized.startsWith('ja') || normalized.includes('japan')) return LANGUAGE_MAP.ja;
  if (normalized.startsWith('pt') || normalized.includes('portug')) return LANGUAGE_MAP.pt;
  if (normalized.startsWith('en') || normalized.includes('engl')) return LANGUAGE_MAP.en;
  return {
    code: normalized,
    name: rawCode.trim() || 'English',
    ttsName: rawCode.trim() || 'English',
    scriptInstruction: `Write strictly in natural ${rawCode.trim() || 'English'}. Do NOT switch to another language.`,
  };
}

/**
 * Calculates target spoken word count range based on video duration (~2.3 words/sec).
 */
export function targetWordRangeForDuration(durationSeconds: number): { min: number; max: number } {
  const min = Math.max(35, Math.round(durationSeconds * 2.1));
  const max = Math.max(min + 15, Math.round(durationSeconds * 2.75));
  return { min, max };
}

export async function researchTopicsWithAI(
  ai: AIProviderClient,
  input: TopicResearchInput
): Promise<{ suggestions: TopicSuggestion[]; verifiedReferences: ResearchReference[] }> {
  const lang = resolveLanguageMeta(input.language);
  const rssItems =
    input.topicType === 'news' || input.topicType === 'trending' || input.niche === 'AI News'
      ? await fetchVerifiedRssItems(input.niche, 8)
      : [];

  let wikiFacts: VerifiedWikipediaFact[] = [];
  if (
    rssItems.length === 0 &&
    (isFactualHistoricalNiche(input.niche, input.contentStyle) ||
      (input.preferredTopics && input.preferredTopics.length > 0))
  ) {
    const querySeed =
      input.preferredTopics && input.preferredTopics.length > 0
        ? input.preferredTopics[0]
        : `${input.niche} famous real event history`;
    wikiFacts = await fetchVerifiedWikipediaFacts(querySeed, input.language, 3);
  }
  const combinedRefs = mergeResearchReferences(rssItems, wikipediaFactsToResearchReferences(wikiFacts));

  const systemPrompt = `You are a factual YouTube content strategist.
CRITICAL LANGUAGE RULE: ${lang.scriptInstruction} All suggested topic titles, angles, and whyNow explanations MUST be written in ${lang.name} (even if RSS or Wikipedia reference titles are in English).
VERIFIABLE REAL-STORY SELECTION RULES:
- Never invent breaking news, statistics, dates, people, or fake historical events.
- Pick a SPECIFIC, well-documented, verifiable real event, person, invention, rescue, or true story that has a clear Year/Date, Location, Key Person/Entity, and Clear Outcome (Parinaam) — NEVER vague generic listicles or clickbait ("5 weird facts about nothing") unless requested.
- Honor preferredTopics closely when provided, and STRICTLY EXCLUDE every subject in avoidedTopics or avoidRepeatingRecentTopics.
- When source references are supplied, cite their exact URLs and source names. Return strictly valid JSON.`;

  const userPrompt = JSON.stringify({
    task: 'Suggest high-retention, 100% factually verifiable YouTube video topics',
    niche: input.niche,
    targetLanguageCode: lang.code,
    targetLanguageName: lang.name,
    languageRequirement: lang.scriptInstruction,
    audienceCountry: input.audienceCountry,
    contentStyle: input.contentStyle,
    durationSeconds: input.durationSeconds,
    topicType: input.topicType,
    count: Math.min(Math.max(1, input.count), 10),
    preferredTopics: input.preferredTopics || [],
    avoidedTopics: input.avoidedTopics || [],
    avoidRepeatingRecentTopics: (input.recentTopics || []).slice(0, 20),
    verifiedNewsSources: rssItems,
    verifiedEncyclopediaSources: wikiFacts,
    requiredJsonSchema: {
      suggestions: [
        {
          topic: `string (specific real verifiable event/story, MUST be in ${lang.name})`,
          angle: `string (clear beginning-to-outcome narrative angle with year/place if historical, MUST be in ${lang.name})`,
          whyNow: `string (MUST be in ${lang.name})`,
          references: [{ title: 'string', source: 'string', url: 'string', publishedAt: 'string' }],
        },
      ],
    },
  });

  const result = await ai.generateJson<{ suggestions: TopicSuggestion[] }>(
    systemPrompt,
    userPrompt,
    { maxOutputTokens: 1600 }
  );
  return {
    suggestions: Array.isArray(result.suggestions) ? result.suggestions : [],
    verifiedReferences: combinedRefs,
  };
}

export function shouldUseChronologicalTrueStoryBlueprint(params: {
  niche: string;
  contentStyle: string;
  hookStyle?: string;
}): boolean {
  if (params.hookStyle === 'story_arc') return true;
  if (params.hookStyle === 'standard') return false;
  return (
    params.contentStyle === 'storytelling' ||
    params.contentStyle === 'documentary' ||
    isFactualHistoricalNiche(params.niche, params.contentStyle)
  );
}

export async function generateScriptWithAI(
  ai: AIProviderClient,
  params: {
    topic: string;
    niche: string;
    language: string;
    contentStyle: string;
    durationSeconds: number;
    tone?: string;
    hookStyle?: 'viral_retention' | 'story_arc' | 'standard';
    references?: ResearchReference[];
    factualGroundings?: VerifiedWikipediaFact[];
    previousVerificationFeedback?: string[];
    voiceCast?: VoiceCastConfig | null;
    seriesContext?: string;
  }
): Promise<GeneratedScript> {
  const words = targetWordRangeForDuration(params.durationSeconds);
  const lang = resolveLanguageMeta(params.language);
  const hookStyle = params.hookStyle || 'viral_retention';
  const useTrueStoryBlueprint = shouldUseChronologicalTrueStoryBlueprint({
    niche: params.niche,
    contentStyle: params.contentStyle,
    hookStyle,
  });
  const hasMultiSpeakerCast = Boolean(
    params.voiceCast?.enabled && params.voiceCast.members.length >= 2
  );

  const retentionRules = useTrueStoryBlueprint
    ? `CHRONOLOGICAL TRUE-STORY / HISTORICAL NARRATIVE BLUEPRINT (MANDATORY):
Write a crystal-clear, concise-yet-detailed true story in STRICT chronological order (Beginning -> Struggle/Action -> Clear Final Outcome) so ANY listener understands the entire real event effortlessly:
1. CRISP HUMAN HOOK (1 short line): Open with the core shocking or emotional real moment (e.g., "58 घंटे तक कुएँ में फँसी रही मासूम बच्ची!"). BANNED fluff: "Did you know", "क्या आप जानते हैं", "आज हम बात करेंगे", "तो चलिए शुरू करते हैं".
2. EMPATHY SETUP (1 short line): Put the listener right inside the stakes ("सोचिए, एक छोटी-सी बच्ची...").
3. EXACT FACTUAL ANCHOR: Clearly name the EXACT YEAR / DATE, EXACT COUNTRY / CITY / PLACE, EXACT REAL PERSON(S), and WHAT HAPPENED ("1987 में अमेरिका के टेक्सास में दो साल की जेसिका..."). NEVER hide key facts behind vague mystery ("एक बार", "किसी शहर में") when real facts are known.
4. STRUGGLE & EFFORT / ACTION: Explain clearly in 2-4 crisp sentences why the situation was difficult, what concrete effort/action happened, and accurate duration/numbers.
5. EXACT OUTCOME / RESULT (परिणाम / Parinaam — NON-NEGOTIABLE): Explicitly reveal the true ending and outcome ("आखिरकार, बचावकर्मियों ने जेसिका को सुरक्षित बाहर निकाल लिया..."). NEVER end abruptly without resolving what happened!
6. UNIVERSAL LESSON + CLOSING QUESTION (1 short line each): End with a heartfelt takeaway grounded in the story followed by one engaging audience question.
COHERENCE & CLARITY GUARDRAILS:
- Simple everyday spoken ${lang.name} (short clear 6-14 word sentences). Zero jarring mid-story clickbait pivots ("लेकिन असली मोड़ तब आया", "मगर सच इसके उलट था") that break story flow!
- 100% VERIFIABLE ACCURACY: Only state dates, names, locations, durations, and outcomes that are true and consistent with factualGroundings/verifiedReferences. Never guess or invent numbers.`
    : hookStyle === 'viral_retention'
      ? `VIRAL RETENTION ARCHITECTURE (COHERENT & ACCURATE):
- 0-1.5s SCROLL-STOPPER HOOK: Sentence #1 MUST be 4-10 crisp words dropping straight into the real event or striking verified fact. STRICTLY FORBIDDEN openers: "Did you know", "Have you ever wondered", "In today's world", "Let's dive in", "क्या आप जानते हैं", "आज हम बात करेंगे".
- CLEAR CHRONOLOGY & FULL PAYOFF: Even with fast pacing, tell the story logically with explicit Who/When/Where and a COMPLETE, unmistakable ending/outcome (no confusing sudden topic jumps or unresolved endings).
- VISUAL-FIRST WRITING: Concrete physical subjects, actions, real places, and numbers in simple spoken ${lang.name}. Average 6-12 words per sentence.`
      : `Write crisp, chronological, 100% factually accurate spoken narration in simple ${lang.name} with clear beginning, middle, exact dates/places, and complete ending outcome.`;

  const voiceoverFormatSection =
    hasMultiSpeakerCast && params.voiceCast
      ? `2. Voiceover Script Section (${VOICEOVER_SCRIPT_START} ... ${VOICEOVER_SCRIPT_END}):
   - ${buildMultiSpeakerScriptPromptInstructions(params.voiceCast)}
   - ZERO visual cues, ZERO camera directions, ZERO voice-change instructions (no "(ladies voice)" or "(लड़के की आवाज़)"), ZERO editing notes, ZERO SFX tags, ZERO timestamps.`
      : `2. Voiceover Script Section (${VOICEOVER_SCRIPT_START} ... ${VOICEOVER_SCRIPT_END}):
   - Contains ONLY the pure spoken words that the voice actor will read verbatim into the microphone in ${lang.name}.
   - ZERO visual cues, ZERO camera directions, ZERO editing/how-to-make-video notes, ZERO voice-change notes, ZERO [brackets], ZERO (parenthetical stage directions), ZERO *actions*, ZERO SFX tags, ZERO timestamps, and ZERO speaker labels like "Narrator:".`;

  const systemPrompt = `You are a top 1% documentary & true-story YouTube scriptwriter obsessed with 100% factual accuracy and effortless clarity.
CRITICAL LANGUAGE RULE: ${lang.scriptInstruction} All spoken fields (titleIdea, hook, voiceoverScript, narrationText, ending, callToAction) MUST be written in ${lang.name}. NEVER default to English if the requested language is ${lang.name}.

STRICT TWO-SECTION SEPARATION RULE (MANDATORY):
You MUST explicitly separate "Video Visual Instructions" from "Voiceover Script" using the exact delimiters below so our automated pipeline can parse them independently and NEVER send visual instructions to the Text-to-Speech audio engine:
1. Video Visual Instructions Section (${VIDEO_VISUAL_INSTRUCTIONS_START} ... ${VIDEO_VISUAL_INSTRUCTIONS_END}):
   - Contains ALL shot lists, B-roll footage ideas, camera moves (zoom/pan/cuts), SFX/music cues, timestamps, and on-screen text graphics.
   - This section is NEVER spoken aloud.
${voiceoverFormatSection}
${retentionRules}
Match Voiceover Script spoken word count cleanly to ${words.min}-${words.max} words. If previousVerificationFeedback is present, fix EVERY single listed issue completely. Never fabricate dates, statistics, or outcomes. Return strictly valid JSON.`;

  const userPrompt = JSON.stringify({
    topic: params.topic,
    niche: params.niche,
    targetLanguageCode: lang.code,
    targetLanguageName: lang.name,
    languageRequirement: lang.scriptInstruction,
    contentStyle: params.contentStyle,
    hookStyle,
    tone: params.tone || (useTrueStoryBlueprint ? 'clear engaging storytelling' : 'high-energy engaging'),
    durationSeconds: params.durationSeconds,
    targetWordRange: words,
    verifiedReferences: params.references || [],
    factualGroundings: (params.factualGroundings || []).slice(0, 3),
    ...(params.previousVerificationFeedback && params.previousVerificationFeedback.length > 0
      ? { previousVerificationFeedback: params.previousVerificationFeedback }
      : {}),
    ...(params.seriesContext
      ? {
          seriesEpisodeContext: params.seriesContext,
        }
      : {}),
    ...(hasMultiSpeakerCast && params.voiceCast
      ? {
          multiSpeakerCast: params.voiceCast.members.map((m) => ({
            speaker: m.speaker,
            roleType: m.roleType,
          })),
        }
      : {}),
    sectionDelimiters: {
      videoVisualInstructionsStart: VIDEO_VISUAL_INSTRUCTIONS_START,
      videoVisualInstructionsEnd: VIDEO_VISUAL_INSTRUCTIONS_END,
      voiceoverScriptStart: VOICEOVER_SCRIPT_START,
      voiceoverScriptEnd: VOICEOVER_SCRIPT_END,
    },
    requiredJsonSchema: {
      titleIdea: `string (in ${lang.name})`,
      hook: `string (opening spoken hook line ONLY, pure speech, no brackets/visual notes, in ${lang.name})`,
      videoVisualInstructions: `string (MUST begin with "${VIDEO_VISUAL_INSTRUCTIONS_START}" and end with "${VIDEO_VISUAL_INSTRUCTIONS_END}"; put ALL scene-by-scene shot cues, camera movements, B-roll ideas, SFX, and overlays ONLY here)`,
      voiceoverScript: hasMultiSpeakerCast
        ? `string (MUST begin with "${VOICEOVER_SCRIPT_START}" and end with "${VOICEOVER_SCRIPT_END}"; multi-speaker dialogue lines formatted as "SpeakerName: spoken text" in ${lang.name} separated by newlines; ZERO visual instructions)`
        : `string (MUST begin with "${VOICEOVER_SCRIPT_START}" and end with "${VOICEOVER_SCRIPT_END}"; 100% pure spoken words ONLY in ${lang.name}; ZERO visual instructions, ZERO brackets [], ZERO parentheses (), ZERO labels)`,
      narrationText: hasMultiSpeakerCast
        ? `string (exact same multi-speaker dialogue lines as inside voiceoverScript without delimiters, in ${lang.name})`
        : `string (exact same pure spoken words as inside voiceoverScript without delimiters, in ${lang.name})`,
      fullScript: `string (production sheet containing BOTH "${VIDEO_VISUAL_INSTRUCTIONS_START}\\n...\\n${VIDEO_VISUAL_INSTRUCTIONS_END}\\n\\n${VOICEOVER_SCRIPT_START}\\n...\\n${VOICEOVER_SCRIPT_END}")`,
      ending: `string (pure spoken closing outcome + lesson/question in ${lang.name})`,
      callToAction: `string (brief engaging closing question or 4-7 word CTA in ${lang.name})`,
    },
  });

  const scriptMaxOutputTokens = Math.min(4096, Math.max(1800, Math.round(words.max * 4.5)));
  const raw = await ai.generateJson<
    Omit<GeneratedScript, 'wordCount'> & {
      voiceoverScript?: string;
      videoVisualInstructions?: string;
    }
  >(systemPrompt, userPrompt, { maxOutputTokens: scriptMaxOutputTokens });

  // Independently parse each section using explicit delimiters so visual instructions never leak into TTS audio
  const parsedFromFull = parseDelimitedScriptSections(raw.fullScript || '');
  const parsedFromVoiceover = parseDelimitedScriptSections(raw.voiceoverScript || '');
  const parsedFromNarration = parseDelimitedScriptSections(raw.narrationText || '');
  const parsedFromVisualField = parseDelimitedScriptSections(
    raw.videoVisualInstructions
      ? `${VIDEO_VISUAL_INSTRUCTIONS_START}\n${raw.videoVisualInstructions}\n${VIDEO_VISUAL_INSTRUCTIONS_END}`
      : ''
  );

  const visualInstructions =
    parsedFromVisualField.videoVisualInstructions ||
    parsedFromFull.videoVisualInstructions ||
    parsedFromVoiceover.videoVisualInstructions ||
    parsedFromNarration.videoVisualInstructions ||
    '';

  let narration =
    (parsedFromVoiceover.hasExplicitDelimiters && parsedFromVoiceover.voiceoverScript) ||
    (parsedFromFull.hasExplicitDelimiters && parsedFromFull.voiceoverScript) ||
    parsedFromVoiceover.voiceoverScript ||
    parsedFromNarration.voiceoverScript ||
    parsedFromFull.voiceoverScript ||
    '';

  if (hasMultiSpeakerCast && params.voiceCast) {
    const rawMultiSource =
      (raw.narrationText || '').trim() ||
      (raw.voiceoverScript || '').trim() ||
      (raw.fullScript || '').trim();
    const turns = parseMultiSpeakerDialogueTurns(rawMultiSource, params.voiceCast);
    if (turns.length > 0) {
      narration = turns.map((t) => `${t.member.speaker}: ${t.expressiveText}`).join('\n');
    } else {
      narration = sanitizeSpokenNarration(narration) || narration;
    }
  } else {
    narration = sanitizeSpokenNarration(narration) || narration;
  }

  const cleanHook = sanitizeSpokenNarration(raw.hook || '');
  const cleanEnding = sanitizeSpokenNarration(raw.ending || '');
  const spokenForCount = hasMultiSpeakerCast
    ? stripMultiSpeakerLabelsForSubtitles(narration, params.voiceCast)
    : narration;
  const wordCount = spokenForCount.split(/\s+/).filter(Boolean).length;

  return {
    titleIdea: (raw.titleIdea || params.topic).trim(),
    hook: cleanHook,
    narrationText: narration,
    fullScript: hasMultiSpeakerCast
      ? `${VOICEOVER_SCRIPT_START}\n${narration}\n${VOICEOVER_SCRIPT_END}`
      : formatDelimitedScriptDocument(narration, visualInstructions),
    visualInstructions,
    ending: cleanEnding,
    callToAction: sanitizeSpokenNarration(raw.callToAction || ''),
    wordCount,
  };
}

/**
 * Audits a generated narration script BEFORE video/scene production to guarantee:
 * 1) 100% historical/factual accuracy (exact year, place, person, outcome matching verified sources).
 * 2) Complete, easy-to-follow story progression (Beginning -> Action -> Explicit Outcome -> Lesson).
 * 3) Zero confusing clickbait jumps, fabricated stats, or wrong target language.
 */
export async function verifyScriptAccuracyAndCompletenessWithAI(
  ai: AIProviderClient,
  params: {
    topic: string;
    niche: string;
    language: string;
    contentStyle: string;
    narrationText: string;
    references?: ResearchReference[];
    factualGroundings?: VerifiedWikipediaFact[];
    requireHistoricalAccuracy?: boolean;
  }
): Promise<ScriptVerificationResult> {
  const cleanNarration = sanitizeSpokenNarration(params.narrationText || '');
  if (cleanNarration.split(/\s+/).filter(Boolean).length < 15) {
    return {
      verified: false,
      confidenceScore: 0,
      factCheckPassed: false,
      storyCompletePassed: false,
      clarityPassed: false,
      hasExactDatePlaceWhoOutcome: false,
      issues: ['Generated script is too short or incomplete to produce a full story video.'],
      correctedFactsNote: 'Script must tell a complete story with clear context and ending outcome.',
      attemptsUsed: 1,
    };
  }

  const lang = resolveLanguageMeta(params.language);
  const strictHistory =
    params.requireHistoricalAccuracy ?? isFactualHistoricalNiche(params.niche, params.contentStyle);

  const systemPrompt = `You are an uncompromising historical fact-checker and story editor auditing a video script BEFORE rendering.
Fail closed: DO NOT pass a script unless you are >=95% certain the facts match real history/grounding sources AND the story is crystal clear from beginning to final outcome.
CHECK ALL 4 CRITERIA:
1. factCheckPassed: Are every year/date, city/country, person name, number, duration, and outcome historically accurate and consistent with factualGroundings/verifiedReferences? Reject fabricated dates, guessed statistics, or confused events.
2. storyCompletePassed & hasExactDatePlaceWhoOutcome: Does the script clearly answer WHO it happened to, WHEN & WHERE it happened, WHAT struggle/effort occurred, and WHAT THE EXACT FINAL OUTCOME/RESULT (Parinaam) was?
3. clarityPassed: Is the story easy to understand chronologically in natural ${lang.name}, without confusing mid-sentence jumps or off-language text?
4. confidenceScore (0-100): Give >=95 ONLY when 100% accurate, complete, and coherent. If ANY doubt or missing outcome exists, score <85 and list concrete fixes in issues[] + correctedFactsNote.
Return strictly valid JSON.`;

  const userPrompt = JSON.stringify({
    topic: params.topic,
    niche: params.niche,
    targetLanguage: lang.name,
    strictHistoricalCheck: strictHistory,
    narrationText: cleanNarration.slice(0, 3200),
    factualGroundings: (params.factualGroundings || []).slice(0, 3),
    verifiedReferences: (params.references || []).slice(0, 4),
    requiredJsonSchema: {
      factCheckPassed: true,
      storyCompletePassed: true,
      clarityPassed: true,
      hasExactDatePlaceWhoOutcome: true,
      confidenceScore: 96,
      issues: ['List each factual error, missing date/place, missing outcome, or confusing line (empty array [] only if passed)'],
      correctedFactsNote: 'Short concise summary of verified real dates/names/outcome to fix in a rewrite (empty if passed)',
    },
  });

  try {
    const raw = await ai.generateJson<{
      factCheckPassed?: boolean;
      storyCompletePassed?: boolean;
      clarityPassed?: boolean;
      hasExactDatePlaceWhoOutcome?: boolean;
      confidenceScore?: number;
      issues?: unknown[];
      correctedFactsNote?: string;
    }>(systemPrompt, userPrompt, { maxOutputTokens: 900 });

    const factCheckPassed = raw.factCheckPassed === true;
    const storyCompletePassed = raw.storyCompletePassed === true;
    const clarityPassed = raw.clarityPassed === true;
    const hasExactDatePlaceWhoOutcome = raw.hasExactDatePlaceWhoOutcome === true;
    const confidenceScore = Math.max(
      0,
      Math.min(100, Math.round(Number(raw.confidenceScore ?? 0)))
    );
    const issues = Array.isArray(raw.issues)
      ? raw.issues.map((i) => String(i || '').trim()).filter(Boolean).slice(0, 6)
      : [];
    const correctedFactsNote = String(raw.correctedFactsNote || '').trim().slice(0, 400);

    const passed =
      factCheckPassed &&
      storyCompletePassed &&
      clarityPassed &&
      (!strictHistory || hasExactDatePlaceWhoOutcome) &&
      confidenceScore >= 95 &&
      issues.length === 0;

    return {
      verified: passed,
      confidenceScore,
      factCheckPassed,
      storyCompletePassed,
      clarityPassed,
      hasExactDatePlaceWhoOutcome,
      issues,
      correctedFactsNote,
      attemptsUsed: 1,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      verified: false,
      confidenceScore: 0,
      factCheckPassed: false,
      storyCompletePassed: false,
      clarityPassed: false,
      hasExactDatePlaceWhoOutcome: false,
      issues: [`Automated fact-check could not confirm script accuracy (${msg.slice(0, 120)}).`],
      correctedFactsNote: 'Review and approve manually before creating video.',
      attemptsUsed: 1,
    };
  }
}

/**
 * End-to-end verified script studio loop:
 * 1) Fetches live Wikipedia historical/factual grounding for the topic (unless disabled).
 * 2) Generates script in chronological true-story style when appropriate.
 * 3) Audits facts, dates, locations, and complete ending outcome; auto-rewrites up to `maxAttempts`
 *    feeding exact verifier issues & Wikipedia facts until >=95% verified accurate & complete.
 */
export async function generateAndVerifyScriptWithAI(
  ai: AIProviderClient,
  params: {
    topic: string;
    niche: string;
    language: string;
    contentStyle: string;
    durationSeconds: number;
    tone?: string;
    hookStyle?: 'viral_retention' | 'story_arc' | 'standard';
    references?: ResearchReference[];
    voiceCast?: VoiceCastConfig | null;
    seriesContext?: string;
    maxAttempts?: number;
    fetchGrounding?: boolean;
  }
): Promise<{
  script: GeneratedScript;
  verification: ScriptVerificationResult;
  references: ResearchReference[];
  factualGroundings: VerifiedWikipediaFact[];
}> {
  const maxAttempts = Math.max(1, Math.min(4, params.maxAttempts ?? 3));
  const factualGroundings =
    params.fetchGrounding === false
      ? []
      : await fetchVerifiedWikipediaFacts(params.topic, params.language, 3);
  const mergedReferences = mergeResearchReferences(
    params.references,
    wikipediaFactsToResearchReferences(factualGroundings)
  );

  let bestScript: GeneratedScript | null = null;
  let bestVerification: ScriptVerificationResult | null = null;
  let feedbackIssues: string[] = [];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const candidate = await generateScriptWithAI(ai, {
      ...params,
      references: mergedReferences,
      factualGroundings,
      previousVerificationFeedback: feedbackIssues,
    });

    const audit = await verifyScriptAccuracyAndCompletenessWithAI(ai, {
      topic: params.topic,
      niche: params.niche,
      language: params.language,
      contentStyle: params.contentStyle,
      narrationText: candidate.narrationText,
      references: mergedReferences,
      factualGroundings,
    });
    audit.attemptsUsed = attempt;

    if (
      !bestScript ||
      !bestVerification ||
      audit.confidenceScore >= bestVerification.confidenceScore
    ) {
      bestScript = candidate;
      bestVerification = audit;
    }

    if (audit.verified) {
      return {
        script: candidate,
        verification: audit,
        references: mergedReferences,
        factualGroundings,
      };
    }

    feedbackIssues = [
      ...audit.issues,
      ...(audit.correctedFactsNote ? [`Verified facts to use: ${audit.correctedFactsNote}`] : []),
    ].slice(0, 6);
  }

  return {
    script: bestScript!,
    verification: {
      ...bestVerification!,
      attemptsUsed: maxAttempts,
    },
    references: mergedReferences,
    factualGroundings,
  };
}

const DANGLING_BREAK_WORDS = new Set([
  'a', 'an', 'the', 'my', 'your', 'his', 'her', 'its', 'our', 'their',
  'this', 'that', 'these', 'those', 'in', 'on', 'at', 'of', 'to', 'for',
  'with', 'from', 'by', 'into', 'onto', 'over', 'under', 'about', 'around',
  'as', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
  'massive', 'huge', 'big', 'small', 'tiny', 'very', 'more', 'most', 'new',
  'old', 'great', 'deadly', 'thick', 'sudden', 'entire', 'whole', 'every',
  'ek', 'ka', 'ke', 'ki', 'ko', 'se', 'me', 'mein', 'par', 'pe', 'ye', 'yeh', 'woh', 'vo',
  'एक', 'का', 'के', 'की', 'को', 'से', 'में', 'पर', 'यह', 'वह', 'इस', 'उस',
]);

const SAFE_CONJUNCTION_STARTERS = new Set([
  'and', 'but', 'while', 'because', 'when', 'until', 'before', 'after',
  'which', 'where', 'then', 'so', 'yet', 'although', 'though', 'however',
  'unless', 'since', 'as', 'aur', 'lekin', 'magar', 'kyunki', 'jab', 'tab', 'toh',
  'और', 'लेकिन', 'मगर', 'परंतु', 'क्योंकि', 'जब', 'तब', 'तो', 'जिससे', 'ताकि', 'वरना',
]);

export interface ScenePlanTargets {
  secPerScene: number;
  targetWordsPerBeat: number;
  maxWordsPerBeat: number;
  recommendedScenes: number;
  maxScenes: number;
  effectiveDurationSec: number;
}

/**
 * Computes duration-proportional scene counts and beat sizes so short reels stay punchy
 * AND long 5-15 minute scripts (700-2500+ words) get full visual coverage without ever
 * hitting an artificial 13/24/32-clip ceiling.
 */
export function computeScenePlanTargets(
  spokenWordsCount: number,
  durationSeconds: number,
  pace: 'viral_fast' | 'balanced' | 'cinematic'
): ScenePlanTargets {
  const estDurationFromWords = spokenWordsCount > 0 ? spokenWordsCount / 2.35 : durationSeconds;
  const effectiveDurationSec = Math.max(
    8,
    spokenWordsCount >= 12 ? estDurationFromWords : durationSeconds
  );

  const isUltraLong = spokenWordsCount >= 700 || effectiveDurationSec >= 300;
  const isMediumLong = !isUltraLong && (spokenWordsCount >= 260 || effectiveDurationSec >= 115);

  const secPerScene = isUltraLong
    ? pace === 'viral_fast'
      ? 3.8
      : pace === 'cinematic'
        ? 6.2
        : 4.8
    : isMediumLong
      ? pace === 'viral_fast'
        ? 2.8
        : pace === 'cinematic'
          ? 4.8
          : 3.6
      : pace === 'viral_fast'
        ? 2.1
        : pace === 'cinematic'
          ? 3.8
          : 2.8;

  const targetWordsPerBeat = isUltraLong
    ? pace === 'viral_fast'
      ? 11
      : pace === 'cinematic'
        ? 18
        : 14
    : isMediumLong
      ? pace === 'viral_fast'
        ? 9
        : pace === 'cinematic'
          ? 15
          : 12
      : pace === 'viral_fast'
        ? 7
        : pace === 'cinematic'
          ? 12
          : 9;

  const maxWordsPerBeat = isUltraLong
    ? pace === 'viral_fast'
      ? 16
      : pace === 'cinematic'
        ? 26
        : 20
    : isMediumLong
      ? pace === 'viral_fast'
        ? 13
        : pace === 'cinematic'
          ? 21
          : 17
      : pace === 'viral_fast'
        ? 10
        : pace === 'cinematic'
          ? 18
          : 14;

  const minScenes = 3;
  // Scale upper ceiling proportionally with script length (supports 5-15+ minute videos cleanly!)
  const maxScenes = Math.min(
    220,
    Math.max(45, Math.ceil(Math.max(spokenWordsCount, 60) / Math.max(5, targetWordsPerBeat * 0.7)) + 10)
  );

  const byWords = spokenWordsCount >= 12 ? Math.round(spokenWordsCount / targetWordsPerBeat) : 0;
  const byDuration = Math.round(effectiveDurationSec / secPerScene);
  const recommendedScenes = Math.max(
    minScenes,
    Math.min(maxScenes, byWords > 0 ? Math.max(byWords, Math.min(maxScenes, byDuration)) : byDuration)
  );

  return {
    secPerScene,
    targetWordsPerBeat,
    maxWordsPerBeat,
    recommendedScenes,
    maxScenes,
    effectiveDurationSec,
  };
}

/**
 * Splits a single long clause only at natural conjunctions or non-dangling word boundaries
 * so noun phrases like "a school bus" or "a massive wildfire" are NEVER torn in half.
 */
function splitLongClauseSemantically(
  clause: string,
  maxWordsPerBeat: number,
  minSubBeatWords = 3
): string[] {
  const words = clause.split(/\s+/).filter(Boolean);
  if (words.length <= maxWordsPerBeat) return [clause.trim()];

  // 1. Try splitting right before natural conjunctions/clause-starters
  const splitIndices: number[] = [];
  for (let i = minSubBeatWords; i <= words.length - minSubBeatWords; i++) {
    const cleanWord = words[i].toLowerCase().replace(/^["'‘“(\[]+|[,.;:!?।"'’”)\]]+$/g, '');
    if (SAFE_CONJUNCTION_STARTERS.has(cleanWord)) {
      splitIndices.push(i);
    }
  }

  if (splitIndices.length > 0) {
    const out: string[] = [];
    let start = 0;
    for (const idx of splitIndices) {
      const span = idx - start;
      const remaining = words.length - idx;
      if (span >= minSubBeatWords && remaining >= minSubBeatWords && (span >= Math.floor(maxWordsPerBeat * 0.55) || words.length - start > maxWordsPerBeat)) {
        out.push(words.slice(start, idx).join(' '));
        start = idx;
      }
    }
    if (start < words.length) {
      out.push(words.slice(start).join(' '));
    }
    if (out.length >= 2) {
      // Recursively refine any segment still exceeding maxWordsPerBeat
      return out.flatMap((part) =>
        part.split(/\s+/).filter(Boolean).length > maxWordsPerBeat
          ? splitLongClauseSemantically(part, maxWordsPerBeat, minSubBeatWords)
          : [part]
      );
    }
  }

  // 2. Fallback: balanced split while nudging away from dangling articles/prepositions/adjectives
  const numParts = Math.max(2, Math.ceil(words.length / maxWordsPerBeat));
  const step = Math.ceil(words.length / numParts);
  const parts: string[] = [];
  let cursor = 0;

  while (cursor < words.length) {
    const remaining = words.length - cursor;
    if (remaining <= maxWordsPerBeat) {
      const tail = words.slice(cursor).join(' ');
      if (remaining < minSubBeatWords && parts.length > 0) {
        parts[parts.length - 1] = `${parts[parts.length - 1]} ${tail}`;
      } else {
        parts.push(tail);
      }
      break;
    }

    let cut = Math.min(words.length - minSubBeatWords, cursor + step);
    // Avoid ending a beat on a dangling article/preposition/modifier (e.g., "a", "the", "massive")
    let adjusted = cut;
    for (let delta = 0; delta <= 2; delta++) {
      const tryBack = cut - delta;
      if (tryBack - cursor >= minSubBeatWords) {
        const lastWord = words[tryBack - 1]
          .toLowerCase()
          .replace(/^["'‘“(\[]+|[,.;:!?।"'’”)\]]+$/g, '');
        if (!DANGLING_BREAK_WORDS.has(lastWord)) {
          adjusted = tryBack;
          break;
        }
      }
      const tryFwd = cut + delta;
      if (tryFwd - cursor <= maxWordsPerBeat && words.length - tryFwd >= minSubBeatWords) {
        const lastWord = words[tryFwd - 1]
          .toLowerCase()
          .replace(/^["'‘“(\[]+|[,.;:!?।"'’”)\]]+$/g, '');
        if (!DANGLING_BREAK_WORDS.has(lastWord)) {
          adjusted = tryFwd;
          break;
        }
      }
    }

    parts.push(words.slice(cursor, adjusted).join(' '));
    cursor = adjusted;
  }

  return parts.filter(Boolean);
}

/**
 * Segments an entire spoken script (short Reel or 10-minute documentary) into complete,
 * verbatim semantic beats strictly along sentence, clause, and conjunction boundaries so:
 * - Concatenating all beats reproduces 100% of the spoken words in exact chronological order.
 * - No noun phrase is torn mid-thought (fixing mismatches like "Imagine driving a school" / "bus while a massive").
 */
export function splitScriptIntoSemanticBeats(
  script: string,
  targetWordsPerBeat: number,
  maxWordsPerBeat: number,
  maxTotalBeats = 220
): string[] {
  const clean = sanitizeSpokenNarration(script);
  if (!clean) return [];

  // 1. Split along strong sentence boundaries (English + Hindi Devanagari purna viram "।")
  const rawSentences = clean
    .split(/(?<=[.!?।])\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const unitClauses: string[] = [];
  for (const sentence of rawSentences) {
    const sWords = sentence.split(/\s+/).filter(Boolean);
    if (sWords.length <= maxWordsPerBeat) {
      unitClauses.push(sentence);
      continue;
    }

    // Break long sentence along natural clause punctuation first (, ; : — –)
    const punctClauses = sentence
      .split(/(?<=[,;:\u2014\u2013])\s+/)
      .map((c) => c.trim())
      .filter(Boolean);

    if (punctClauses.length >= 2) {
      let acc: string[] = [];
      for (const pc of punctClauses) {
        const pcWords = pc.split(/\s+/).filter(Boolean);
        if (acc.length > 0 && acc.length + pcWords.length > maxWordsPerBeat) {
          unitClauses.push(...splitLongClauseSemantically(acc.join(' '), maxWordsPerBeat));
          acc = [...pcWords];
        } else {
          acc.push(...pcWords);
        }
      }
      if (acc.length > 0) {
        unitClauses.push(...splitLongClauseSemantically(acc.join(' '), maxWordsPerBeat));
      }
    } else {
      unitClauses.push(...splitLongClauseSemantically(sentence, maxWordsPerBeat));
    }
  }

  // 2. Pack very short consecutive fragments gently up to targetWordsPerBeat (never overflowing maxWordsPerBeat)
  const packed: string[] = [];
  const minMergeWords = Math.max(3, Math.floor(targetWordsPerBeat * 0.45));
  for (const unit of unitClauses) {
    const uWords = unit.split(/\s+/).filter(Boolean).length;
    if (packed.length === 0) {
      packed.push(unit);
      continue;
    }
    const prev = packed[packed.length - 1];
    const prevWords = prev.split(/\s+/).filter(Boolean).length;
    const prevEndsStrong = /[.!?।]$/.test(prev);

    if (
      (prevWords < minMergeWords || (!prevEndsStrong && uWords < minMergeWords)) &&
      prevWords + uWords <= maxWordsPerBeat
    ) {
      packed[packed.length - 1] = `${prev} ${unit}`;
    } else {
      packed.push(unit);
    }
  }

  // 3. If script is extraordinarily long (> maxTotalBeats), smoothly merge adjacent beats rather than dropping any tail!
  while (packed.length > maxTotalBeats) {
    let bestIdx = 0;
    let bestSum = Number.POSITIVE_INFINITY;
    for (let i = 0; i < packed.length - 1; i++) {
      const sum =
        packed[i].split(/\s+/).filter(Boolean).length +
        packed[i + 1].split(/\s+/).filter(Boolean).length;
      if (sum < bestSum) {
        bestSum = sum;
        bestIdx = i;
      }
    }
    packed.splice(bestIdx, 2, `${packed[bestIdx]} ${packed[bestIdx + 1]}`);
  }

  return packed;
}

export interface ScenePlanningChunk {
  chunkIndex: number;
  totalChunks: number;
  startBeatIndex: number;
  beats: Array<{ beatNumber: number; spokenText: string }>;
  previousContext: string;
  upcomingContext: string;
}

/**
 * Groups pre-segmented semantic beats into bounded sequential chunks (~14 beats / ~210 words max)
 * so every LLM scene-breakdown request stays well inside output token limits and never truncates.
 */
export function groupBeatsIntoPlanningChunks(
  beats: string[],
  maxBeatsPerChunk = 14,
  maxWordsPerChunk = 210
): ScenePlanningChunk[] {
  if (beats.length === 0) return [];
  const rawGroups: Array<{ startIdx: number; items: string[] }> = [];
  let currentStart = 0;
  let currentItems: string[] = [];
  let currentWords = 0;

  for (let i = 0; i < beats.length; i++) {
    const wc = beats[i].split(/\s+/).filter(Boolean).length;
    if (
      currentItems.length > 0 &&
      (currentItems.length >= maxBeatsPerChunk || currentWords + wc > maxWordsPerChunk)
    ) {
      rawGroups.push({ startIdx: currentStart, items: currentItems });
      currentStart = i;
      currentItems = [beats[i]];
      currentWords = wc;
    } else {
      currentItems.push(beats[i]);
      currentWords += wc;
    }
  }
  if (currentItems.length > 0) {
    rawGroups.push({ startIdx: currentStart, items: currentItems });
  }

  return rawGroups.map((group, idx) => {
    const prevSlice = beats.slice(Math.max(0, group.startIdx - 2), group.startIdx);
    const nextStart = group.startIdx + group.items.length;
    const nextSlice = beats.slice(nextStart, Math.min(beats.length, nextStart + 2));
    return {
      chunkIndex: idx + 1,
      totalChunks: rawGroups.length,
      startBeatIndex: group.startIdx,
      beats: group.items.map((text, offset) => ({
        beatNumber: group.startIdx + offset + 1,
        spokenText: text,
      })),
      previousContext: prevSlice.join(' '),
      upcomingContext: nextSlice.join(' '),
    };
  });
}

/**
 * Deterministic post-breakdown pacing guard: guarantees no scene sits on a static shot for too long
 * while splitting ONLY at natural sentence, clause, or conjunction boundaries (never mid-phrase)
 * and scaling cleanly to long-form 5-15 minute videos.
 */
export function enforceMicroBeatScenePacing(
  scenes: GeneratedScene[],
  pace: 'viral_fast' | 'balanced' | 'cinematic',
  maxTotalScenes?: number
): GeneratedScene[] {
  if (scenes.length === 0) return [];
  const totalWordsAll = scenes.reduce(
    (acc, s) => acc + sanitizeSpokenNarration(s.narration || s.subtitleText || '').split(/\s+/).filter(Boolean).length,
    0
  );
  const targets = computeScenePlanTargets(totalWordsAll, Math.max(15, totalWordsAll / 2.35), pace);
  const effectiveMaxTotal = maxTotalScenes ?? Math.max(targets.maxScenes, scenes.length * 2);
  const maxWordsPerBeat = targets.maxWordsPerBeat;
  const out: GeneratedScene[] = [];

  for (const scene of scenes) {
    const cleanNar = sanitizeSpokenNarration(scene.narration || scene.subtitleText || '');
    const words = cleanNar.split(/\s+/).filter(Boolean);

    if (words.length <= maxWordsPerBeat || out.length >= effectiveMaxTotal - 1) {
      out.push({
        ...scene,
        narration: cleanNar,
        subtitleText: sanitizeSpokenNarration(scene.subtitleText || '') || cleanNar,
      });
      continue;
    }

    const finalChunks = splitScriptIntoSemanticBeats(
      cleanNar,
      targets.targetWordsPerBeat,
      maxWordsPerBeat,
      Math.max(1, effectiveMaxTotal - out.length)
    );

    const totalSubDur = Math.max(1.0 * finalChunks.length, scene.estimatedDuration);
    const totalWords = Math.max(1, words.length);
    const alts = [scene.primaryKeyword, ...(scene.alternativeKeywords || [])].filter(Boolean);

    finalChunks.forEach((subText, subIdx) => {
      if (out.length >= effectiveMaxTotal) return;
      const subWords = subText.split(/\s+/).filter(Boolean).length;
      const rotatedPrimary = alts[subIdx % Math.max(1, alts.length)] || scene.primaryKeyword;
      const rotatedAlts = alts.filter((k) => k !== rotatedPrimary);
      out.push({
        sceneNumber: out.length + 1,
        narration: subText,
        estimatedDuration: Math.max(1.0, Math.round(((subWords / totalWords) * totalSubDur) * 10) / 10),
        visualDescription: scene.visualDescription,
        primaryKeyword: rotatedPrimary,
        alternativeKeywords: rotatedAlts,
        mediaTypePreference: scene.mediaTypePreference,
        transition: subIdx === 0 ? scene.transition : subIdx % 2 === 1 ? 'cut' : 'punch',
        subtitleText: subText,
      });
    });
  }

  return out.map((s, idx) => ({ ...s, sceneNumber: idx + 1 }));
}

function extractFallbackEnglishKeywords(text: string, fallbackTopic: string): string {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'under',
    'about', 'their', 'there', 'which', 'while', 'being', 'were', 'was', 'have',
    'has', 'had', 'will', 'would', 'could', 'should', 'they', 'them', 'then',
    'than', 'just', 'like', 'even', 'very', 'more', 'most', 'some', 'such', 'only',
  ]);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
  if (tokens.length >= 2) {
    return tokens.slice(0, 3).join(' ');
  }
  const topicTokens = fallbackTopic
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
  return [...tokens, ...topicTokens].slice(0, 3).join(' ') || fallbackTopic.trim().slice(0, 40) || 'documentary scene';
}

export async function generateSceneBreakdownWithAI(
  ai: AIProviderClient,
  params: {
    narrationText: string;
    visualInstructions?: string;
    topic: string;
    niche: string;
    language: string;
    durationSeconds: number;
    format: '9:16' | '16:9' | '1:1';
    editingPace?: 'viral_fast' | 'balanced' | 'cinematic';
    characterBible?: string | null;
    onChunkProgress?: (chunkIndex: number, totalChunks: number) => Promise<void> | void;
  }
): Promise<GeneratedScene[]> {
  const parsedVoiceover = parseDelimitedScriptSections(params.narrationText);
  const cleanScript =
    parsedVoiceover.voiceoverScript || sanitizeSpokenNarration(params.narrationText) || params.narrationText;
  const visualContext =
    (params.visualInstructions || '').trim() || parsedVoiceover.videoVisualInstructions;
  const characterBible = (params.characterBible || '').trim();

  const pace = params.editingPace || (params.format === '9:16' ? 'viral_fast' : 'balanced');
  const spokenWordsCount = cleanScript.split(/\s+/).filter(Boolean).length;
  const targets = computeScenePlanTargets(spokenWordsCount, params.durationSeconds, pace);
  const lang = resolveLanguageMeta(params.language);

  const isGroqChain = ai.name.toLowerCase().includes('groq');
  // Pre-segment the entire script into complete, verbatim semantic beats (sentence/clause-safe).
  // For Groq (6K-12K free-tier TPM), use compact 6-beat / 95-word chunks so EVERY single chunk
  // stays well below the 6K TPM ceiling (zero HTTP 413 / 429 bursts even on 500-2000 word Hindi scripts!).
  const semanticBeats = splitScriptIntoSemanticBeats(
    cleanScript,
    targets.targetWordsPerBeat,
    targets.maxWordsPerBeat,
    targets.maxScenes
  );
  if (semanticBeats.length === 0) {
    throw new Error('Scene breakdown produced zero scenes.');
  }
  const chunks = isGroqChain
    ? groupBeatsIntoPlanningChunks(semanticBeats, 6, 95)
    : groupBeatsIntoPlanningChunks(semanticBeats, 12, 185);

  const characterRule = characterBible
    ? `\n5. CHARACTER LOCK: Keep exact appearance/style from characterBible ("${characterBible.slice(0, 180)}") in visualDescription & primaryKeyword, with mediaTypePreference:"image".`
    : '';

  const systemPrompt = `You are a YouTube visual director matching EVERY spoken beat 1-to-1 with a literal English visual search plan.
RULES:
1. 1:1 COVERAGE: Return EXACTLY ONE object in scenes[] per beatNumber in order. Never skip, merge, or stop early.
2. LITERAL CONCRETE VISUALS:
   - Use prevContext & nextContext so pronouns ("he","she","they","वह","उसने") depict the true concrete subject.
   - visualDescription (concise English), primaryKeyword (2-4 concrete English words), and 2 distinct alternativeKeywords must literally depict THAT beat. Never repeat the same primaryKeyword consecutively.
   - Translate non-English (Hindi/Hinglish) spokenText into concrete English visuals.
   - NEVER use abstract words ("situation","concept","future","problem","secret","facts","motivation").
3. MEDIA TYPE: Use "image" for named real people, brands, landmarks, historical artifacts, or cartoon/storybook characters; "video" for filmable real-world action.
4. Vary transition across ["punch","slide_left","slide_right","zoom","flash","fade"].${characterRule}
Return strictly valid JSON.`;

  const allScenes: GeneratedScene[] = [];
  const transitionsCycle = ['punch', 'slide_left', 'zoom', 'slide_right', 'flash', 'slide_up'];

  type RawChunkScene = Partial<GeneratedScene> & { beatNumber?: number };

  const buildChunkPrompt = (
    beatsSlice: Array<{ beatNumber: number; spokenText: string }>,
    chunkLabel: string,
    prevCtx: string,
    nextCtx: string
  ): string =>
    JSON.stringify({
      topic: params.topic.slice(0, 120),
      niche: params.niche,
      lang: lang.code,
      format: params.format,
      pace,
      part: chunkLabel,
      characterBible: characterBible ? characterBible.slice(0, 180) : undefined,
      prevContext: prevCtx ? prevCtx.slice(0, 180) : undefined,
      nextContext: nextCtx ? nextCtx.slice(0, 180) : undefined,
      visualNotes: visualContext ? visualContext.slice(0, 450) : undefined,
      beats: beatsSlice,
      schema: {
        scenes: [
          {
            beatNumber: beatsSlice[0].beatNumber,
            visualDescription: 'concise literal physical scene in English',
            primaryKeyword: '2-4 concrete english words',
            alternativeKeywords: ['alt query 1', 'alt query 2'],
            mediaTypePreference: 'video | image',
            transition: 'punch | slide_left | slide_right | zoom | flash | fade',
          },
        ],
      },
    });

  const requestChunkScenes = async (
    beatsSlice: Array<{ beatNumber: number; spokenText: string }>,
    chunkLabel: string,
    prevCtx: string,
    nextCtx: string,
    allowSplitFallback: boolean
  ): Promise<RawChunkScene[]> => {
    const prompt = buildChunkPrompt(beatsSlice, chunkLabel, prevCtx, nextCtx);
    const maxOutputTokens = isGroqChain
      ? Math.min(1800, Math.max(750, beatsSlice.length * 230))
      : Math.min(3600, Math.max(1200, beatsSlice.length * 260));

    try {
      const result = await ai.generateJson<{ scenes?: RawChunkScene[] }>(
        systemPrompt,
        prompt,
        { maxOutputTokens }
      );
      return Array.isArray(result.scenes) ? result.scenes : [];
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      // If a chunk fails (e.g. dense non-ASCII tokens), automatically split it into two tiny halves!
      if (allowSplitFallback && beatsSlice.length >= 4) {
        const mid = Math.ceil(beatsSlice.length / 2);
        const firstHalf = beatsSlice.slice(0, mid);
        const secondHalf = beatsSlice.slice(mid);
        console.warn(
          `[AutoTube AI] Scene chunk ${chunkLabel} failed (${errMsg}); splitting into ${firstHalf.length}+${secondHalf.length} micro-beats.`
        );
        if (isGroqChain) {
          await new Promise((r) => setTimeout(r, 1800));
        }
        const left = await requestChunkScenes(
          firstHalf,
          `${chunkLabel}a`,
          prevCtx,
          secondHalf[0]?.spokenText || nextCtx,
          false
        );
        if (isGroqChain) {
          await new Promise((r) => setTimeout(r, 1800));
        }
        const right = await requestChunkScenes(
          secondHalf,
          `${chunkLabel}b`,
          firstHalf[firstHalf.length - 1]?.spokenText || prevCtx,
          nextCtx,
          false
        );
        return [...left, ...right];
      }

      if (chunks.length === 1 && !allowSplitFallback) {
        throw err;
      }
      console.warn(
        `[AutoTube AI] Scene chunk ${chunkLabel} failed (${errMsg}); using deterministic English fallback for these beats.`
      );
      return [];
    }
  };

  for (const chunk of chunks) {
    if (chunk.chunkIndex > 1 && isGroqChain) {
      await new Promise((r) => setTimeout(r, 450));
    }
    if (params.onChunkProgress) {
      await params.onChunkProgress(chunk.chunkIndex, chunk.totalChunks);
    }

    const rawChunkScenes = await requestChunkScenes(
      chunk.beats,
      `${chunk.chunkIndex}/${chunk.totalChunks}`,
      chunk.previousContext,
      chunk.upcomingContext,
      true
    );

    // Index LLM scenes by explicit beatNumber / sceneNumber, falling back cleanly to positional alignment
    const byBeatNumber = new Map<number, RawChunkScene>();
    for (const s of rawChunkScenes) {
      const bn = Number(s.beatNumber ?? s.sceneNumber);
      if (Number.isInteger(bn) && bn >= chunk.beats[0].beatNumber && bn <= chunk.beats[chunk.beats.length - 1].beatNumber) {
        if (!byBeatNumber.has(bn)) byBeatNumber.set(bn, s);
      }
    }

    for (let i = 0; i < chunk.beats.length; i++) {
      const beat = chunk.beats[i];
      const matched = byBeatNumber.get(beat.beatNumber) || rawChunkScenes[i];
      const beatWords = beat.spokenText.split(/\s+/).filter(Boolean).length;
      const estimatedDuration = Math.max(
        1.2,
        Math.round((beatWords / 2.35) * 10) / 10
      );
      const fallbackKw = extractFallbackEnglishKeywords(beat.spokenText, params.topic);
      const primaryKw = (matched?.primaryKeyword || '').trim() || fallbackKw;
      const altKws = Array.isArray(matched?.alternativeKeywords)
        ? matched.alternativeKeywords.map((k) => String(k).trim()).filter(Boolean)
        : [];
      const visualDesc =
        (matched?.visualDescription || '').trim() ||
        `Cinematic scene illustrating ${primaryKw} in ${params.topic}`;

      allScenes.push({
        sceneNumber: beat.beatNumber,
        narration: beat.spokenText,
        estimatedDuration,
        visualDescription: visualDesc,
        primaryKeyword: primaryKw,
        alternativeKeywords: altKws.length > 0 ? altKws : [fallbackKw],
        mediaTypePreference: matched?.mediaTypePreference === 'image' ? 'image' : 'video',
        transition:
          (matched?.transition || '').trim() ||
          transitionsCycle[(beat.beatNumber - 1) % transitionsCycle.length],
        subtitleText: beat.spokenText,
      });
    }
  }

  return allScenes.map((s, idx) => ({ ...s, sceneNumber: idx + 1 }));
}

export interface SceneVisualCandidateSummary {
  idx: number;
  mediaType: 'video' | 'image';
  provider: string;
  description: string;
  lexicalScore: number;
}

export interface SceneVisualVerificationDecision {
  sceneNumber: number;
  selectedIdx: number | null;
  confidence: number;
  refinedQuery?: string;
  imagePrompt?: string;
}

/**
 * Chunked batch semantic verifier that checks EVERY scene's candidate visuals against the
 * EXACT spoken voiceover beat (automatically batching into Groq-safe 6-scene calls or
 * 14-scene Gemini calls so 5-10 minute videos never trigger HTTP 413 / 429).
 */
export async function verifySceneVisualMatchesWithAI(
  ai: AIProviderClient,
  params: {
    topic: string;
    niche: string;
    isCartoon: boolean;
    scenes: Array<{
      sceneNumber: number;
      narration: string;
      visualDescription: string;
      primaryKeyword: string;
      candidates: SceneVisualCandidateSummary[];
    }>;
    onBatchProgress?: (batchIndex: number, totalBatches: number) => Promise<void> | void;
  }
): Promise<Map<number, SceneVisualVerificationDecision>> {
  const decisions = new Map<number, SceneVisualVerificationDecision>();
  if (params.scenes.length === 0) return decisions;

  const isGroqChain = ai.name.toLowerCase().includes('groq');
  const systemPrompt = `Strict visual director: verify each scene's candidates against spoken narration.
RULES:
1. Pick "selectedIdx" ONLY if that candidate literally depicts the beat's subject/action. Reject generic filler or homonyms (e.g. "Fox News" for a forest fox).
2. Score "confidence" 0-100: 75-100 direct match, 55-74 clear fit, <55 set "selectedIdx":null.
3. If selectedIdx is null or confidence <60, give "refinedQuery" (2-4 concrete English words) and "imagePrompt" (10-16 concrete English words${params.isCartoon ? ', colorful 3D cartoon style' : ''}).
Return strictly valid JSON.`;

  const batchSize = isGroqChain ? 6 : 14;
  const totalBatches = Math.ceil(params.scenes.length / batchSize);
  let batchCount = 0;

  for (let offset = 0; offset < params.scenes.length; offset += batchSize) {
    if (batchCount > 0 && isGroqChain) {
      await new Promise((r) => setTimeout(r, 450));
    }
    batchCount++;
    if (params.onBatchProgress) {
      await params.onBatchProgress(batchCount, totalBatches);
    }

    const batch = params.scenes.slice(offset, offset + batchSize);
    const maxCandidatesPerScene = isGroqChain ? 5 : 8;
    const userPrompt = JSON.stringify({
      topic: params.topic.slice(0, 100),
      niche: params.niche,
      isCartoon: params.isCartoon,
      scenes: batch.map((s) => ({
        sceneNumber: s.sceneNumber,
        narration: s.narration.slice(0, isGroqChain ? 140 : 200),
        visualDescription: s.visualDescription.slice(0, isGroqChain ? 120 : 170),
        primaryKeyword: s.primaryKeyword,
        candidates: s.candidates.slice(0, maxCandidatesPerScene).map((c) => ({
          idx: c.idx,
          type: c.mediaType,
          src: c.provider,
          desc: c.description.slice(0, isGroqChain ? 95 : 140),
          score: c.lexicalScore,
        })),
      })),
      schema: {
        decisions: [
          {
            sceneNumber: batch[0].sceneNumber,
            selectedIdx: 0,
            confidence: 88,
            refinedQuery: 'optional 2-4 word concrete english query if null',
            imagePrompt: 'optional 10-16 word concrete english visual prompt if null',
          },
        ],
      },
    });

    try {
      const raw = await ai.generateJson<{
        decisions?: Array<{
          sceneNumber?: number;
          selectedIdx?: number | null;
          confidence?: number;
          refinedQuery?: string;
          imagePrompt?: string;
        }>;
      }>(systemPrompt, userPrompt, {
        maxOutputTokens: isGroqChain ? 1100 : 2200,
      });

      const validSceneMap = new Map(batch.map((s) => [s.sceneNumber, s]));
      for (const item of raw.decisions || []) {
        const sn = Number(item.sceneNumber);
        const scene = validSceneMap.get(sn);
        if (!scene) continue;

        const rawIdx = item.selectedIdx;
        const validIdx =
          typeof rawIdx === 'number' &&
          Number.isInteger(rawIdx) &&
          scene.candidates.some((c) => c.idx === rawIdx)
            ? rawIdx
            : null;
        const conf = Math.max(0, Math.min(100, Math.round(Number(item.confidence ?? (validIdx !== null ? 70 : 20)))));
        decisions.set(sn, {
          sceneNumber: sn,
          selectedIdx: conf >= 55 ? validIdx : null,
          confidence: conf,
          refinedQuery: typeof item.refinedQuery === 'string' && item.refinedQuery.trim()
            ? item.refinedQuery.trim().slice(0, 80)
            : undefined,
          imagePrompt: typeof item.imagePrompt === 'string' && item.imagePrompt.trim()
            ? item.imagePrompt.trim().slice(0, 240)
            : undefined,
        });
      }
    } catch (err) {
      console.warn(
        `[AutoTube AI] Batch visual verification chunk (${offset + 1}-${offset + batch.length}) skipped (non-fatal): ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  return decisions;
}


export async function generateSeoMetadataWithAI(
  ai: AIProviderClient,
  params: {
    topic: string;
    niche: string;
    language: string;
    format: string;
    narrationText: string;
    references?: ResearchReference[];
  }
): Promise<GeneratedSeoMetadata> {
  const lang = resolveLanguageMeta(params.language);

  const systemPrompt = `You are a YouTube CTR & SEO growth strategist.
CRITICAL LANGUAGE RULE: ${lang.scriptInstruction} Write title, description, tags, and thumbnailHeadline strictly in ${lang.name} to match the video's spoken language.
Generate high-CTR, accurate, curiosity-driven metadata matching the actual video narration. Include 3-5 concise hashtags and a punchy 2-4 word high-contrast thumbnailHeadline (curiosity/shock trigger). Return strictly valid JSON.`;

  const userPrompt = JSON.stringify({
    topic: params.topic,
    niche: params.niche,
    targetLanguageCode: lang.code,
    targetLanguageName: lang.name,
    languageRequirement: lang.scriptInstruction,
    format: params.format,
    narrationSummary: params.narrationText.slice(0, 1200),
    references: (params.references || []).slice(0, 4),
    requiredJsonSchema: {
      title: `string (<= 95 chars, compelling & accurate, in ${lang.name})`,
      description: `string (engaging description in ${lang.name} with key takeaways and references if provided)`,
      tags: ['tag1', 'tag2'],
      hashtags: ['#tag1', '#tag2'],
      categoryId: '27 (YouTube numeric category ID as string, e.g. 27 Education, 28 Science & Tech)',
      thumbnailHeadline: `string (2-4 bold words in ${lang.name})`,
      thumbnailVisualPrompt: 'string',
    },
  });

  const seo = await ai.generateJson<GeneratedSeoMetadata>(systemPrompt, userPrompt, {
    maxOutputTokens: 1200,
  });
  return {
    title: (seo.title || params.topic).slice(0, 100),
    description: seo.description || params.topic,
    tags: Array.isArray(seo.tags) ? seo.tags.slice(0, 25) : [],
    hashtags: Array.isArray(seo.hashtags) ? seo.hashtags.slice(0, 8) : [],
    categoryId: /^\d+$/.test(String(seo.categoryId || '')) ? String(seo.categoryId) : '27',
    thumbnailHeadline: (seo.thumbnailHeadline || params.topic.split(' ').slice(0, 4).join(' ')).slice(0, 36),
    thumbnailVisualPrompt: seo.thumbnailVisualPrompt || params.topic,
  };
}
