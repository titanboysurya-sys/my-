/**
 * Subtitle Studio 2.0 enhancements:
 * 1. Multi-script stylish font family resolution (Latin + Hindi Devanagari)
 * 2. Fast, exact 1-to-1 word-count Devanagari -> Roman Hinglish transliteration
 *    (preserves Whisper word timestamp alignment with zero drift!)
 * 3. Smart viral keyword auto-emphasis (numbers, currency, power words in EN/HI/Hinglish)
 * 4. Emotion cue extraction from expressive scripts before subtitle cleanup
 */

export type SubtitleFontId =
  | 'auto'
  | 'bold_impact'
  | 'rounded_viral'
  | 'cinematic_serif'
  | 'clean_modern';

export type SubtitleScriptMode = 'original' | 'hinglish';

export function normalizeSubtitleFont(raw?: string | null): SubtitleFontId {
  switch ((raw || 'auto').trim().toLowerCase()) {
    case 'bold_impact':
    case 'impact':
    case 'montserrat':
      return 'bold_impact';
    case 'rounded_viral':
    case 'rounded':
    case 'baloo':
      return 'rounded_viral';
    case 'cinematic_serif':
    case 'serif':
      return 'cinematic_serif';
    case 'clean_modern':
    case 'poppins':
    case 'modern':
      return 'clean_modern';
    case 'auto':
    default:
      return 'auto';
  }
}

export function normalizeSubtitleScriptMode(raw?: string | null): SubtitleScriptMode {
  switch ((raw || 'original').trim().toLowerCase()) {
    case 'hinglish':
    case 'roman':
    case 'roman_hindi':
      return 'hinglish';
    case 'original':
    default:
      return 'original';
  }
}

/**
 * Resolves the best ASS Fontname for the requested font pack and script.
 * Note: libass + fontconfig automatically falls back to Noto Sans / Lohit Devanagari
 * if an optional custom TTF is absent in local dev environments.
 */
export function resolveAssFontName(
  fontId: SubtitleFontId,
  presetId: string,
  hasDevanagari: boolean
): string {
  if (fontId === 'rounded_viral') {
    // Baloo 2 supports both bold rounded Devanagari and Latin beautifully
    return 'Baloo 2';
  }
  if (fontId === 'cinematic_serif') {
    return hasDevanagari ? 'Noto Serif' : 'Liberation Serif';
  }
  if (fontId === 'bold_impact') {
    return hasDevanagari ? 'Baloo 2' : 'Montserrat';
  }
  if (fontId === 'clean_modern') {
    return hasDevanagari ? 'Noto Sans' : 'Poppins';
  }

  // 'auto': smart pairing by subtitle preset and script
  if (hasDevanagari) {
    if (presetId === 'capcut_pill' || presetId === 'word_pop' || presetId === 'mrbeast') {
      return 'Baloo 2';
    }
    return 'Noto Sans';
  }

  switch (presetId) {
    case 'mrbeast':
    case 'hormozi':
    case 'word_pop':
      return 'Montserrat';
    case 'capcut_pill':
      return 'Poppins';
    case 'cinematic_gold':
      return 'Liberation Serif';
    default:
      return 'Noto Sans';
  }
}

// High-frequency Hindi words mapped directly to natural conversational Hinglish spelling
const COMMON_HINDI_TO_HINGLISH: Record<string, string> = {
  'है': 'hai',
  'हैं': 'hain',
  'था': 'tha',
  'थी': 'thi',
  'थे': 'the',
  'थीं': 'thin',
  'हूँ': 'hoon',
  'हूं': 'hoon',
  'हो': 'ho',
  'होगा': 'hoga',
  'होगी': 'hogi',
  'होंगे': 'honge',
  'होता': 'hota',
  'होती': 'hoti',
  'होते': 'hote',
  'में': 'mein',
  'मे': 'me',
  'मैं': 'main',
  'मै': 'main',
  'को': 'ko',
  'की': 'ki',
  'के': 'ke',
  'का': 'ka',
  'से': 'se',
  'पर': 'par',
  'पे': 'pe',
  'ने': 'ne',
  'और': 'aur',
  'या': 'ya',
  'कि': 'ki',
  'भी': 'bhi',
  'तो': 'toh',
  'ही': 'hi',
  'नहीं': 'nahi',
  'नही': 'nahi',
  'ना': 'na',
  'मत': 'mat',
  'क्या': 'kya',
  'क्यों': 'kyun',
  'क्योंकि': 'kyunki',
  'कैसे': 'kaise',
  'कैसा': 'kaisa',
  'कैसी': 'kaisi',
  'कब': 'kab',
  'कहाँ': 'kahan',
  'कहां': 'kahan',
  'कौन': 'kaun',
  'किस': 'kis',
  'किसने': 'kisne',
  'यह': 'yeh',
  'वह': 'woh',
  'ये': 'ye',
  'वे': 've',
  'इस': 'is',
  'उस': 'us',
  'इन': 'in',
  'उन': 'un',
  'हम': 'hum',
  'तुम': 'tum',
  'आप': 'aap',
  'वो': 'woh',
  'मेरा': 'mera',
  'मेरी': 'meri',
  'मेरे': 'mere',
  'तेरा': 'tera',
  'तुम्हारा': 'tumhara',
  'आपका': 'aapka',
  'आपकी': 'aapki',
  'हमारा': 'hamara',
  'उनका': 'unka',
  'इसका': 'iska',
  'उसका': 'uska',
  'अपना': 'apna',
  'अपनी': 'apni',
  'अपने': 'apne',
  'लेकिन': 'lekin',
  'मगर': 'magar',
  'परंतु': 'parantu',
  'अगर': 'agar',
  'यदि': 'yadi',
  'जब': 'jab',
  'तब': 'tab',
  'अब': 'ab',
  'अभी': 'abhi',
  'फिर': 'phir',
  'बाद': 'baad',
  'पहले': 'pehle',
  'आज': 'aaj',
  'कल': 'kal',
  'रात': 'raat',
  'दिन': 'din',
  'समय': 'samay',
  'साल': 'saal',
  'महीने': 'mahine',
  'एक': 'ek',
  'दो': 'do',
  'तीन': 'teen',
  'चार': 'chaar',
  'पाँच': 'paanch',
  'पांच': 'paanch',
  'दस': 'das',
  'सौ': 'sau',
  'हज़ार': 'hazaar',
  'हजार': 'hazaar',
  'लाख': 'lakh',
  'करोड़': 'crore',
  'करोड': 'crore',
  'बहुत': 'bahut',
  'ज़्यादा': 'zyada',
  'ज्यादा': 'zyada',
  'कम': 'kam',
  'सब': 'sab',
  'सबको': 'sabko',
  'कुछ': 'kuch',
  'कोई': 'koi',
  'हर': 'har',
  'सिर्फ': 'sirf',
  'केवल': 'keval',
  'बिल्कुल': 'bilkul',
  'शायद': 'shayad',
  'ज़रूर': 'zaroor',
  'जरूर': 'zaroor',
  'असली': 'asli',
  'सच': 'sach',
  'झूठ': 'jhooth',
  'दुनिया': 'duniya',
  'ज़िंदगी': 'zindagi',
  'जिंदगी': 'zindagi',
  'जीवन': 'jeevan',
  'भारत': 'Bharat',
  'देश': 'desh',
  'लोग': 'log',
  'लोगों': 'logon',
  'आदमी': 'aadmi',
  'इंसान': 'insaan',
  'बच्चा': 'bachcha',
  'लड़का': 'ladka',
  'लड़की': 'ladki',
  'दोस्त': 'dost',
  'परिवार': 'parivar',
  'भगवान': 'Bhagwan',
  'मंदिर': 'mandir',
  'जंगल': 'jungle',
  'पैसा': 'paisa',
  'पैसे': 'paise',
  'रुपये': 'rupaye',
  'दिमाग': 'dimaag',
  'दिल': 'dil',
  'आँखें': 'aankhein',
  'आंखें': 'aankhein',
  'कहानी': 'kahani',
  'रहस्य': 'rahasya',
  'खतरनाक': 'khatarnak',
  'अद्भुत': 'adbhut',
  'चौंकाने': 'chaunkane',
  'तुरंत': 'turant',
  'अचानक': 'achanak',
  'जानते': 'jaante',
  'जानना': 'jaanna',
  'जानेंगे': 'jaanenge',
  'देखो': 'dekho',
  'देखिए': 'dekhiye',
  'सुनो': 'suno',
  'सोचो': 'socho',
  'बताता': 'batata',
  'बताते': 'batate',
  'करना': 'karna',
  'करते': 'karte',
  'करता': 'karta',
  'करती': 'karti',
  'करेंगे': 'karenge',
  'किया': 'kiya',
  'सकते': 'sakte',
  'सकता': 'sakta',
  'सकती': 'sakti',
  'रहा': 'raha',
  'रही': 'rahi',
  'रहे': 'rahe',
  'गया': 'gaya',
  'गई': 'gayi',
  'गये': 'gaye',
  'गए': 'gaye',
  'आया': 'aaya',
  'आई': 'aayi',
  'आए': 'aaye',
  'दिया': 'diya',
  'लिया': 'liya',
  'मिला': 'mila',
  'बना': 'bana',
  'बड़ा': 'bada',
  'बड़ी': 'badi',
  'छोटा': 'chhota',
  'नया': 'naya',
  'पुराना': 'purana',
  'अच्छा': 'achha',
  'बुरा': 'bura',
  'सही': 'sahi',
  'गलत': 'galat',
  'जल्दी': 'jaldi',
  'धीरे': 'dheere',
  'यहाँ': 'yahan',
  'वहाँ': 'wahan',
  'अंदर': 'andar',
  'बाहर': 'bahar',
  'ऊपर': 'upar',
  'नीचे': 'neeche',
  'साथ': 'saath',
  'बिना': 'bina',
  'लिए': 'liye',
  'बारे': 'baare',
  'तरह': 'tarah',
  'वजह': 'wajah',
  'बात': 'baat',
  'काम': 'kaam',
  'नाम': 'naam',
  'जगह': 'jagah',
  'रास्ता': 'raasta',
  'दरवाज़ा': 'darwaza',
  'दरवाजा': 'darwaza',
  'वीडियो': 'video',
  'चैनल': 'channel',
  'सब्सक्राइब': 'subscribe',
  'लाइक': 'like',
  'शेयर': 'share',
};

const VOWELS: Record<string, string> = {
  'अ': 'a',
  'आ': 'aa',
  'इ': 'i',
  'ई': 'ee',
  'उ': 'u',
  'ऊ': 'oo',
  'ऋ': 'ri',
  'ए': 'e',
  'ऐ': 'ai',
  'ओ': 'o',
  'औ': 'au',
  'ऑ': 'o',
  'ऍ': 'e',
};

const MATRAS: Record<string, string> = {
  'ा': 'a',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ॉ': 'o',
  'ॅ': 'e',
};

const CONSONANTS: Record<string, string> = {
  'क': 'k',
  'ख': 'kh',
  'ग': 'g',
  'घ': 'gh',
  'ङ': 'ng',
  'च': 'ch',
  'छ': 'chh',
  'ज': 'j',
  'झ': 'jh',
  'ञ': 'ny',
  'ट': 't',
  'ठ': 'th',
  'ड': 'd',
  'ढ': 'dh',
  'ण': 'n',
  'त': 't',
  'थ': 'th',
  'द': 'd',
  'ध': 'dh',
  'न': 'n',
  'प': 'p',
  'फ': 'ph',
  'ब': 'b',
  'भ': 'bh',
  'म': 'm',
  'य': 'y',
  'र': 'r',
  'ल': 'l',
  'व': 'v',
  'श': 'sh',
  'ष': 'sh',
  'स': 's',
  'ह': 'h',
  'ळ': 'l',
  'क़': 'q',
  'ख़': 'kh',
  'ग़': 'gh',
  'ज़': 'z',
  'ड़': 'd',
  'ढ़': 'dh',
  'फ़': 'f',
};

const NUKTA_MAP: Record<string, string> = {
  'क': 'q',
  'ख': 'kh',
  'ग': 'gh',
  'ज': 'z',
  'ड': 'd',
  'ढ': 'dh',
  'फ': 'f',
};

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

const HALANT = '्';
const NUKTA = '़';

function transliterateSingleDevanagariToken(token: string): string {
  // Preserve surrounding punctuation cleanly
  const leadMatch = token.match(/^([^\u0900-\u097F]*)/);
  const trailMatch = token.match(/([^\u0900-\u097F]*)$/);
  const lead = leadMatch ? leadMatch[1] : '';
  const trail = trailMatch ? trailMatch[1] : '';
  const core = token.slice(lead.length, token.length - trail.length);

  if (!core) {
    return token.replace(/।/g, '.');
  }

  // Exact dictionary match first for crisp, natural Hinglish spelling
  const dictHit = COMMON_HINDI_TO_HINGLISH[core];
  if (dictHit) {
    return `${lead}${dictHit}${trail.replace(/।/g, '.')}`;
  }

  let out = '';
  const chars = Array.from(core);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];

    if (ch === '।') {
      out += '.';
      continue;
    }
    if (DEVANAGARI_DIGITS[ch]) {
      out += DEVANAGARI_DIGITS[ch];
      continue;
    }
    if (VOWELS[ch]) {
      out += VOWELS[ch];
      continue;
    }
    if (ch === 'ं' || ch === 'ँ') {
      out += 'n';
      continue;
    }
    if (ch === 'ः') {
      out += 'h';
      continue;
    }

    if (CONSONANTS[ch]) {
      let base = CONSONANTS[ch];
      let idxAfter = i + 1;
      if (next === NUKTA && NUKTA_MAP[ch]) {
        base = NUKTA_MAP[ch];
        idxAfter = i + 2;
        i++;
      }

      const follower = chars[idxAfter];
      if (follower === HALANT) {
        // Explicit virama: suppress inherent schwa
        out += base;
        i++;
      } else if (follower && MATRAS[follower]) {
        out += base + MATRAS[follower];
        i++;
      } else {
        // Hindi schwa deletion at word-final position (e.g., कमल -> kamal, not kamala)
        const isWordEnd = idxAfter >= chars.length;
        const nextIsPunctOrEnd =
          isWordEnd ||
          (!CONSONANTS[follower] && !VOWELS[follower] && follower !== 'ं' && follower !== 'ँ');
        out += nextIsPunctOrEnd ? base : `${base}a`;
      }
      continue;
    }

    if (MATRAS[ch]) {
      out += MATRAS[ch];
      continue;
    }
    if (ch === HALANT || ch === NUKTA) {
      continue;
    }
    out += ch;
  }

  return `${lead}${out}${trail.replace(/।/g, '.')}`;
}

/**
 * Converts Hindi Devanagari text into natural, readable Roman Hinglish while strictly
 * preserving the EXACT word count (1-to-1) so Groq Whisper word timestamps stay perfectly aligned.
 */
export function transliterateDevanagariToHinglish(text: string): string {
  if (!text || !/[\u0900-\u097F]/.test(text)) return text;
  return text
    .split(/(\s+)/)
    .map((part) => {
      if (!part || /^\s+$/.test(part)) return part;
      return transliterateSingleDevanagariToken(part);
    })
    .join('')
    .replace(/\s+\./g, '.')
    .trim();
}

const POWER_EMPHASIS_WORDS = new Set([
  // English viral triggers
  'secret',
  'secrets',
  'warning',
  'never',
  'always',
  'shocking',
  'truth',
  'stop',
  'deadly',
  'viral',
  'million',
  'billion',
  'trillion',
  'free',
  'danger',
  'dangerous',
  'mystery',
  'hidden',
  'miracle',
  'banned',
  'impossible',
  'instant',
  'money',
  'rich',
  'mistake',
  'mistakes',
  'hack',
  'hacks',
  // Hinglish viral triggers
  'rahasya',
  'khatarnak',
  'asli',
  'sach',
  'crore',
  'lakh',
  'hazaar',
  'paisa',
  'paise',
  'bilkul',
  'turant',
  'achanak',
  'chaunkane',
  'adbhut',
  'bhagwan',
  'shakti',
  'jhooth',
  // Hindi Devanagari viral triggers
  'रहस्य',
  'खतरनाक',
  'असली',
  'सच',
  'करोड़',
  'लाख',
  'पैसा',
  'पैसे',
  'बिल्कुल',
  'तुरंत',
  'अचानक',
  'चौंकाने',
  'अद्भुत',
  'भगवान',
  'शक्ति',
  'चेतावनी',
  'सावधान',
]);

/**
 * Returns true if a spoken caption word is a high-impact power word or numeric stat
 * (e.g., "100%", "₹50", "SECRET", "खतरनाक") worthy of automatic visual emphasis.
 */
export function isEmphasisPowerWord(word: string): boolean {
  const clean = word
    .replace(/^[^\p{L}\p{N}%₹$]+|[^\p{L}\p{N}%₹$]+$/gu, '')
    .trim();
  if (!clean) return false;
  // Any numeric figure / currency / percentage (e.g., "100%", "2026", "₹10", "$5M")
  if (/\d/.test(clean)) return true;
  return POWER_EMPHASIS_WORDS.has(clean.toLowerCase());
}

export interface SceneEmotionBadge {
  label: string;
  accentHex: string;
}

/**
 * Extracts a clean, ASCII-safe emotion kicker badge from raw expressive script cues
 * (emojis or inline vocal tags) before subtitle sanitization removes them.
 */
export function extractSceneEmotionBadge(rawScript: string): SceneEmotionBadge | null {
  if (!rawScript) return null;
  if (/😱|😨|😰|\[gasp\]/i.test(rawScript)) {
    return { label: 'SHOCKING', accentHex: '#FF3B6B' };
  }
  if (/🔥|⚡|💥/.test(rawScript)) {
    return { label: 'HOT', accentHex: '#FF7A00' };
  }
  if (/🤫|👻|\[whispering\]/i.test(rawScript)) {
    return { label: 'SECRET', accentHex: '#9D4EDD' };
  }
  if (/⚠️|🚨|☠️/.test(rawScript)) {
    return { label: 'WARNING', accentHex: '#FF2A54' };
  }
  if (/😂|🤣|\[laughs\]|\[chuckle\]/i.test(rawScript)) {
    return { label: 'HAHA', accentHex: '#FFD60A' };
  }
  if (/😢|😭|💔|\[sigh\]/i.test(rawScript)) {
    return { label: 'DEEP', accentHex: '#00D4FF' };
  }
  return null;
}
