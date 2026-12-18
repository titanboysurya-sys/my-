import crypto from 'node:crypto';
import { getSupabaseAdmin } from '../db/supabase.js';
import {
  createAIProviderForUser,
  fetchVerifiedWikipediaFacts,
  isFactualHistoricalNiche,
  resolveLanguageMeta,
  targetWordRangeForDuration,
  verifyScriptAccuracyAndCompletenessWithAI,
  wikipediaFactsToResearchReferences,
  type AIProviderClient,
  type LLMProviderName,
  type VerifiedWikipediaFact,
} from './aiProvider.js';
import { prepareExpressiveTtsText, sanitizeSpokenNarration } from './narrationSanitizer.js';
import {
  buildMultiSpeakerScriptPromptInstructions,
  normalizeVoiceCastConfig,
  parseMultiSpeakerDialogueTurns,
  type VoiceCastConfig,
} from './multiSpeakerService.js';

export type ScriptStudioProviderChoice = 'auto' | 'groq' | 'gemini';

export interface ScriptStudioSourceRef {
  title: string;
  url: string;
}

export interface ScriptStudioVerificationSummary {
  verified: boolean;
  confidenceScore: number;
  factCheckPassed: boolean;
  storyCompletePassed: boolean;
  clarityPassed: boolean;
  hasExactDatePlaceWhoOutcome: boolean;
  issues: string[];
  correctedFactsNote: string;
  sources: ScriptStudioSourceRef[];
}

export interface ScriptStudioScenePrompt {
  sceneNumber: number;
  narrationLine: string;
  visualPrompt: string;
}

export interface ScriptStudioProductionPack {
  wordCount: number;
  estimatedSeconds: number;
  targetSeconds: number;
  pacingStatus: 'ideal' | 'too_short' | 'too_long';
  pacingNote: string;
  hookScore: number;
  hookFeedback: string;
  storyCompletenessScore: number;
  youtubeTitle: string;
  youtubeDescription: string;
  hashtags: string[];
  thumbnailTextIdea: string;
  scenePrompts: ScriptStudioScenePrompt[];
}

export interface ScriptStudioMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  scriptDraft?: string | null;
  providerUsed?: string | null;
  verification?: ScriptStudioVerificationSummary | null;
  productionPack?: ScriptStudioProductionPack | null;
  createdAt: string;
}

export interface ScriptStudioSession {
  id: string;
  title: string;
  niche: string;
  language: string;
  preferredProvider: ScriptStudioProviderChoice;
  durationSeconds: number;
  currentScript: string;
  memorySummary: string;
  characterBible?: string;
  referenceStyleScript?: string;
  factCheckEnabled?: boolean;
  voiceCast?: VoiceCastConfig | null;
  lastVerification?: ScriptStudioVerificationSummary | null;
  lastProductionPack?: ScriptStudioProductionPack | null;
  messages: ScriptStudioMessage[];
  createdAt: string;
  updatedAt: string;
}

const MAX_SESSIONS_PER_USER = 25;
const MAX_MESSAGES_PER_SESSION = 40;
const MAX_SCRIPT_CHARS = 20_000;
const MAX_MESSAGE_CHARS = 4_000;
const MAX_MEMORY_CHARS = 2_400;
const MAX_REFERENCE_STYLE_CHARS = 4_000;

export function normalizeScriptStudioProvider(raw?: string | null): ScriptStudioProviderChoice {
  const clean = (raw || 'auto').trim().toLowerCase();
  if (clean === 'groq') return 'groq';
  if (clean === 'gemini') return 'gemini';
  return 'auto';
}

function normalizeVerificationSummary(raw: unknown): ScriptStudioVerificationSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawSources = Array.isArray(obj.sources) ? obj.sources : [];
  const sources: ScriptStudioSourceRef[] = rawSources
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .map((s) => ({
      title: typeof s.title === 'string' ? s.title.trim().slice(0, 140) : 'Source',
      url: typeof s.url === 'string' ? s.url.trim().slice(0, 300) : '',
    }))
    .filter((s) => s.url.startsWith('https://') || s.url.startsWith('http://'))
    .slice(0, 5);

  const issues = Array.isArray(obj.issues)
    ? obj.issues
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 220))
        .slice(0, 6)
    : [];

  return {
    verified: Boolean(obj.verified),
    confidenceScore: Math.max(0, Math.min(100, Math.round(Number(obj.confidenceScore ?? 0) || 0))),
    factCheckPassed: Boolean(obj.factCheckPassed),
    storyCompletePassed: Boolean(obj.storyCompletePassed),
    clarityPassed: Boolean(obj.clarityPassed),
    hasExactDatePlaceWhoOutcome: Boolean(obj.hasExactDatePlaceWhoOutcome),
    issues,
    correctedFactsNote:
      typeof obj.correctedFactsNote === 'string' ? obj.correctedFactsNote.trim().slice(0, 600) : '',
    sources,
  };
}

function normalizeProductionPack(raw: unknown): ScriptStudioProductionPack | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const pacingRaw = typeof obj.pacingStatus === 'string' ? obj.pacingStatus : 'ideal';
  const pacingStatus: 'ideal' | 'too_short' | 'too_long' =
    pacingRaw === 'too_short' || pacingRaw === 'too_long' ? pacingRaw : 'ideal';

  const hashtags = Array.isArray(obj.hashtags)
    ? obj.hashtags
        .filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
        .map((h) => {
          const clean = h.trim().replace(/\s+/g, '');
          return clean.startsWith('#') ? clean.slice(0, 40) : `#${clean.slice(0, 39)}`;
        })
        .slice(0, 12)
    : [];

  const rawScenes = Array.isArray(obj.scenePrompts) ? obj.scenePrompts : [];
  const scenePrompts: ScriptStudioScenePrompt[] = rawScenes
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .slice(0, 8)
    .map((s, idx) => ({
      sceneNumber: Math.max(1, Math.round(Number(s.sceneNumber || idx + 1) || idx + 1)),
      narrationLine:
        typeof s.narrationLine === 'string' ? s.narrationLine.trim().slice(0, 260) : '',
      visualPrompt:
        typeof s.visualPrompt === 'string' ? s.visualPrompt.trim().slice(0, 360) : '',
    }))
    .filter((s) => s.visualPrompt.length > 0 || s.narrationLine.length > 0);

  return {
    wordCount: Math.max(0, Math.round(Number(obj.wordCount || 0) || 0)),
    estimatedSeconds: Math.max(0, Math.round(Number(obj.estimatedSeconds || 0) || 0)),
    targetSeconds: Math.max(15, Math.min(1800, Math.round(Number(obj.targetSeconds || 60) || 60))),
    pacingStatus,
    pacingNote: typeof obj.pacingNote === 'string' ? obj.pacingNote.trim().slice(0, 220) : '',
    hookScore: Math.max(1, Math.min(10, Math.round(Number(obj.hookScore || 7) || 7))),
    hookFeedback:
      typeof obj.hookFeedback === 'string' ? obj.hookFeedback.trim().slice(0, 240) : '',
    storyCompletenessScore: Math.max(
      0,
      Math.min(100, Math.round(Number(obj.storyCompletenessScore ?? 85) || 0))
    ),
    youtubeTitle:
      typeof obj.youtubeTitle === 'string' ? obj.youtubeTitle.trim().slice(0, 100) : '',
    youtubeDescription:
      typeof obj.youtubeDescription === 'string'
        ? obj.youtubeDescription.trim().slice(0, 800)
        : '',
    hashtags,
    thumbnailTextIdea:
      typeof obj.thumbnailTextIdea === 'string' ? obj.thumbnailTextIdea.trim().slice(0, 64) : '',
    scenePrompts,
  };
}

export function normalizeScriptStudioSessions(raw: unknown): ScriptStudioSession[] {
  if (!Array.isArray(raw)) return [];
  const sessions: ScriptStudioSession[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : crypto.randomUUID();
    const createdAt =
      typeof obj.createdAt === 'string' && obj.createdAt.trim()
        ? obj.createdAt.trim()
        : new Date().toISOString();
    const updatedAt =
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : createdAt;
    const rawMsgs = Array.isArray(obj.messages) ? obj.messages : [];
    const messages: ScriptStudioMessage[] = [];
    for (const m of rawMsgs.slice(-MAX_MESSAGES_PER_SESSION)) {
      if (!m || typeof m !== 'object') continue;
      const mObj = m as Record<string, unknown>;
      const role = mObj.role === 'assistant' ? 'assistant' : 'user';
      const content = typeof mObj.content === 'string' ? mObj.content.slice(0, MAX_MESSAGE_CHARS) : '';
      if (!content.trim() && !(typeof mObj.scriptDraft === 'string' && mObj.scriptDraft.trim())) {
        continue;
      }
      messages.push({
        id: typeof mObj.id === 'string' && mObj.id.trim() ? mObj.id.trim() : crypto.randomUUID(),
        role,
        content,
        scriptDraft:
          typeof mObj.scriptDraft === 'string' && mObj.scriptDraft.trim()
            ? mObj.scriptDraft.slice(0, MAX_SCRIPT_CHARS)
            : null,
        providerUsed:
          typeof mObj.providerUsed === 'string' && mObj.providerUsed.trim()
            ? mObj.providerUsed.trim()
            : null,
        verification: normalizeVerificationSummary(mObj.verification),
        productionPack: normalizeProductionPack(mObj.productionPack),
        createdAt:
          typeof mObj.createdAt === 'string' && mObj.createdAt.trim()
            ? mObj.createdAt.trim()
            : updatedAt,
      });
    }

    sessions.push({
      id,
      title:
        typeof obj.title === 'string' && obj.title.trim()
          ? obj.title.trim().slice(0, 100)
          : 'Untitled Script Project',
      niche:
        typeof obj.niche === 'string' && obj.niche.trim()
          ? obj.niche.trim().slice(0, 60)
          : 'Facts',
      language:
        typeof obj.language === 'string' && obj.language.trim()
          ? obj.language.trim().slice(0, 24)
          : 'hi',
      preferredProvider: normalizeScriptStudioProvider(
        typeof obj.preferredProvider === 'string' ? obj.preferredProvider : 'auto'
      ),
      durationSeconds: Math.max(
        15,
        Math.min(1800, Number(obj.durationSeconds || 60) || 60)
      ),
      currentScript:
        typeof obj.currentScript === 'string'
          ? obj.currentScript.slice(0, MAX_SCRIPT_CHARS)
          : '',
      memorySummary:
        typeof obj.memorySummary === 'string'
          ? obj.memorySummary.slice(0, MAX_MEMORY_CHARS)
          : '',
      characterBible:
        typeof obj.characterBible === 'string'
          ? obj.characterBible.trim().slice(0, 600)
          : '',
      referenceStyleScript:
        typeof obj.referenceStyleScript === 'string'
          ? obj.referenceStyleScript.trim().slice(0, MAX_REFERENCE_STYLE_CHARS)
          : '',
      factCheckEnabled: obj.factCheckEnabled !== false,
      voiceCast: normalizeVoiceCastConfig(obj.voiceCast),
      lastVerification: normalizeVerificationSummary(obj.lastVerification),
      lastProductionPack: normalizeProductionPack(obj.lastProductionPack),
      messages,
      createdAt,
      updatedAt,
    });
  }

  return sessions
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_SESSIONS_PER_USER);
}

function isStrictlyFactualScriptStudioContext(niche: string, text: string): boolean {
  const cleanNiche = niche.trim().toLowerCase();
  if (/(history|historical|facts?|documentary|science|biography|educational|news|world)/i.test(cleanNiche)) {
    return true;
  }
  const lower = text.toLowerCase();
  return /\b(history|historical|itihaas|itihas|true story|sachchi|incident|ghatna|19\d\d|20\d\d|18\d\d|president|war|country|about china|about india)\b/i.test(
    lower
  );
}

function shouldGroundWithWikipedia(niche: string, text: string, explicitFactCheck: boolean): boolean {
  if (explicitFactCheck) return true;
  return isStrictlyFactualScriptStudioContext(niche, text);
}

export function analyzeScriptPacingAndQuality(params: {
  script: string;
  targetDurationSeconds: number;
  title?: string;
  niche?: string;
  hookScore?: number;
  hookFeedback?: string;
  storyCompletenessScore?: number;
  youtubeTitle?: string;
  youtubeDescription?: string;
  hashtags?: string[];
  thumbnailTextIdea?: string;
  scenePrompts?: ScriptStudioScenePrompt[];
  verification?: ScriptStudioVerificationSummary | null;
}): ScriptStudioProductionPack {
  const spokenOnly = sanitizeSpokenNarration(params.script) || params.script.trim();
  const words = spokenOnly.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const estimatedSeconds = Math.max(4, Math.round(wordCount / 2.35));
  const targetSeconds = Math.max(15, Math.min(1800, Math.round(params.targetDurationSeconds || 60)));
  const { min: minWords, max: maxWords } = targetWordRangeForDuration(targetSeconds);

  let pacingStatus: 'ideal' | 'too_short' | 'too_long' = 'ideal';
  let pacingNote = `Perfect fit for ~${targetSeconds}s (${wordCount} words ≈ ${estimatedSeconds}s).`;
  if (wordCount < Math.max(12, Math.round(minWords * 0.8))) {
    pacingStatus = 'too_short';
    pacingNote = `A bit short for ${targetSeconds}s (${wordCount} words ≈ ${estimatedSeconds}s; aim ~${minWords}-${maxWords} words).`;
  } else if (wordCount > Math.round(maxWords * 1.2)) {
    pacingStatus = 'too_long';
    pacingNote = `Runs long for ${targetSeconds}s (${wordCount} words ≈ ${estimatedSeconds}s; trim closer to ${minWords}-${maxWords} words).`;
  }

  // Deterministic hook fallback if LLM didn't return one
  const lines = params.script
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  const firstLine = lines[0] || '';
  const hasHookSignal =
    firstLine.length >= 12 &&
    (/[?!😱🔥🤯⚠️❤️]|imagine|sochiye|kya aap|jante|ghante|saal|secret|never|how|why/i.test(
      firstLine
    ) ||
      /\d/.test(firstLine));
  const computedHook = params.hookScore
    ? Math.max(1, Math.min(10, Math.round(params.hookScore)))
    : hasHookSignal
      ? 8
      : 6;

  const computedCompleteness =
    typeof params.storyCompletenessScore === 'number'
      ? Math.max(0, Math.min(100, Math.round(params.storyCompletenessScore)))
      : params.verification
        ? Math.max(
            40,
            Math.round(
              (params.verification.storyCompletePassed ? 50 : 20) +
                (params.verification.clarityPassed ? 30 : 10) +
                (params.verification.hasExactDatePlaceWhoOutcome ? 20 : 0)
            )
          )
        : lines.length >= 3 && wordCount >= 35
          ? 86
          : 65;

  // Fallback scene prompts split cleanly by lines if LLM omitted scenePrompts
  const fallbackScenes: ScriptStudioScenePrompt[] =
    params.scenePrompts && params.scenePrompts.length > 0
      ? params.scenePrompts.slice(0, 6)
      : lines.slice(0, 5).map((line, idx) => ({
          sceneNumber: idx + 1,
          narrationLine: line.slice(0, 220),
          visualPrompt: `Cinematic atmospheric visual illustrating: ${line
            .replace(/^[^:]{1,24}:\s*/, '')
            .replace(/\[[^\]]+\]/g, '')
            .trim()
            .slice(0, 140)}`,
        }));

  const defaultHashtags = [
    '#shorts',
    '#viral',
    '#storytime',
    params.niche ? `#${params.niche.toLowerCase().replace(/[^a-z0-9]/g, '')}` : '#facts',
  ].filter((h) => h.length > 1);

  return normalizeProductionPack({
    wordCount,
    estimatedSeconds,
    targetSeconds,
    pacingStatus,
    pacingNote,
    hookScore: computedHook,
    hookFeedback:
      params.hookFeedback?.trim() ||
      (computedHook >= 8
        ? 'Strong scroll-stopping opening with curiosity/emotion.'
        : 'Try opening with a sharper number, shock fact, or direct question.'),
    storyCompletenessScore: computedCompleteness,
    youtubeTitle:
      params.youtubeTitle?.trim() || (params.title || 'Viral Story Short').slice(0, 95),
    youtubeDescription:
      params.youtubeDescription?.trim() ||
      `${(params.title || 'Watch this complete story').slice(0, 120)} — Watch till the end and share your thoughts in comments!`,
    hashtags:
      params.hashtags && params.hashtags.length > 0 ? params.hashtags : defaultHashtags,
    thumbnailTextIdea:
      params.thumbnailTextIdea?.trim() ||
      firstLine.replace(/[^\p{L}\p{N}\s?!]/gu, '').trim().slice(0, 42) ||
      'SHOCKING TRUTH!',
    scenePrompts: fallbackScenes,
  })!;
}

export function buildScriptStudioPrompts(
  session: ScriptStudioSession,
  userMessage: string,
  options?: {
    wikipediaFacts?: VerifiedWikipediaFact[];
    correctiveFeedback?: string;
    analyzeOnly?: boolean;
  }
): { systemPrompt: string; userPrompt: string } {
  const langMeta = resolveLanguageMeta(session.language);
  const { min: minWords, max: maxWords } = targetWordRangeForDuration(session.durationSeconds);
  const idealWords = Math.round((minWords + maxWords) / 2);

  const hasMultiSpeakerCast = Boolean(
    session.voiceCast?.enabled && session.voiceCast.members.length >= 2
  );
  const multiSpeakerRule =
    hasMultiSpeakerCast && session.voiceCast
      ? buildMultiSpeakerScriptPromptInstructions(session.voiceCast)
      : '4. STRICT CLEAN-NARRATION RULE: Output 100% PURE spoken words in `script` ready for voiceover TTS and subtitles. NEVER include instructions about what/when/how to make the video ("वीडियो में क्या कब कैसे करना है"), NO editing notes, NO camera directions ([Visual: ...], (camera zoom)), NO timestamps, NO voice-switching notes like "(ladies voice)" or "(लड़के की आवाज़ में)", and NO speaker labels like "Narrator:". Put all explanation/guidance ONLY inside `reply`, and all visual ideas ONLY inside `scenePrompts`.';

  const systemPrompt = [
    'You are Yashora AI Script Studio — a world-class viral YouTube Shorts, Instagram Reels, and faceless video scriptwriter with persistent project memory, strict historical fact-checking, and production packaging.',
    'CRITICAL MEMORY & STORY RULES:',
    '1. ALWAYS maintain full continuity with the project memory summary, current working script draft, and prior conversation history. Never forget characters, plot points, style preferences, tone, or previous episodes/parts.',
    '2. When the user asks to tweak/improve/shorten/lengthen/translate the script, modify the existing current working script thoughtfully instead of discarding their story.',
    '3. When the user asks for "Part 2", "continue", "aage likho", or next scene, continue seamlessly from where the previous part ended while remembering all established characters and facts.',
    multiSpeakerRule,
    '5. Keep `script` 100% pure spoken words — NEVER insert bracketed English vocal cues ([laughs], [sigh], [whispering], [gasp], [short pause]) or editing/visual/voice-change directions inside `script`, because TTS models can speak those words aloud.',
    `6. Write the script in ${langMeta.name} (${langMeta.scriptInstruction}) unless the user explicitly asks for another language in their message.`,
    '7. Reply in the same language the user used to chat with you (e.g., Hindi/Hinglish if they message in Hindi/Hinglish, English if English).',
    '8. FACTUAL & CHRONOLOGICAL COHERENCE: For real events, history, countries, science, or true stories, EVERY fact (year, place, names, cause, duration, and final outcome/parinaam) MUST be 100% historically accurate — follow verified Wikipedia/source facts when provided, tell a crystal-clear beginning-middle-outcome arc, and NEVER leave a story hanging without its outcome.',
    '9. Output STRICT valid JSON only with these exact keys:',
    '   {',
    '     "reply": string,',
    '     "script": string,',
    '     "title": string,',
    '     "memorySummary": string,',
    '     "hookScore": number (1-10),',
    '     "hookFeedback": string,',
    '     "storyCompletenessScore": number (0-100),',
    '     "youtubeTitle": string (punchy clickable YT title <= 90 chars),',
    '     "youtubeDescription": string (engaging 2-3 sentence YT description),',
    '     "hashtags": string[] (5-8 relevant hashtags starting with #),',
    '     "thumbnailTextIdea": string (2-5 bold words for thumbnail),',
    '     "scenePrompts": [{ "sceneNumber": number, "narrationLine": string, "visualPrompt": string }] (3-6 scene visual prompts matching the script)',
    '   }',
  ].join('\n');

  const recentMessages = session.messages.slice(-14).map((msg, idx) => {
    const speaker = msg.role === 'user' ? 'USER' : 'ASSISTANT';
    const draftNote =
      msg.scriptDraft && msg.scriptDraft.trim()
        ? `\n  [Script Draft at turn ${idx + 1} (${msg.scriptDraft.trim().split(/\s+/).length} words)]: ${msg.scriptDraft
            .trim()
            .slice(0, 700)}${msg.scriptDraft.length > 700 ? ' ...' : ''}`
        : '';
    return `${speaker}: ${msg.content.trim()}${draftNote}`;
  });

  const wikiBlock =
    options?.wikipediaFacts && options.wikipediaFacts.length > 0
      ? [
          '',
          'VERIFIED WIKIPEDIA / ENCYCLOPEDIA FACTS (USE THESE ACCURATE DATES, NAMES & OUTCOMES):',
          ...options.wikipediaFacts.map(
            (f, i) => `${i + 1}. ${f.title} (${f.url}): ${f.summary}`
          ),
        ]
      : [];

  const refStyleBlock = session.referenceStyleScript?.trim()
    ? [
        '',
        'REFERENCE STYLE TO CLONE (COPY THIS EXACT HOOK STYLE, LINE RHYTHM, EMOTIONAL PACING, STORY ARC & AUDIENCE QUESTION ENDING):',
        session.referenceStyleScript.trim(),
      ]
    : [];

  const userPrompt = [
    `PROJECT METADATA:`,
    `- Project Title: ${session.title}`,
    `- Niche: ${session.niche}`,
    `- Preferred Script Language: ${langMeta.name}`,
    `- Target Duration: ${session.durationSeconds}s (~${idealWords} words; range ${minWords}-${maxWords} words unless user requests different length)`,
    `- Fact-Check Grounding: ${session.factCheckEnabled !== false ? 'ENABLED (strict accuracy & complete outcome)' : 'Standard'}`,
    ...(session.characterBible?.trim()
      ? [`- Locked Character Visual Bible: ${session.characterBible.trim()}`]
      : []),
    ...(hasMultiSpeakerCast && session.voiceCast
      ? [
          `- Locked Series Voice Cast (${session.voiceCast.members.length} speakers): ${session.voiceCast.members
            .map((m) => `${m.speaker} (${m.roleType}, voice=${m.voiceId})`)
            .join(', ')}`,
        ]
      : []),
    ...wikiBlock,
    ...refStyleBlock,
    '',
    `PERSISTENT PROJECT MEMORY:`,
    session.memorySummary.trim() || '(New project — establish clear continuity notes after this turn.)',
    '',
    `CURRENT WORKING SCRIPT DRAFT:`,
    session.currentScript.trim() || '(No script draft yet.)',
    '',
    `RECENT CONVERSATION HISTORY (${recentMessages.length} turns):`,
    recentMessages.length > 0 ? recentMessages.join('\n') : '(First message in this project.)',
    '',
    options?.analyzeOnly
      ? 'TASK: Analyze the CURRENT WORKING SCRIPT DRAFT above for hook score, story completeness, YouTube SEO pack, and scene prompts. Keep "script" identical unless an accuracy error must be corrected.'
      : `NEW USER REQUEST:\n${userMessage.trim()}`,
    ...(options?.correctiveFeedback
      ? [
          '',
          `FACT-CHECK AUDIT FOUND ISSUES — FIX ALL OF THEM NOW:\n${options.correctiveFeedback}`,
        ]
      : []),
    '',
    'Respond with strict JSON only.',
  ].join('\n');

  return { systemPrompt, userPrompt };
}

interface RawScriptStudioAiOutput {
  reply?: string;
  script?: string;
  title?: string;
  memorySummary?: string;
  hookScore?: number;
  hookFeedback?: string;
  storyCompletenessScore?: number;
  youtubeTitle?: string;
  youtubeDescription?: string;
  hashtags?: string[];
  thumbnailTextIdea?: string;
  scenePrompts?: Array<{
    sceneNumber?: number;
    narrationLine?: string;
    visualPrompt?: string;
  }>;
}

export interface RunScriptStudioTurnOptions {
  forceFactCheck?: boolean;
  analyzeOnly?: boolean;
  wikipediaFacts?: VerifiedWikipediaFact[];
}

export async function runScriptStudioTurn(
  ai: AIProviderClient,
  session: ScriptStudioSession,
  userMessage: string,
  options: RunScriptStudioTurnOptions = {}
): Promise<{
  updatedSession: ScriptStudioSession;
  assistantMessage: ScriptStudioMessage;
  providerUsed: string;
}> {
  const cleanUserMessage = userMessage.trim().slice(0, MAX_MESSAGE_CHARS);
  if (!cleanUserMessage && !options.analyzeOnly) {
    throw new Error('Please enter a message or script idea.');
  }

  const effectiveMessage =
    cleanUserMessage || 'Verify facts, score hook strength, and generate YouTube & scene pack.';
  const forceFactCheck = Boolean(options.forceFactCheck);
  const useGrounding = shouldGroundWithWikipedia(
    session.niche,
    `${session.title} ${effectiveMessage} ${session.currentScript.slice(0, 300)}`,
    forceFactCheck
  );

  let wikipediaFacts: VerifiedWikipediaFact[] = options.wikipediaFacts || [];
  if (
    wikipediaFacts.length === 0 &&
    (forceFactCheck || (useGrounding && session.factCheckEnabled !== false))
  ) {
    const querySeed =
      options.analyzeOnly && session.title && session.title !== 'Untitled Script Project'
        ? session.title
        : effectiveMessage.length >= 6
          ? effectiveMessage
          : session.title;
    try {
      wikipediaFacts = await fetchVerifiedWikipediaFacts(
        querySeed,
        session.language,
        3
      );
    } catch {
      wikipediaFacts = [];
    }
  }

  const wikiSources: ScriptStudioSourceRef[] = wikipediaFactsToResearchReferences(wikipediaFacts).map(
    (r) => ({ title: r.title, url: r.url })
  );

  const maxOutputTokens = session.durationSeconds >= 180 ? 4096 : 2800;

  const formatDraftText = (draft: string): string => {
    const trimmed = draft.trim();
    if (!trimmed) return '';
    if (session.voiceCast?.enabled && session.voiceCast.members.length >= 2) {
      const parsedTurns = parseMultiSpeakerDialogueTurns(trimmed, session.voiceCast);
      if (parsedTurns.length > 0) {
        return parsedTurns.map((t) => `${t.member.speaker}: ${t.expressiveText}`).join('\n');
      }
    }
    return prepareExpressiveTtsText(trimmed) || sanitizeSpokenNarration(trimmed) || trimmed;
  };

  const firstPrompt = buildScriptStudioPrompts(session, effectiveMessage, {
    wikipediaFacts,
    analyzeOnly: options.analyzeOnly,
  });

  let raw = await ai.generateJson<RawScriptStudioAiOutput>(
    firstPrompt.systemPrompt,
    firstPrompt.userPrompt,
    { maxOutputTokens }
  );

  let rawScript = typeof raw?.script === 'string' ? raw.script.trim() : '';
  let expressiveScript = rawScript ? formatDraftText(rawScript) : session.currentScript;

  let verificationSummary: ScriptStudioVerificationSummary | null = null;
  const shouldAuditFacts =
    expressiveScript.trim().length > 0 &&
    (forceFactCheck || (session.factCheckEnabled !== false && useGrounding));

  if (shouldAuditFacts) {
    let audit = await verifyScriptAccuracyAndCompletenessWithAI(ai, {
      topic: session.title !== 'Untitled Script Project' ? session.title : effectiveMessage,
      niche: session.niche,
      language: session.language,
      contentStyle: 'chronological_true_story',
      narrationText: expressiveScript,
      factualGroundings: wikipediaFacts,
      requireHistoricalAccuracy:
        forceFactCheck || isFactualHistoricalNiche(session.niche, effectiveMessage),
    });

    // If factual or completeness issues were flagged during generation, perform 1 corrective refinement pass
    if (!audit.verified && (audit.issues.length > 0 || audit.correctedFactsNote)) {
      const fixInstructions = [
        ...audit.issues,
        audit.correctedFactsNote ? `Verified facts to use: ${audit.correctedFactsNote}` : '',
      ]
        .filter(Boolean)
        .join('\n- ');

      const retrySession: ScriptStudioSession = {
        ...session,
        currentScript: expressiveScript,
      };
      const retryPrompt = buildScriptStudioPrompts(
        retrySession,
        options.analyzeOnly
          ? 'Fix all flagged factual or story completeness issues in the script while preserving tone.'
          : effectiveMessage,
        {
          wikipediaFacts,
          correctiveFeedback: fixInstructions,
        }
      );

      try {
        const retriedRaw = await ai.generateJson<RawScriptStudioAiOutput>(
          retryPrompt.systemPrompt,
          retryPrompt.userPrompt,
          { maxOutputTokens }
        );
        const retriedScript = typeof retriedRaw?.script === 'string' ? retriedRaw.script.trim() : '';
        if (retriedScript) {
          raw = retriedRaw;
          rawScript = retriedScript;
          expressiveScript = formatDraftText(retriedScript);
          audit = await verifyScriptAccuracyAndCompletenessWithAI(ai, {
            topic: session.title !== 'Untitled Script Project' ? session.title : effectiveMessage,
            niche: session.niche,
            language: session.language,
            contentStyle: 'chronological_true_story',
            narrationText: expressiveScript,
            factualGroundings: wikipediaFacts,
            requireHistoricalAccuracy:
              forceFactCheck || isFactualHistoricalNiche(session.niche, effectiveMessage),
          });
        }
      } catch {
        // Keep best available draft and surface audit issues transparently
      }
    }

    verificationSummary = {
      verified: audit.verified,
      confidenceScore: audit.confidenceScore,
      factCheckPassed: audit.factCheckPassed,
      storyCompletePassed: audit.storyCompletePassed,
      clarityPassed: audit.clarityPassed,
      hasExactDatePlaceWhoOutcome: audit.hasExactDatePlaceWhoOutcome,
      issues: audit.issues,
      correctedFactsNote: audit.correctedFactsNote,
      sources: wikiSources,
    };
  }

  const suggestedTitle =
    typeof raw?.title === 'string' && raw.title.trim()
      ? raw.title.trim().slice(0, 100)
      : '';
  const nextTitle =
    suggestedTitle &&
    (session.title === 'Untitled Script Project' || session.messages.length === 0)
      ? suggestedTitle
      : session.title;

  const productionPack = expressiveScript.trim()
    ? analyzeScriptPacingAndQuality({
        script: expressiveScript,
        targetDurationSeconds: session.durationSeconds,
        title: nextTitle,
        niche: session.niche,
        hookScore: raw?.hookScore,
        hookFeedback: raw?.hookFeedback,
        storyCompletenessScore: raw?.storyCompletenessScore,
        youtubeTitle: raw?.youtubeTitle,
        youtubeDescription: raw?.youtubeDescription,
        hashtags: raw?.hashtags,
        thumbnailTextIdea: raw?.thumbnailTextIdea,
        scenePrompts: Array.isArray(raw?.scenePrompts)
          ? raw.scenePrompts.map((s, i) => ({
              sceneNumber: Number(s?.sceneNumber || i + 1),
              narrationLine: String(s?.narrationLine || ''),
              visualPrompt: String(s?.visualPrompt || ''),
            }))
          : undefined,
        verification: verificationSummary,
      })
    : session.lastProductionPack || null;

  const replyText =
    typeof raw?.reply === 'string' && raw.reply.trim()
      ? raw.reply.trim().slice(0, MAX_MESSAGE_CHARS)
      : verificationSummary
        ? verificationSummary.verified
          ? `Fact-check passed (${verificationSummary.confidenceScore}% confidence). Hook score ${productionPack?.hookScore || 8}/10.`
          : `Audit completed (${verificationSummary.confidenceScore}% confidence). Review the highlighted notes before rendering.`
        : rawScript
          ? 'Your script is ready! Review it below or ask me to tweak the hook, tone, length, or write the next part.'
          : 'Updated your project notes.';

  const nextMemory =
    typeof raw?.memorySummary === 'string' && raw.memorySummary.trim()
      ? raw.memorySummary.trim().slice(0, MAX_MEMORY_CHARS)
      : session.memorySummary || `Topic: ${nextTitle}. Niche: ${session.niche}.`;

  const nowIso = new Date().toISOString();
  const userMsg: ScriptStudioMessage = {
    id: crypto.randomUUID(),
    role: 'user',
    content: effectiveMessage,
    scriptDraft: null,
    providerUsed: null,
    createdAt: nowIso,
  };

  const assistantMsg: ScriptStudioMessage = {
    id: crypto.randomUUID(),
    role: 'assistant',
    content: replyText,
    scriptDraft: (rawScript || options.analyzeOnly) && expressiveScript
      ? expressiveScript.slice(0, MAX_SCRIPT_CHARS)
      : null,
    providerUsed: ai.name,
    verification: verificationSummary,
    productionPack,
    createdAt: new Date(Date.now() + 1).toISOString(),
  };

  const nextMessages = options.analyzeOnly
    ? [...session.messages, assistantMsg].slice(-MAX_MESSAGES_PER_SESSION)
    : [...session.messages, userMsg, assistantMsg].slice(-MAX_MESSAGES_PER_SESSION);

  const updatedSession: ScriptStudioSession = {
    ...session,
    title: nextTitle,
    currentScript: expressiveScript.slice(0, MAX_SCRIPT_CHARS),
    memorySummary: nextMemory,
    lastVerification: verificationSummary ?? session.lastVerification ?? null,
    lastProductionPack: productionPack ?? session.lastProductionPack ?? null,
    messages: nextMessages,
    updatedAt: assistantMsg.createdAt,
  };

  return {
    updatedSession,
    assistantMessage: assistantMsg,
    providerUsed: ai.name,
  };
}

export async function listUserScriptStudioSessions(
  userId: string
): Promise<ScriptStudioSession[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('profiles')
    .select('preferences')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  const prefs = (data?.preferences as Record<string, unknown> | null) || {};
  return normalizeScriptStudioSessions(prefs.script_studio_sessions);
}

async function persistUserScriptStudioSessions(
  userId: string,
  sessions: ScriptStudioSession[]
): Promise<ScriptStudioSession[]> {
  const supabase = getSupabaseAdmin();
  const { data: existingProfile, error: readErr } = await supabase
    .from('profiles')
    .select('preferences')
    .eq('user_id', userId)
    .maybeSingle();
  if (readErr) {
    throw new Error(readErr.message);
  }
  const normalized = normalizeScriptStudioSessions(sessions);
  const existingPrefs = (existingProfile?.preferences as Record<string, unknown> | null) || {};
  const mergedPrefs = {
    ...existingPrefs,
    script_studio_sessions: normalized,
  };
  const { error: upsertErr } = await supabase
    .from('profiles')
    .upsert({ user_id: userId, preferences: mergedPrefs }, { onConflict: 'user_id' });
  if (upsertErr) {
    throw new Error(upsertErr.message);
  }
  return normalized;
}

export async function createUserScriptStudioSession(
  userId: string,
  input: {
    title?: string;
    niche?: string;
    language?: string;
    preferredProvider?: ScriptStudioProviderChoice;
    durationSeconds?: number;
    initialScript?: string;
    characterBible?: string;
    referenceStyleScript?: string;
    factCheckEnabled?: boolean;
    voiceCast?: VoiceCastConfig | null;
  }
): Promise<ScriptStudioSession> {
  const existing = await listUserScriptStudioSessions(userId);
  const nowIso = new Date().toISOString();
  const created: ScriptStudioSession = {
    id: crypto.randomUUID(),
    title: input.title?.trim().slice(0, 100) || 'Untitled Script Project',
    niche: input.niche?.trim().slice(0, 60) || 'Facts',
    language: input.language?.trim().slice(0, 24) || 'hi',
    preferredProvider: normalizeScriptStudioProvider(input.preferredProvider),
    durationSeconds: Math.max(15, Math.min(1800, Number(input.durationSeconds || 60) || 60)),
    currentScript: (input.initialScript || '').trim().slice(0, MAX_SCRIPT_CHARS),
    memorySummary: '',
    characterBible: (input.characterBible || '').trim().slice(0, 600),
    referenceStyleScript: (input.referenceStyleScript || '')
      .trim()
      .slice(0, MAX_REFERENCE_STYLE_CHARS),
    factCheckEnabled: input.factCheckEnabled !== false,
    voiceCast: normalizeVoiceCastConfig(input.voiceCast),
    lastVerification: null,
    lastProductionPack: null,
    messages: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  await persistUserScriptStudioSessions(userId, [created, ...existing]);
  return created;
}

export async function updateUserScriptStudioSession(
  userId: string,
  sessionId: string,
  patch: {
    title?: string;
    niche?: string;
    language?: string;
    preferredProvider?: ScriptStudioProviderChoice;
    durationSeconds?: number;
    currentScript?: string;
    characterBible?: string;
    referenceStyleScript?: string;
    factCheckEnabled?: boolean;
    voiceCast?: VoiceCastConfig | null;
  }
): Promise<ScriptStudioSession> {
  const existing = await listUserScriptStudioSessions(userId);
  const idx = existing.findIndex((s) => s.id === sessionId);
  if (idx < 0) {
    throw new Error('Script project not found.');
  }
  const current = existing[idx];
  const updated: ScriptStudioSession = {
    ...current,
    title: patch.title !== undefined ? patch.title.trim().slice(0, 100) || current.title : current.title,
    niche: patch.niche !== undefined ? patch.niche.trim().slice(0, 60) || current.niche : current.niche,
    language: patch.language !== undefined ? patch.language.trim().slice(0, 24) || current.language : current.language,
    preferredProvider:
      patch.preferredProvider !== undefined
        ? normalizeScriptStudioProvider(patch.preferredProvider)
        : current.preferredProvider,
    durationSeconds:
      patch.durationSeconds !== undefined
        ? Math.max(15, Math.min(1800, Number(patch.durationSeconds) || current.durationSeconds))
        : current.durationSeconds,
    currentScript:
      patch.currentScript !== undefined
        ? patch.currentScript.slice(0, MAX_SCRIPT_CHARS)
        : current.currentScript,
    characterBible:
      patch.characterBible !== undefined
        ? patch.characterBible.trim().slice(0, 600)
        : current.characterBible,
    referenceStyleScript:
      patch.referenceStyleScript !== undefined
        ? patch.referenceStyleScript.trim().slice(0, MAX_REFERENCE_STYLE_CHARS)
        : current.referenceStyleScript,
    factCheckEnabled:
      patch.factCheckEnabled !== undefined
        ? Boolean(patch.factCheckEnabled)
        : current.factCheckEnabled,
    voiceCast:
      patch.voiceCast !== undefined
        ? normalizeVoiceCastConfig(patch.voiceCast)
        : current.voiceCast,
    updatedAt: new Date().toISOString(),
  };
  const nextList = [...existing];
  nextList[idx] = updated;
  await persistUserScriptStudioSessions(userId, nextList);
  return updated;
}

export async function deleteUserScriptStudioSession(
  userId: string,
  sessionId: string
): Promise<void> {
  const existing = await listUserScriptStudioSessions(userId);
  const filtered = existing.filter((s) => s.id !== sessionId);
  await persistUserScriptStudioSessions(userId, filtered);
}

export async function sendUserScriptStudioMessage(
  userId: string,
  sessionId: string,
  input: {
    message: string;
    preferredProvider?: ScriptStudioProviderChoice;
    language?: string;
    niche?: string;
    durationSeconds?: number;
    factCheck?: boolean;
    referenceStyleScript?: string;
  }
): Promise<{
  session: ScriptStudioSession;
  assistantMessage: ScriptStudioMessage;
  providerUsed: string;
}> {
  const existing = await listUserScriptStudioSessions(userId);
  const idx = existing.findIndex((s) => s.id === sessionId);
  if (idx < 0) {
    throw new Error('Script project not found.');
  }

  const baseSession = existing[idx];
  const activeSession: ScriptStudioSession = {
    ...baseSession,
    preferredProvider: input.preferredProvider
      ? normalizeScriptStudioProvider(input.preferredProvider)
      : baseSession.preferredProvider,
    language: input.language?.trim() || baseSession.language,
    niche: input.niche?.trim() || baseSession.niche,
    durationSeconds: input.durationSeconds
      ? Math.max(15, Math.min(1800, Number(input.durationSeconds) || baseSession.durationSeconds))
      : baseSession.durationSeconds,
    referenceStyleScript:
      input.referenceStyleScript !== undefined
        ? input.referenceStyleScript.trim().slice(0, MAX_REFERENCE_STYLE_CHARS)
        : baseSession.referenceStyleScript,
    factCheckEnabled:
      input.factCheck !== undefined ? Boolean(input.factCheck) : baseSession.factCheckEnabled,
  };

  const preferredLlm: LLMProviderName | undefined =
    activeSession.preferredProvider === 'groq'
      ? 'groq'
      : activeSession.preferredProvider === 'gemini'
        ? 'gemini'
        : undefined;

  const ai = await createAIProviderForUser(userId, preferredLlm);
  const { updatedSession, assistantMessage, providerUsed } = await runScriptStudioTurn(
    ai,
    activeSession,
    input.message,
    { forceFactCheck: Boolean(input.factCheck) }
  );

  const nextList = [...existing];
  nextList[idx] = updatedSession;
  await persistUserScriptStudioSessions(userId, nextList);

  return {
    session: updatedSession,
    assistantMessage,
    providerUsed,
  };
}

export async function analyzeUserScriptStudioSession(
  userId: string,
  sessionId: string,
  input?: {
    scriptOverride?: string;
    preferredProvider?: ScriptStudioProviderChoice;
  }
): Promise<{
  session: ScriptStudioSession;
  assistantMessage: ScriptStudioMessage;
  providerUsed: string;
}> {
  const existing = await listUserScriptStudioSessions(userId);
  const idx = existing.findIndex((s) => s.id === sessionId);
  if (idx < 0) {
    throw new Error('Script project not found.');
  }
  const baseSession = existing[idx];
  const scriptToCheck = (input?.scriptOverride || baseSession.currentScript || '').trim();
  if (!scriptToCheck) {
    throw new Error('No script draft available to fact-check or analyze.');
  }

  const activeSession: ScriptStudioSession = {
    ...baseSession,
    currentScript: scriptToCheck.slice(0, MAX_SCRIPT_CHARS),
    preferredProvider: input?.preferredProvider
      ? normalizeScriptStudioProvider(input.preferredProvider)
      : baseSession.preferredProvider,
  };

  const preferredLlm: LLMProviderName | undefined =
    activeSession.preferredProvider === 'groq'
      ? 'groq'
      : activeSession.preferredProvider === 'gemini'
        ? 'gemini'
        : undefined;

  const ai = await createAIProviderForUser(userId, preferredLlm);
  const { updatedSession, assistantMessage, providerUsed } = await runScriptStudioTurn(
    ai,
    activeSession,
    'Fact-check and generate Viral Score + YouTube & Scene Pack for current script.',
    { forceFactCheck: true, analyzeOnly: true }
  );

  const nextList = [...existing];
  nextList[idx] = updatedSession;
  await persistUserScriptStudioSessions(userId, nextList);

  return {
    session: updatedSession,
    assistantMessage,
    providerUsed,
  };
}
