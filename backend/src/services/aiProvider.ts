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
  isModelRetiredOrUnsupportedError,
  markGeminiTextModelRetired,
  markGroqModelRetired,
  resolveActiveGeminiTextModels,
  resolveActiveGroqModels,
} from './modelResolver.js';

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
}

export interface ResearchReference {
  title: string;
  source: string;
  url: string;
  publishedAt: string;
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

export interface AIProviderClient {
  readonly name: string;
  generateJson<T>(systemPrompt: string, userPrompt: string): Promise<T>;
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

class GeminiAIProvider implements AIProviderClient {
  readonly name = 'gemini';
  private readonly preferredModel?: string;

  constructor(private readonly apiKey: string, model?: string) {
    const clean = (model || '').trim();
    this.preferredModel = clean && clean.toLowerCase() !== 'auto' ? clean : undefined;
  }

  async generateJson<T>(systemPrompt: string, userPrompt: string): Promise<T> {
    const candidates = (
      await resolveActiveGeminiTextModels(this.apiKey, this.preferredModel)
    ).slice(0, 4);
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
            maxOutputTokens: 8192,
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

  async generateJson<T>(systemPrompt: string, userPrompt: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.7,
        max_tokens: 8192,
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

class GroqAIProvider implements AIProviderClient {
  readonly name = 'groq';
  private readonly preference: string;

  constructor(private readonly apiKey: string, preference = DEFAULT_GROQ_MODEL) {
    this.preference = (preference || DEFAULT_GROQ_MODEL).trim();
  }

  private async requestGroqChat(
    model: string,
    systemPrompt: string,
    userPrompt: string,
    useJsonObjectFormat: boolean
  ): Promise<Response> {
    const body: Record<string, unknown> = {
      model,
      temperature: 0.7,
      max_tokens: 8192,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    };
    if (useJsonObjectFormat) {
      body.response_format = { type: 'json_object' };
    }
    return fetch(`${GROQ_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });
  }

  async generateJson<T>(systemPrompt: string, userPrompt: string): Promise<T> {
    const ensuredSystem = /json/i.test(systemPrompt)
      ? systemPrompt
      : `${systemPrompt}\nReturn strictly valid JSON.`;
    const candidates = (await resolveActiveGroqModels(this.apiKey, this.preference)).slice(0, 5);
    const errors: string[] = [];
    let sawRateLimit = false;

    for (let i = 0; i < candidates.length; i++) {
      const model = candidates[i];
      let res = await this.requestGroqChat(model, ensuredSystem, userPrompt, true);

      // Some newly launched models occasionally reject strict response_format or fail json_validate_failed;
      // retry once without response_format and parse JSON cleanly before moving to the next model.
      if (res.status === 400) {
        const firstErr = await res.text().catch(() => '');
        if (isModelRetiredOrUnsupportedError(res.status, firstErr)) {
          console.warn(
            `[AutoTube AI] Groq model "${model}" retired/decommissioned; auto-switching to next active model.`
          );
          markGroqModelRetired(this.apiKey, model);
          errors.push(`${model}: retired (${res.status})`);
          continue;
        }
        if (/json_validate_failed|response_format/i.test(firstErr)) {
          res = await this.requestGroqChat(model, ensuredSystem, userPrompt, false);
        } else {
          errors.push(`${model}: HTTP 400 (${sanitizeErrorMessage(firstErr)})`);
          continue;
        }
      }

      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const rawText = data.choices?.[0]?.message?.content;
        if (!rawText) {
          errors.push(`${model}: empty completion`);
          continue;
        }
        try {
          return parseJsonLoose<T>(rawText);
        } catch {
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
        errors.push(`${model}: retired (${res.status})`);
        continue;
      }

      if (res.status === 429) {
        sawRateLimit = true;
        errors.push(`${model}: HTTP 429`);
        // Retry once after 1.5s backoff before moving to next model
        await new Promise((r) => setTimeout(r, 1500));
        const retryRes = await this.requestGroqChat(model, ensuredSystem, userPrompt, true);
        if (retryRes.ok) {
          const data = (await retryRes.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const rawText = data.choices?.[0]?.message?.content;
          if (rawText) {
            try {
              return parseJsonLoose<T>(rawText);
            } catch {
              // ignore malformed json on retry
            }
          }
        }
        if (i + 1 < candidates.length) {
          continue;
        }
        throw new Error('Groq API quota or rate limit exceeded (HTTP 429).');
      }

      errors.push(`${model}: HTTP ${res.status} (${sanitizeErrorMessage(errText)})`);
      if (i + 1 < candidates.length) {
        continue;
      }
      throw new Error(`Groq request failed (${res.status}): ${sanitizeErrorMessage(errText)}`);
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

  async generateJson<T>(systemPrompt: string, userPrompt: string): Promise<T> {
    const errors: string[] = [];
    for (let i = 0; i < this.providers.length; i++) {
      const provider = this.providers[i];
      try {
        return await provider.generateJson<T>(systemPrompt, userPrompt);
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

  const systemPrompt = `You are a factual YouTube content strategist.
CRITICAL LANGUAGE RULE: ${lang.scriptInstruction} All suggested topic titles, angles, and whyNow explanations MUST be written in ${lang.name} (even if RSS reference headlines are in English).
Never invent breaking news, statistics, or dates. When source headlines are supplied, base news topics strictly on those verified sources and include their exact URLs and publication dates. Return strictly valid JSON.`;

  const userPrompt = JSON.stringify({
    task: 'Suggest high-retention YouTube video topics',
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
    verifiedNewsSources: rssItems,
    requiredJsonSchema: {
      suggestions: [
        {
          topic: `string (MUST be in ${lang.name})`,
          angle: `string (MUST be in ${lang.name})`,
          whyNow: `string (MUST be in ${lang.name})`,
          references: [{ title: 'string', source: 'string', url: 'string', publishedAt: 'string' }],
        },
      ],
    },
  });

  const result = await ai.generateJson<{ suggestions: TopicSuggestion[] }>(systemPrompt, userPrompt);
  return {
    suggestions: Array.isArray(result.suggestions) ? result.suggestions : [],
    verifiedReferences: rssItems,
  };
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
  }
): Promise<GeneratedScript> {
  const words = targetWordRangeForDuration(params.durationSeconds);
  const lang = resolveLanguageMeta(params.language);
  const hookStyle = params.hookStyle || 'viral_retention';
  const isShortForm = params.durationSeconds <= 95;

  const retentionRules =
    hookStyle === 'viral_retention'
      ? `VIRAL RETENTION ARCHITECTURE (MANDATORY):
- 0-1.5s SCROLL-STOPPER HOOK: Sentence #1 MUST be 4-10 crisp words dropping straight into conflict, a shocking verifiable contrast, or a vivid physical moment. STRICTLY FORBIDDEN openers: "Did you know", "Have you ever wondered", "In today's world", "Imagine if", "Let's dive in", "क्या आप जानते हैं", "आज हम बात करेंगे", "तो चलिए शुरू करते हैं".
- MICRO-RE-HOOKS EVERY 5-7 SECONDS: Every 2 sentences, pivot with tension/contrast ("लेकिन असली मोड़ तब आया", "मगर सच इसके उलट था", "तभी एक गलती ने सब बदल दिया", "But here is the catch", "Until one number changed everything") so viewers never swipe away.
- SHOW DON'T TELL (VISUAL-FIRST WRITING): Every single sentence MUST contain concrete physical subjects, actions, numbers, places, or emotions that can be literally shown on screen in 1-2 seconds — ZERO vague abstract lecturing.
- PUNCHY SPOKEN RHYTHM: Average 5-11 words per sentence. Conversational, natural human voice in ${lang.name} (never stiff textbook translation).${
          isShortForm
            ? `\n- SEAMLESS LOOP PAYOFF: Deliver a sharp final twist whose last words flow naturally back into the first word of the hook for effortless replay.`
            : ''
        }`
      : hookStyle === 'story_arc'
        ? `STORYTELLING ARC: Open right inside the tense turning point (no slow intro), build escalating stakes with vivid sensory details every 5 seconds, hit an unforgettable climax reveal, and close cleanly.`
        : `Write crisp, concrete, engaging spoken narration with zero fluff and vivid visual nouns in every line.`;

  const systemPrompt = `You are a top 1% YouTube retention scriptwriter and visual director whose videos achieve >85% average view duration.
CRITICAL LANGUAGE RULE: ${lang.scriptInstruction} All spoken fields (titleIdea, hook, voiceoverScript, narrationText, ending, callToAction) MUST be written in ${lang.name}. NEVER default to English if the requested language is ${lang.name}.

STRICT TWO-SECTION SEPARATION RULE (MANDATORY):
You MUST explicitly separate "Video Visual Instructions" from "Voiceover Script" using the exact delimiters below so our automated pipeline can parse them independently and NEVER send visual instructions to the Text-to-Speech audio engine:
1. Video Visual Instructions Section (${VIDEO_VISUAL_INSTRUCTIONS_START} ... ${VIDEO_VISUAL_INSTRUCTIONS_END}):
   - Contains ALL shot lists, B-roll footage ideas, camera moves (zoom/pan/cuts), SFX/music cues, timestamps, and on-screen text graphics.
   - This section is NEVER spoken aloud.
2. Voiceover Script Section (${VOICEOVER_SCRIPT_START} ... ${VOICEOVER_SCRIPT_END}):
   - Contains ONLY the pure spoken words that the voice actor will read verbatim into the microphone in ${lang.name}.
   - ZERO visual cues, ZERO camera directions, ZERO [brackets], ZERO (parenthetical stage directions), ZERO *actions*, ZERO SFX tags, ZERO timestamps, and ZERO speaker labels like "Narrator:".
${retentionRules}
Match Voiceover Script spoken word count strictly to ${words.min}-${words.max} words. Do not fabricate facts. Return strictly valid JSON.`;

  const userPrompt = JSON.stringify({
    topic: params.topic,
    niche: params.niche,
    targetLanguageCode: lang.code,
    targetLanguageName: lang.name,
    languageRequirement: lang.scriptInstruction,
    contentStyle: params.contentStyle,
    hookStyle,
    tone: params.tone || 'high-energy engaging',
    durationSeconds: params.durationSeconds,
    targetWordRange: words,
    verifiedReferences: params.references || [],
    sectionDelimiters: {
      videoVisualInstructionsStart: VIDEO_VISUAL_INSTRUCTIONS_START,
      videoVisualInstructionsEnd: VIDEO_VISUAL_INSTRUCTIONS_END,
      voiceoverScriptStart: VOICEOVER_SCRIPT_START,
      voiceoverScriptEnd: VOICEOVER_SCRIPT_END,
    },
    requiredJsonSchema: {
      titleIdea: `string (in ${lang.name})`,
      hook: `string (first 1.5 seconds ultra-punchy spoken hook ONLY, pure speech, no brackets/visual notes, in ${lang.name})`,
      videoVisualInstructions: `string (MUST begin with "${VIDEO_VISUAL_INSTRUCTIONS_START}" and end with "${VIDEO_VISUAL_INSTRUCTIONS_END}"; put ALL scene-by-scene shot cues, camera movements, B-roll ideas, SFX, and overlays ONLY here)`,
      voiceoverScript: `string (MUST begin with "${VOICEOVER_SCRIPT_START}" and end with "${VOICEOVER_SCRIPT_END}"; 100% pure spoken words ONLY in ${lang.name}; ZERO visual instructions, ZERO brackets [], ZERO parentheses (), ZERO labels)`,
      narrationText: `string (exact same pure spoken words as inside voiceoverScript without delimiters, in ${lang.name})`,
      fullScript: `string (production sheet containing BOTH "${VIDEO_VISUAL_INSTRUCTIONS_START}\\n...\\n${VIDEO_VISUAL_INSTRUCTIONS_END}\\n\\n${VOICEOVER_SCRIPT_START}\\n...\\n${VOICEOVER_SCRIPT_END}")`,
      ending: `string (pure spoken closing line in ${lang.name})`,
      callToAction: `string (brief 4-7 word pure spoken CTA in ${lang.name})`,
    },
  });

  const raw = await ai.generateJson<
    Omit<GeneratedScript, 'wordCount'> & {
      voiceoverScript?: string;
      videoVisualInstructions?: string;
    }
  >(systemPrompt, userPrompt);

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

  const narration =
    (parsedFromVoiceover.hasExplicitDelimiters && parsedFromVoiceover.voiceoverScript) ||
    (parsedFromFull.hasExplicitDelimiters && parsedFromFull.voiceoverScript) ||
    parsedFromVoiceover.voiceoverScript ||
    parsedFromNarration.voiceoverScript ||
    parsedFromFull.voiceoverScript ||
    '';

  const cleanHook = sanitizeSpokenNarration(raw.hook || '');
  const cleanEnding = sanitizeSpokenNarration(raw.ending || '');
  const wordCount = narration.split(/\s+/).filter(Boolean).length;

  return {
    titleIdea: (raw.titleIdea || params.topic).trim(),
    hook: cleanHook,
    narrationText: narration,
    fullScript: formatDelimitedScriptDocument(narration, visualInstructions),
    visualInstructions,
    ending: cleanEnding,
    callToAction: sanitizeSpokenNarration(raw.callToAction || ''),
    wordCount,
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

  // Pre-segment the entire script into complete, verbatim semantic beats (sentence/clause-safe)
  // and plan in bounded ~14-beat chunks so 1000-word / 5-15 minute scripts NEVER truncate at ~13 clips!
  const semanticBeats = splitScriptIntoSemanticBeats(
    cleanScript,
    targets.targetWordsPerBeat,
    targets.maxWordsPerBeat,
    targets.maxScenes
  );
  if (semanticBeats.length === 0) {
    throw new Error('Scene breakdown produced zero scenes.');
  }
  const chunks = groupBeatsIntoPlanningChunks(semanticBeats, 14, 210);

  const characterRule = characterBible
    ? `\n5. CHARACTER CONSISTENCY LOCK (MANDATORY): Whenever the main character appears, keep their EXACT appearance, clothing, age, colors, and art style from characterBible ("${characterBible}") consistent across EVERY scene's visualDescription and primaryKeyword, and use mediaTypePreference: "image".`
    : '';

  const systemPrompt = `You are a precision documentary & YouTube visual director matching EVERY spoken voiceover beat 1-to-1 with the EXACT literal visual that belongs on screen while those words are spoken.
RULES:
1. STRICT 1:1 BEAT COVERAGE (MANDATORY): You are given an ordered list of numbered spoken beats (beats[].beatNumber & beats[].spokenText). You MUST return EXACTLY ONE scene object in scenes[] for EVERY SINGLE beatNumber in order — NEVER skip, merge, drop, summarize, or stop early!
2. CONTEXT-AWARE LITERAL VISUALS (NO BROKEN FRAGMENTS):
   - Read previousStoryContext, all beats in this chunk, and upcomingContext together so pronouns ("he", "she", "it", "they", "वह", "उसने") and ongoing action ALWAYS depict the true concrete subject (e.g. if the story is about a school bus driver escaping a wildfire, "he kept driving through smoke" MUST depict "school bus driving through wildfire smoke", NOT a generic man!).
   - Every scene's visualDescription, primaryKeyword (2-4 concrete English words), and 2 distinct alternativeKeywords MUST literally depict what is spoken in THAT exact beat — NEVER repeat the exact same generic primaryKeyword across consecutive beats!
   - If spokenText is in Hindi, Hinglish, or another non-English language, accurately translate the literal physical subject, setting, and action of THAT exact beat into clear, concrete English for visualDescription, primaryKeyword, and alternativeKeywords.
   - NEVER search abstract nouns or vague words (e.g. NEVER use "massive object", "situation", "concept", "future", "problem", "secret", "danger", "facts", "motivation"). Always describe the specific visible real-world scene/person/object/action!
3. SPOKEN-ONLY SUBTITLES: Copy beats[].spokenText verbatim into narration and subtitleText in ${lang.name}. NEVER put visual cues or camera notes into narration/subtitleText.
4. SMART MEDIA TYPE ROUTING:
   - Use mediaTypePreference: "image" whenever the beat mentions a SPECIFIC named real-world person, CEO, politician, company, brand, logo, landmark, historical figure/artifact OR a cartoon / animated / fictional storybook character.
   - Use mediaTypePreference: "video" for concrete filmable real-world footage and actions.
   - Vary transitions naturally across ["punch", "slide_left", "slide_right", "zoom", "flash", "fade"].${characterRule}
Return strictly valid JSON.`;

  const allScenes: GeneratedScene[] = [];
  const transitionsCycle = ['punch', 'slide_left', 'zoom', 'slide_right', 'flash', 'slide_up'];

  for (const chunk of chunks) {
    if (chunk.chunkIndex > 1) {
      await new Promise((r) => setTimeout(r, 700)); // Throttling delay between chunks for Groq rate limit protection
    }
    if (params.onChunkProgress) {
      await params.onChunkProgress(chunk.chunkIndex, chunk.totalChunks);
    }

    const userPrompt = JSON.stringify({
      topic: params.topic,
      niche: params.niche,
      narrationLanguageCode: lang.code,
      narrationLanguageName: lang.name,
      format: params.format,
      editingPace: pace,
      chunkProgress: `${chunk.chunkIndex} of ${chunk.totalChunks}`,
      characterBible: characterBible || undefined,
      previousStoryContext: chunk.previousContext || undefined,
      upcomingContext: chunk.upcomingContext || undefined,
      videoVisualInstructionsContext: visualContext ? visualContext.slice(0, 1500) : undefined,
      beats: chunk.beats,
      requiredJsonSchema: {
        scenes: [
          {
            beatNumber: chunk.beats[0].beatNumber,
            visualDescription: 'concrete literal physical visual scene depicting this exact beat in full story context (in English)',
            primaryKeyword: 'concrete 2-4 word english visual search query specific to this beat',
            alternativeKeywords: ['distinct concrete english alt query 1', 'distinct concrete english alt query 2'],
            mediaTypePreference: 'video or image',
            transition: 'punch | slide_left | slide_right | zoom | flash | fade',
          },
        ],
      },
    });

    type RawChunkScene = Partial<GeneratedScene> & { beatNumber?: number };
    let rawChunkScenes: RawChunkScene[] = [];
    try {
      const result = await ai.generateJson<{ scenes?: RawChunkScene[] }>(systemPrompt, userPrompt);
      rawChunkScenes = Array.isArray(result.scenes) ? result.scenes : [];
    } catch (err) {
      if (chunks.length === 1) {
        throw err;
      }
      console.warn(
        `[AutoTube AI] Scene chunk ${chunk.chunkIndex}/${chunk.totalChunks} failed (${
          err instanceof Error ? err.message : String(err)
        }); retrying once before deterministic fallback.`
      );
      try {
        const retry = await ai.generateJson<{ scenes?: RawChunkScene[] }>(systemPrompt, userPrompt);
        rawChunkScenes = Array.isArray(retry.scenes) ? retry.scenes : [];
      } catch {
        rawChunkScenes = [];
      }
    }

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
 * EXACT spoken voiceover beat (automatically batching into ~14-scene calls so 5-10 minute
 * videos with 60-150+ scenes never overflow context or silently skip verification).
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
  }
): Promise<Map<number, SceneVisualVerificationDecision>> {
  const decisions = new Map<number, SceneVisualVerificationDecision>();
  if (params.scenes.length === 0) return decisions;

  const systemPrompt = `You are a strict visual continuity director verifying that EVERY video scene's visual literally matches the exact spoken voiceover narration for that beat.
RULES:
1. For each scene, read its spoken "narration" (may be English, Hindi, or Hinglish), its "visualDescription", and its candidate list.
2. Pick "selectedIdx" ONLY if that candidate genuinely and unmistakably depicts the literal subject/action of THAT spoken beat.
3. REJECT generic filler or mismatches (e.g. random man walking stairs, close-up eye, abstract dust particles, unrelated studio anchors, or homonyms like "Fox News studio" when narration is about a forest fox).
4. Give an honest "confidence" score (0-100):
   - 75-100: Direct literal match to what is being spoken.
   - 55-74: Clear topical match that fits naturally on screen.
   - 0-54: Mismatch, vague filler, or wrong subject -> MUST set "selectedIdx": null.
5. Whenever "selectedIdx" is null (or confidence < 60), provide:
   - "refinedQuery": a sharper 2-4 word concrete English search query (no metaphors, no stop words).
   - "imagePrompt": a vivid 10-18 word concrete English visual prompt describing the exact subject, action, setting, and lighting for AI image generation${params.isCartoon ? ' (in colorful 3D cartoon style)' : ''}.
Return strictly valid JSON.`;

  const batchSize = 14;
  let batchCount = 0;
  for (let offset = 0; offset < params.scenes.length; offset += batchSize) {
    if (batchCount > 0) {
      await new Promise((r) => setTimeout(r, 600)); // Throttling delay between verification batches for Groq rate limit protection
    }
    batchCount++;
    const batch = params.scenes.slice(offset, offset + batchSize);
    const userPrompt = JSON.stringify({
      topic: params.topic,
      niche: params.niche,
      isCartoon: params.isCartoon,
      scenes: batch.map((s) => ({
        sceneNumber: s.sceneNumber,
        narration: s.narration.slice(0, 220),
        visualDescription: s.visualDescription.slice(0, 180),
        primaryKeyword: s.primaryKeyword,
        candidates: s.candidates.map((c) => ({
          idx: c.idx,
          mediaType: c.mediaType,
          provider: c.provider,
          description: c.description.slice(0, 160),
          lexicalScore: c.lexicalScore,
        })),
      })),
      requiredJsonSchema: {
        decisions: [
          {
            sceneNumber: batch[0].sceneNumber,
            selectedIdx: 0,
            confidence: 88,
            refinedQuery: 'optional 2-4 word concrete english query if selectedIdx is null',
            imagePrompt: 'optional 10-18 word vivid literal visual prompt if selectedIdx is null',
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
      }>(systemPrompt, userPrompt);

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
    narrationSummary: params.narrationText.slice(0, 2000),
    references: params.references || [],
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

  const seo = await ai.generateJson<GeneratedSeoMetadata>(systemPrompt, userPrompt);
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
