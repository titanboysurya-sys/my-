import crypto from 'node:crypto';
import { getSupabaseAdmin } from '../db/supabase.js';
import {
  createAIProviderForUser,
  resolveLanguageMeta,
  targetWordRangeForDuration,
  type AIProviderClient,
  type LLMProviderName,
} from './aiProvider.js';
import { prepareExpressiveTtsText } from './narrationSanitizer.js';
import {
  buildMultiSpeakerScriptPromptInstructions,
  normalizeVoiceCastConfig,
  parseMultiSpeakerDialogueTurns,
  type VoiceCastConfig,
} from './multiSpeakerService.js';

export type ScriptStudioProviderChoice = 'auto' | 'groq' | 'gemini';

export interface ScriptStudioMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  scriptDraft?: string | null;
  providerUsed?: string | null;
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
  voiceCast?: VoiceCastConfig | null;
  messages: ScriptStudioMessage[];
  createdAt: string;
  updatedAt: string;
}

const MAX_SESSIONS_PER_USER = 25;
const MAX_MESSAGES_PER_SESSION = 40;
const MAX_SCRIPT_CHARS = 20_000;
const MAX_MESSAGE_CHARS = 4_000;
const MAX_MEMORY_CHARS = 2_400;

export function normalizeScriptStudioProvider(raw?: string | null): ScriptStudioProviderChoice {
  const clean = (raw || 'auto').trim().toLowerCase();
  if (clean === 'groq') return 'groq';
  if (clean === 'gemini') return 'gemini';
  return 'auto';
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
      voiceCast: normalizeVoiceCastConfig(obj.voiceCast),
      messages,
      createdAt,
      updatedAt,
    });
  }

  return sessions
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_SESSIONS_PER_USER);
}

export function buildScriptStudioPrompts(
  session: ScriptStudioSession,
  userMessage: string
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
      : '4. When writing the voiceover `script`, output PURE spoken narration ready for Gemini TTS / ElevenLabs voiceover (NO [Visual: ...], NO (camera zoom), NO timestamps, NO "Narrator:" labels).';

  const systemPrompt = [
    'You are Yashora AI Script Studio — a world-class viral YouTube Shorts, Instagram Reels, and faceless video scriptwriter with persistent project memory.',
    'CRITICAL MEMORY RULES:',
    '1. ALWAYS maintain full continuity with the project memory summary, current working script draft, and prior conversation history. Never forget characters, plot points, style preferences, tone, or previous episodes/parts.',
    '2. When the user asks to tweak/improve/shorten/lengthen/translate the script, modify the existing current working script thoughtfully instead of discarding their story.',
    '3. When the user asks for "Part 2", "continue", "aage likho", or next scene, continue seamlessly from where the previous part ended while remembering all established characters and facts.',
    multiSpeakerRule,
    '5. Expressive emojis (😂, 😱, 🔥, 😢) and inline vocal performance tags ([laughs], [sigh], [whispering], [gasp], [short pause]) ARE encouraged when they fit the emotion, because Yashora TTS renders them with realistic human expression while keeping subtitles clean.',
    `6. Write the script in ${langMeta.name} (${langMeta.scriptInstruction}) unless the user explicitly asks for another language in their message.`,
    '7. Reply in the same language the user used to chat with you (e.g., Hindi/Hinglish if they message in Hindi/Hinglish, English if English).',
    '8. Output STRICT valid JSON only with exactly these keys:',
    '   { "reply": string, "script": string, "title": string, "memorySummary": string }',
    '   - "reply": Short, helpful conversational message (1-3 sentences) explaining what you wrote or changed.',
    '   - "script": The complete ready-to-voice script for the user to use directly in their video (or keep the existing script unchanged if the user only asked a general question without requesting script changes).',
    '   - "title": Concise project title (max 70 chars). Keep the current title if it is already descriptive, or set a great one if it is still "Untitled Script Project".',
    '   - "memorySummary": Compact updated continuity notes (max 600 chars) capturing core topic, characters, plot/parts covered so far, tone, and user preferences so future turns remember everything.',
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

  const userPrompt = [
    `PROJECT METADATA:`,
    `- Project Title: ${session.title}`,
    `- Niche: ${session.niche}`,
    `- Preferred Script Language: ${langMeta.name}`,
    `- Target Duration: ${session.durationSeconds}s (~${idealWords} words; range ${minWords}-${maxWords} words unless user requests different length)`,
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
    `NEW USER REQUEST:`,
    userMessage.trim(),
    '',
    'Respond with strict JSON: { "reply", "script", "title", "memorySummary" }.',
  ].join('\n');

  return { systemPrompt, userPrompt };
}

interface RawScriptStudioAiOutput {
  reply?: string;
  script?: string;
  title?: string;
  memorySummary?: string;
}

export async function runScriptStudioTurn(
  ai: AIProviderClient,
  session: ScriptStudioSession,
  userMessage: string
): Promise<{
  updatedSession: ScriptStudioSession;
  assistantMessage: ScriptStudioMessage;
  providerUsed: string;
}> {
  const cleanUserMessage = userMessage.trim().slice(0, MAX_MESSAGE_CHARS);
  if (!cleanUserMessage) {
    throw new Error('Please enter a message or script idea.');
  }

  const { systemPrompt, userPrompt } = buildScriptStudioPrompts(session, cleanUserMessage);
  const maxOutputTokens = session.durationSeconds >= 180 ? 4096 : 2400;

  const raw = await ai.generateJson<RawScriptStudioAiOutput>(systemPrompt, userPrompt, {
    maxOutputTokens,
  });

  const rawScript = typeof raw?.script === 'string' ? raw.script.trim() : '';
  let expressiveScript = session.currentScript;
  if (rawScript) {
    if (session.voiceCast?.enabled && session.voiceCast.members.length >= 2) {
      const parsedTurns = parseMultiSpeakerDialogueTurns(rawScript, session.voiceCast);
      expressiveScript =
        parsedTurns.length > 0
          ? parsedTurns.map((t) => `${t.member.speaker}: ${t.expressiveText}`).join('\n')
          : rawScript;
    } else {
      expressiveScript = prepareExpressiveTtsText(rawScript) || rawScript;
    }
  }

  const replyText =
    typeof raw?.reply === 'string' && raw.reply.trim()
      ? raw.reply.trim().slice(0, MAX_MESSAGE_CHARS)
      : rawScript
        ? 'Your script is ready! Review it below or ask me to tweak the hook, tone, length, or write the next part.'
        : 'Updated your project notes.';

  const suggestedTitle =
    typeof raw?.title === 'string' && raw.title.trim()
      ? raw.title.trim().slice(0, 100)
      : '';
  const nextTitle =
    suggestedTitle &&
    (session.title === 'Untitled Script Project' || session.messages.length === 0)
      ? suggestedTitle
      : session.title;

  const nextMemory =
    typeof raw?.memorySummary === 'string' && raw.memorySummary.trim()
      ? raw.memorySummary.trim().slice(0, MAX_MEMORY_CHARS)
      : session.memorySummary || `Topic: ${nextTitle}. Niche: ${session.niche}.`;

  const nowIso = new Date().toISOString();
  const userMsg: ScriptStudioMessage = {
    id: crypto.randomUUID(),
    role: 'user',
    content: cleanUserMessage,
    scriptDraft: null,
    providerUsed: null,
    createdAt: nowIso,
  };

  const assistantMsg: ScriptStudioMessage = {
    id: crypto.randomUUID(),
    role: 'assistant',
    content: replyText,
    scriptDraft: rawScript ? expressiveScript.slice(0, MAX_SCRIPT_CHARS) : null,
    providerUsed: ai.name,
    createdAt: new Date(Date.now() + 1).toISOString(),
  };

  const updatedSession: ScriptStudioSession = {
    ...session,
    title: nextTitle,
    currentScript: expressiveScript.slice(0, MAX_SCRIPT_CHARS),
    memorySummary: nextMemory,
    messages: [...session.messages, userMsg, assistantMsg].slice(-MAX_MESSAGES_PER_SESSION),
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
    voiceCast: normalizeVoiceCastConfig(input.voiceCast),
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
    input.message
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
