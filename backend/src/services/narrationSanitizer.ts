export const VOICEOVER_SCRIPT_START = '<<<VOICEOVER_SCRIPT_START>>>';
export const VOICEOVER_SCRIPT_END = '<<<VOICEOVER_SCRIPT_END>>>';
export const VIDEO_VISUAL_INSTRUCTIONS_START = '<<<VIDEO_VISUAL_INSTRUCTIONS_START>>>';
export const VIDEO_VISUAL_INSTRUCTIONS_END = '<<<VIDEO_VISUAL_INSTRUCTIONS_END>>>';

export interface ParsedScriptSections {
  voiceoverScript: string;
  videoVisualInstructions: string;
  hasExplicitDelimiters: boolean;
}

const VISUAL_BLOCK_REGEX =
  /<<<\s*VIDEO_VISUAL_INSTRUCTIONS_START\s*>>>([\s\S]*?)(?:<<<\s*VIDEO_VISUAL_INSTRUCTIONS_END\s*>>>|(?=<<<\s*VOICEOVER_SCRIPT_START\s*>>>)|$)/gi;

const VOICEOVER_BLOCK_REGEX =
  /<<<\s*VOICEOVER_SCRIPT_START\s*>>>([\s\S]*?)(?:<<<\s*VOICEOVER_SCRIPT_END\s*>>>|(?=<<<\s*VIDEO_VISUAL_INSTRUCTIONS_START\s*>>>)|$)/i;

const FALLBACK_VISUAL_HEADING_REGEX =
  /(?:^|\n)\s*(?:={2,}|-{2,}|#{1,4})?\s*\[?\s*VIDEO\s+VISUAL\s+INSTRUCTIONS\s*\]?\s*(?:={2,}|-{2,})?\s*\n([\s\S]*?)(?=(?:\n\s*(?:={2,}|-{2,}|#{1,4})?\s*\[?\s*VOICEOVER\s+SCRIPT\s*\]?\s*(?:={2,}|-{2,})?\s*(?:\n|$))|$)/gi;

const FALLBACK_VOICEOVER_HEADING_REGEX =
  /(?:^|\n)\s*(?:={2,}|-{2,}|#{1,4})?\s*\[?\s*VOICEOVER\s+SCRIPT\s*\]?\s*(?:={2,}|-{2,})?\s*\n([\s\S]*?)(?=(?:\n\s*(?:={2,}|-{2,}|#{1,4})?\s*\[?\s*VIDEO\s+VISUAL\s+INSTRUCTIONS\s*\]?\s*(?:={2,}|-{2,})?\s*(?:\n|$))|$)/i;

/**
 * English/Hinglish/Hindi production, editing, visual, camera, and voice-switching
 * keywords that indicate a parenthetical `( ... )` is an instruction rather than dialogue.
 */
const PAREN_ENGLISH_STAGE_OR_VOICE_REGEX =
  /\b(?:scene|visual|camera|shot|cut|zoom|pan|fade|sfx|sound|music|bgm|pause|beat|laugh|sigh|gasp|whisper|tone|voice|voiceover|vo|overlay|text|caption|banner|b-roll|broll|transition|footage|clip|flash|boom|whoosh|dramatic|energetic|slow|slowly|fast|second|sec|ladies|lady|gents|gentleman|male|female|boy|girl|child|kid|elder|narrator|speaker|character|switch|change|instruction|direction|editing|edit|show|display|play|insert|in\s+hindi|in\s+english|hinglish)\b/i;

const PAREN_INDIC_OR_HINGLISH_STAGE_REGEX =
  /(?:आवाज़|आवाज|वॉइस|awaz|aawaz|बदल|लेडीज|लेडीज़|महिला|औरत|जेंट्स|पुरुष|लड़का|लड़के|लड़की|बच्चा|बच्चे|बच्ची|पति|पत्नी|कथावाचक|सूत्रधार|दृश्य|विजुअल|वीडियो|कैमरा|शॉट|ज़ूम|जूम|निर्देश|इंस्ट्रक्शन|संगीत|म्यूजिक|बैकग्राउंड|साउंड|इफेक्ट|बोलें|बोले|कहें|दिखाएं|दिखाना|लगाएं|चलाएं|रुकें|धीरे|तेज़|तेज|गंभीर|रोते|हंसते|डरते|डरावनी|दुखी|भावुक|ladka|ladke|ladki|mahila|aurat|baccha|bacha|pati|patni|drishya|nirdesh|dikhaye|bolen|badlen)/i;

/**
 * Single-line production / editing / camera / audio / voice-change directive prefixes
 * (before `:` / `-` / `—` / `：`) in English, Hindi, and Hinglish.
 */
const DIRECTIVE_LINE_PREFIX_REGEX =
  /^(?:scene\s*\d*|visual(?:\s*(?:cue|description|prompt|note|instruction|direction|idea))?|b-?roll|camera(?:\s*(?:angle|move|movement|shot))?|shot(?:\s*\d*)?|footage|clip|sfx|sound(?:\s*(?:effect|cue|fx))?|music(?:\s*cue)?|bgm|background(?:\s*(?:music|audio|sound|score))?|audio(?:\s*(?:cue|note|instruction|effect))?|transition|overlay|text\s*on\s*screen|on[-\s]*screen(?:\s*text)?|caption(?:\s*note)?|subtitle(?:\s*note)?|note(?:s)?|direction(?:s)?|stage\s*direction|instruction(?:s)?|edit(?:ing)?(?:\s*(?:note|cue|instruction|tip|guide))?|video(?:\s*(?:instruction|note|cue|idea|prompt|direction|editing|edit|mein\s+kya(?:\s+kab\s+kaise)?\s+karna\s+hai|mein|me))?|voice(?:\s*(?:change|switch|note|direction|instruction|type|style|over\s*note|modulation))?|speaker\s*note|narration\s*(?:note|direction|instruction)|step\s*\d+|tip(?:s)?|timing|timestamp|duration|part\s*\d+\s*(?:note|instruction|visual)|keyword(?:s)?|prompt|दृश्य\s*\d*|विजुअल(?:\s*निर्देश|\s*संकेत|\s*नोट)?|वीडियो(?:\s*निर्देश|\s*संकेत|\s*में\s*क्या(?:\s*कब\s*कैसे)?\s*करना\s*है|\s*एडिटिंग)?|कैमरा|शॉट|निर्देश|इंस्ट्रक्शन|सुझाव|सूचना|टिप|स्टेप\s*\d*|आवाज़(?:\s*बदलें|\s*निर्देश|\s*नोट|\s*प्रकार|\s*चेंज)?|आवाज(?:\s*बदलें|\s*निर्देश|\s*नोट|\s*प्रकार|\s*चेंज)?|वॉइस(?:\s*चेंज|\s*नोट|\s*निर्देश|\s*बदलें)?|बैकग्राउंड(?:\s*म्यूजिक|\s*संगीत)?|संगीत|म्यूजिक|साउंड(?:\s*इफेक्ट)?)\s*[:\-–—：]/i;

/**
 * Standalone stage/editing/voice-switching instruction lines even without a colon.
 */
const STANDALONE_INSTRUCTION_LINE_REGEX =
  /^(?:(?:please\s+)?(?:use|switch\s+to|change\s+(?:the\s+)?voice\s+to|add|show|display|insert|play|cut\s+to|zoom\s+in(?:\s+on)?|fade\s+(?:in|out)(?:\s+to)?)\s+(?:a\s+|the\s+)?(?:female|male|ladies|lady|gents|boy|girl|child|kid|elder|villain|narrator|background\s+music|sad\s+music|happy\s+music|sfx|b-?roll|visual|photo|image|video|clip|text|caption|subtitle)\b.*|(?:now\s+)?(?:change|switch)\s+(?:the\s+)?voice\s+(?:to|here|now).*|(?:अब\s+|यहाँ\s+|यहाँ\s+पर\s+|इसके\s+बाद\s+|फिर\s+)?(?:लड़के|लड़की|महिला|लेडीज|लेडीज़|जेंट्स|पुरुष|बच्चे|बच्ची|पति|पत्नी|नॉरेटर|कथावाचक|आदमी|दादा|दादी)(?:\s+की)?\s+(?:आवाज़|आवाज|वॉइस)\s+(?:में\s+बोलें|में\s+कहें|में|लगाएं|बदलें|करें|आएगी|होगी)[।.!?\s]*$|(?:इस\s+)?वीडियो\s+में\s+(?:आपको\s+|हमको\s+|हमें\s+)?(?:क्या\s+(?:कब\s+कैसे\s+)?करना\s+है|यहाँ\s+(?:पर\s+)?(?:फोटो|वीडियो|म्यूजिक|ज़ूम|जूम|इफेक्ट|आवाज़|आवाज)\s+(?:दिखाएं|लगाएं|डालें|बदलें|करें)).*|(?:इस\s+(?:सीन|दृश्य)\s+में\s+.*(?:दिखाएं|दिखाना\s+है|लगाएं|ज़ूम\s+करें|जूम\s+करें|बदलें)[।.!\s]*))$/i;

/**
 * Leading speaker/role/section labels (with optional `voice` / `की आवाज़` suffix or `(mood)`)
 * stripped when formatting pure single-speaker narration or subtitles.
 */
const SINGLE_SPEAKER_LABEL_PREFIX_REGEX =
  /^(?:narrator|voice\s*over|voiceover|vo|host|anchor|storyteller|speaker(?:\s*\d+)?|character(?:\s*\d+)?|hook|re-?hook|twist|body|intro|outro|ending|cta|call\s*to\s*action|script|husband|wife|boy|girl|lady|ladies|gents|gentleman|male|female|man|woman|child|kid|elder|villain|father|mother|papa|maa|mom|mummy|dad|son|daughter|pati|patni|baccha|bacha|ladka|ladke|ladki|mahila|aurat|purush|kathavachak|sutradhar|dada|dadaji|dadi|baba|आदमी|औरत|महिला|पुरुष|जेंट्स|लेडीज|लेडीज़|लड़का|लड़के|लड़की|बच्चा|बच्चे|बच्ची|पति|पत्नी|कथावाचक|सूत्रधार|माँ|मम्मी|पापा|बेटा|बेटी|दादा|दादाजी|दादी|बाबा|विलेन|भूत)(?:\s+(?:voice|की\s+आवा[जज़]|ki\s+a?awaz))?(?:\s*\([^)\n]{1,40}\))?\s*[:\-–—：]\s*/i;

/**
 * Strips delimiter marker tokens while keeping text clean.
 */
function stripDelimiterMarkers(text: string): string {
  return text
    .replace(/<<<\s*(?:VOICEOVER_SCRIPT|VIDEO_VISUAL_INSTRUCTIONS)_(?:START|END)\s*>>>/gi, ' ')
    .trim();
}

/**
 * Returns true if a string inside parentheses looks like a voice/stage/video direction.
 */
export function isInstructionParenthetical(innerText: string): boolean {
  const clean = innerText.trim();
  if (!clean) return true;
  return (
    PAREN_ENGLISH_STAGE_OR_VOICE_REGEX.test(clean) ||
    PAREN_INDIC_OR_HINGLISH_STAGE_REGEX.test(clean)
  );
}

/**
 * Returns true if an entire line is a production/editing/voice-change instruction
 * that should NEVER appear in narration audio or subtitles.
 */
export function isNonSpokenInstructionLine(rawLine: string): boolean {
  const line = rawLine
    .trim()
    .replace(/^#{1,6}\s+/, '')
    .replace(/^[-*•]\s+/, '')
    .replace(/\*\*|__/g, '')
    .replace(/`/g, '')
    .trim();
  if (!line) return true;
  if (/^(?:={2,}|-{2,})?\s*(?:video\s+visual\s+instructions|voiceover\s+script)\s*(?:={2,}|-{2,})?$/i.test(line)) {
    return true;
  }
  if (DIRECTIVE_LINE_PREFIX_REGEX.test(line)) {
    return true;
  }
  if (STANDALONE_INSTRUCTION_LINE_REGEX.test(line)) {
    return true;
  }
  return false;
}

/**
 * Parses a script payload into two strictly independent sections using explicit delimiters:
 * 1) `videoVisualInstructions`: <<<VIDEO_VISUAL_INSTRUCTIONS_START>>> ... <<<VIDEO_VISUAL_INSTRUCTIONS_END>>>
 * 2) `voiceoverScript`: <<<VOICEOVER_SCRIPT_START>>> ... <<<VOICEOVER_SCRIPT_END>>>
 *
 * Ensures visual/camera/editing instructions are NEVER mixed into the spoken voiceover text.
 */
export function parseDelimitedScriptSections(rawText: string): ParsedScriptSections {
  if (!rawText || !rawText.trim()) {
    return {
      voiceoverScript: '',
      videoVisualInstructions: '',
      hasExplicitDelimiters: false,
    };
  }

  const normalized = rawText.replace(/\r\n?/g, '\n');

  // 1. Extract all Video Visual Instructions blocks independently
  const visualChunks: string[] = [];
  for (const match of normalized.matchAll(VISUAL_BLOCK_REGEX)) {
    const chunk = stripDelimiterMarkers(match[1] || '');
    if (chunk) visualChunks.push(chunk);
  }

  let hasExplicitDelimiters =
    /<<<\s*(?:VOICEOVER_SCRIPT|VIDEO_VISUAL_INSTRUCTIONS)_START\s*>>>/i.test(normalized);

  if (visualChunks.length === 0) {
    for (const match of normalized.matchAll(FALLBACK_VISUAL_HEADING_REGEX)) {
      const chunk = (match[1] || '').trim();
      if (chunk) {
        visualChunks.push(chunk);
        hasExplicitDelimiters = true;
      }
    }
  }

  // 2. Extract Voiceover Script exclusively from its delimited section when present
  let rawVoiceover = '';
  const voMatch = normalized.match(VOICEOVER_BLOCK_REGEX);
  if (voMatch && voMatch[1]) {
    rawVoiceover = voMatch[1];
    hasExplicitDelimiters = true;
  } else {
    const fallbackVoMatch = normalized.match(FALLBACK_VOICEOVER_HEADING_REGEX);
    if (fallbackVoMatch && fallbackVoMatch[1]) {
      rawVoiceover = fallbackVoMatch[1];
      hasExplicitDelimiters = true;
    } else {
      // Remove any visual instructions blocks completely from the residual text
      rawVoiceover = normalized
        .replace(VISUAL_BLOCK_REGEX, ' ')
        .replace(FALLBACK_VISUAL_HEADING_REGEX, ' ');
    }
  }

  const cleanVoiceover = sanitizeSpokenNarration(stripDelimiterMarkers(rawVoiceover));
  const cleanVisualInstructions = visualChunks.join('\n\n').trim();

  return {
    voiceoverScript: cleanVoiceover,
    videoVisualInstructions: cleanVisualInstructions,
    hasExplicitDelimiters,
  };
}

/**
 * Formats separated visual instructions and pure voiceover script into one clearly
 * delimited production document for inspection/storage in `scripts.script_text`.
 */
export function formatDelimitedScriptDocument(
  voiceoverScript: string,
  videoVisualInstructions: string
): string {
  const cleanVo = sanitizeSpokenNarration(voiceoverScript);
  const cleanVis = stripDelimiterMarkers(videoVisualInstructions || '');
  if (!cleanVis) {
    return `${VOICEOVER_SCRIPT_START}\n${cleanVo}\n${VOICEOVER_SCRIPT_END}`;
  }
  return [
    VIDEO_VISUAL_INSTRUCTIONS_START,
    cleanVis,
    VIDEO_VISUAL_INSTRUCTIONS_END,
    '',
    VOICEOVER_SCRIPT_START,
    cleanVo,
    VOICEOVER_SCRIPT_END,
  ].join('\n');
}

/**
 * Strips all non-spoken production instructions, delimited visual blocks, stage directions,
 * scene headers, camera cues, SFX/music tags, voice-switching notes, speaker labels,
 * timestamps, and markdown from a script BEFORE it is sent to TTS synthesis or subtitles.
 */
export function sanitizeSpokenNarration(rawText: string): string {
  if (!rawText) return '';

  // First remove any delimited Video Visual Instructions sections completely
  let text = rawText
    .replace(/\r\n?/g, '\n')
    .replace(VISUAL_BLOCK_REGEX, ' ')
    .replace(FALLBACK_VISUAL_HEADING_REGEX, ' ')
    .replace(/<<<\s*(?:VOICEOVER_SCRIPT|VIDEO_VISUAL_INSTRUCTIONS)_(?:START|END)\s*>>>/gi, ' ')
    // Remove fenced code blocks if any leaked
    .replace(/```[\s\S]*?```/g, ' ')
    // Remove bracketed cues: [Visual: ...], [Scene 1], [SFX: whoosh], [Pause], [Cut to ...]
    .replace(/\[[^\]\n]{1,220}\]/g, ' ')
    // Remove curly-brace tags: {camera pan}, {cheerful}
    .replace(/\{[^}\n]{1,160}\}/g, ' ')
    // Remove parenthetical stage/camera/audio/voice/gender-switch cues anywhere in text (Unicode-safe)
    .replace(/\(([^)\n]{1,220})\)/g, (fullMatch, inner: string) =>
      isInstructionParenthetical(inner) ? ' ' : fullMatch
    )
    // Remove asterisk action cues like *camera zooms in* or *sighs*
    .replace(/\*[^*\n]{1,100}\*/g, ' ');

  const cleanedLines: string[] = [];
  for (const rawLine of text.split('\n')) {
    let line = rawLine.trim();
    if (!line) continue;

    // Strip markdown heading/bullet markers
    line = line
      .replace(/^#{1,6}\s+/, '')
      .replace(/^[-*•]\s+/, '')
      .replace(/^\d+\.\s+(?=(?:scene|visual|shot|hook|cta|ending|narrator|step|instruction|note)\b)/i, '')
      .replace(/\*\*|__/g, '')
      .replace(/`/g, '')
      .trim();

    // Skip entire line if it is a production/editing/voice-change directive
    if (isNonSpokenInstructionLine(line)) {
      continue;
    }

    // Remove leading timestamps like "00:00 - 00:05:" or "0:03 -"
    line = line.replace(/^\d{1,2}:\d{2}(?:\s*[-–—to]+\s*\d{1,2}:\d{2})?\s*[:\-–—]?\s*/i, '');

    // Remove leading speaker/role/section labels while preserving the spoken words after the colon
    line = line.replace(SINGLE_SPEAKER_LABEL_PREFIX_REGEX, '');

    // Re-check line after stripping speaker prefix in case only an instruction remained
    if (!line || isNonSpokenInstructionLine(line)) {
      continue;
    }

    line = line.replace(/\s+/g, ' ').trim();
    if (line) {
      cleanedLines.push(line);
    }
  }

  return cleanedLines
    .join(' ')
    .replace(/\s+([,.;:!?।])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const VOCAL_CUE_CANONICAL_MAP: Record<string, string> = {
  laugh: '[laughs]',
  laughs: '[laughs]',
  laughing: '[laughs]',
  chuckle: '[chuckle]',
  chuckles: '[chuckle]',
  sigh: '[sigh]',
  sighs: '[sigh]',
  sighing: '[sigh]',
  gasp: '[gasp]',
  gasps: '[gasp]',
  whisper: '[whispering]',
  whispers: '[whispering]',
  whispering: '[whispering]',
  pause: '[short pause]',
  'short pause': '[short pause]',
  beat: '[short pause]',
  excited: '[excited]',
  sad: '[sad]',
  dramatic: '[dramatic]',
  serious: '[serious]',
};

/**
 * Prepares expressive voiceover text for Gemini TTS:
 * - Strips all visual/camera/editing/voice-switch directives, timestamps, and speaker headers.
 * - Preserves Unicode emojis (e.g. 😂, 😱, 😢, 🔥) so Gemini's native audio model blends
 *   natural human emotion into the voice.
 * - Preserves and normalizes safe vocal performance tags (e.g. [laughs], (sigh), (whisper),
 *   [pause]) into Gemini-native inline vocal cues without letting visual cues leak through.
 */
export function prepareExpressiveTtsText(rawText: string): string {
  if (!rawText) return '';

  // Temporarily protect whitelisted vocal emotion cues (both [cue] and (cue)) using unique tokens
  // that survive sanitizeSpokenNarration, then restore them in canonical Gemini TTS tag syntax.
  const preservedTags: string[] = [];
  const withProtectedCues = rawText.replace(
    /[\[(]\s*(laughs?|laughing|chuckles?|sighs?|sighing|gasps?|whispers?|whispering|short\s+pause|pause|beat|excited|sad|dramatic|serious)\s*[\])]/gi,
    (_full, inner: string) => {
      const normalizedKey = inner.trim().toLowerCase().replace(/\s+/g, ' ');
      const canonical = VOCAL_CUE_CANONICAL_MAP[normalizedKey];
      if (!canonical) return ' ';
      const idx = preservedTags.push(canonical) - 1;
      return ` \uE000VOCALCUE${idx}\uE001 `;
    }
  );

  const sanitized = sanitizeSpokenNarration(withProtectedCues);
  return sanitized
    .replace(/\uE000VOCALCUE(\d+)\uE001/g, (_m, idxStr: string) => preservedTags[Number(idxStr)] || '')
    .replace(/\s+([,.;:!?।])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Produces crystal-clear text for burned-in ASS captions, SRT files, ElevenLabs TTS, and Whisper word alignment:
 * strips all visual/editing directives, inline vocal tags ([laughs]/[whispering]), and raw Unicode emoji
 * pictographs that can render as empty tofu boxes (□) in Linux/Android subtitle fonts.
 */
export function sanitizeSubtitleDisplayText(rawText: string): string {
  const spoken = sanitizeSpokenNarration(rawText);
  if (!spoken) return '';
  return spoken
    .replace(/[\uFE0E\uFE0F\u200D\u20E3]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, ' ')
    .replace(/\s+([,.;:!?।])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
