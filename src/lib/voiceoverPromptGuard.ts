export interface PromptDetectionResult {
  isPrompt: boolean;
  reason: string;
  suggestionExample: string;
}

export const SPOKEN_HINGLISH_EXAMPLE =
  'Dosto, agar aap roz reels edit karne me 2 ghante lagate hain, to ye trick aapka kaam 2 minute me kar degi. Bas apni ready voiceover upload karo, aur dekho kaise auto captions, music aur motion graphics seconds me ready ho jate hain!';

// Clear AI command / prompt / edit instruction patterns (English, Hinglish & Hindi)
const COMMAND_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern:
      /\b(make|create|generate|build|produce|design|craft|prepare|give me|write|draft)\s+(a|an|me\s+a|me|one|some|ek|the|my|this)?\s*(new|viral|short|cool|nice|best|professional|instagram|youtube|ig|yt|promo|motivational|funny|sad)?\s*(reel|video|short|clip|script|voiceover|caption|story|ad|promo|animation|post|content|idea|ideas)\b/i,
    reason: 'Looks like an AI command asking to create a video or script.',
  },
  {
    pattern:
      /\b(edit|trim|cut|crop|enhance|polish|fix|retouch|resize|upscale|filter|blur|color\s*grade|remove\s+bg|remove\s+background|change\s+background|add\s+music|add\s+text|add\s+caption|add\s+subtitle|put\s+text|put\s+logo)\b.*\b(my|this|the|video|reel|clip|photo|image|pic|picture|audio|selfie|face|background|bg)?\b/i,
    reason: 'Looks like an editing instruction instead of spoken voiceover lines.',
  },
  {
    pattern:
      /\b(tell\s+me\s+about|explain\s+about|explain\s+to\s+me|show\s+me\s+how|write\s+about|talk\s+about|summarize|act\s+as|you\s+are\s+a|generate\s+prompt|prompt\s*:|topic\s*:|idea\s*:|reel\s+idea|video\s+idea|video\s+topic|script\s+for|reel\s+for|reel\s+on|video\s+on|reel\s+about|video\s+about|tips\s+for|ideas\s+for|facts\s+about)\b/i,
    reason: 'Looks like a topic prompt or instruction rather than final spoken lines.',
  },
  {
    pattern:
      /\b(reel\s*banao|video\s*banao|short\s*banao|script\s*likho|script\s*banao|banao\s*ek|ek\s*reel\s*bana|ek\s*video\s*bana|mera\s*video\s*edit|meri\s*photo\s*edit|mera\s*photo\s*edit|photo\s*edit\s*kar|video\s*edit\s*kar|background\s*hatao|background\s*change|caption\s*daalo|caption\s*laga)\b/i,
    reason: 'Looks like an instruction in Hinglish instead of spoken voiceover dialogue.',
  },
  {
    pattern:
      /(वीडियो\s*बनाओ|रील\s*बनाओ|स्क्रिप्ट\s*लिखो|फ़ोटो\s*एडिट|फोटो\s*एडिट|वीडियो\s*एडिट|बैकग्राउंड\s*हटाओ|एक\s*वीडियो\s*बना)/u,
    reason: 'Looks like a command in Hindi instead of final spoken voiceover lines.',
  },
];

// Topic-list / bare keyword phrases commonly typed as prompts (e.g. "fitness tips", "gym motivation")
const TOPIC_SUFFIX_REGEX =
  /\b(tips|ideas|facts|hacks|tricks|motivation|motivational|quotes|status|guide|tutorial|routine|benefits|mistakes|rules|secrets|trends|topics|list|examples|summary|review|intro|outro|business|marketing|fitness|workout|diet|skincare|tech|finance|crypto|ai)\b/i;

// Signals that the text IS genuinely spoken dialogue addressed to a viewer
const SPOKEN_SIGNAL_REGEX =
  /\b(dosto|doston|friends|guys|hello|hey|hi|namaste|namaskar|salam|welcome|aaj|agar|kya\s+aap|kya\s+tum|sunno|suno|dekho|socho|jaante|jante|batata|batati|bataunga|bataungi|karo|kijiye|kariye|karein|hota\s+hai|hoti\s+hai|hote\s+hain|raha\s+hai|rahi\s+hai|chahiye|nahi\s+to|isse|aapka|aapki|aapko|apna|apni|apne|humara|hamara|main|mein|mera|meri|toh|matlab|isliye|lekin|kyunki|kyoki|you|your|you're|we|we're|i'm|i'll|let's|here's|here\s+is|this\s+is|stop|listen|imagine|ever\s+wondered|did\s+you\s+know|if\s+you|want\s+to|need\s+to|don't|because|remember|today|watch\s+till|follow\s+for|comment|share\s+this|subscribe)\b/i;

const HINDI_SPOKEN_SIGNAL_REGEX =
  /(दोस्तों|दोस्तो|नमस्ते|नमस्कार|आज|अगर|क्या\s+आप|देखो|सुनो|बताता|बताती|करो|कीजिए|होता\s+है|होती\s+है|चाहिए|आपका|आपकी|आपको|अपना|अपनी|मैं|मेरा|मेरी|तो|इसलिए|लेकिन|क्योंकि)/u;

/**
 * Checks whether the user entered an AI prompt, edit command, or bare topic phrase
 * instead of final spoken voiceover lines.
 */
export function detectVoiceoverPrompt(rawText: string): PromptDetectionResult {
  const text = rawText.trim();
  if (!text) {
    return { isPrompt: false, reason: '', suggestionExample: SPOKEN_HINGLISH_EXAMPLE };
  }

  // Strip common bullet/whitespace noise for word count analysis
  const normalized = text.replace(/\s+/g, ' ');
  const words = normalized.split(' ').filter(Boolean);
  const wordCount = words.length;
  const hasSpokenSignal =
    SPOKEN_SIGNAL_REGEX.test(normalized) || HINDI_SPOKEN_SIGNAL_REGEX.test(normalized);
  const hasSentencePunctuation = /[.!?।,]/.test(normalized);

  // 1. Explicit prompt / command / edit instructions
  for (const rule of COMMAND_PATTERNS) {
    if (rule.pattern.test(normalized)) {
      // Allow legitimate longer spoken sentences that talk *about* making a reel/video
      // when they clearly sound like natural dialogue (e.g., "Dosto, agar aap roz reels edit...")
      const looksExplicitCommandStart =
        /^(please\s+|pls\s+|can\s+you\s+|could\s+you\s+|kindly\s+)?(make|create|generate|build|edit|write|give|show|tell|explain|add|remove|change|put|trim|crop|polish|prompt:|topic:|idea:)/i.test(
          normalized
        );
      if (looksExplicitCommandStart || wordCount <= 9 || !hasSpokenSignal) {
        return {
          isPrompt: true,
          reason: rule.reason,
          suggestionExample: SPOKEN_HINGLISH_EXAMPLE,
        };
      }
    }
  }

  // 2. Leading numeric list prompt like "5 fitness tips" / "top 10 business ideas" / "3 facts about space"
  if (
    wordCount <= 6 &&
    !hasSpokenSignal &&
    /^(top\s+)?\d+\s+[a-z\u0900-\u097F\s-]+$/i.test(normalized) &&
    TOPIC_SUFFIX_REGEX.test(normalized)
  ) {
    return {
      isPrompt: true,
      reason: 'Looks like a short topic title, not a spoken voiceover script.',
      suggestionExample: SPOKEN_HINGLISH_EXAMPLE,
    };
  }

  // 3. Very short bare topic phrases (1–5 words) with no spoken cues or sentence punctuation
  if (wordCount <= 5 && !hasSpokenSignal) {
    if (wordCount <= 2 || TOPIC_SUFFIX_REGEX.test(normalized) || !hasSentencePunctuation) {
      return {
        isPrompt: true,
        reason: 'This looks like a topic phrase instead of full spoken voiceover lines.',
        suggestionExample: SPOKEN_HINGLISH_EXAMPLE,
      };
    }
  }

  // 4. Short 6-word keyword/topic phrase without any spoken markers or punctuation
  if (wordCount === 6 && !hasSpokenSignal && !hasSentencePunctuation && TOPIC_SUFFIX_REGEX.test(normalized)) {
    return {
      isPrompt: true,
      reason: 'Looks like a topic phrase instead of natural spoken dialogue.',
      suggestionExample: SPOKEN_HINGLISH_EXAMPLE,
    };
  }

  return {
    isPrompt: false,
    reason: '',
    suggestionExample: SPOKEN_HINGLISH_EXAMPLE,
  };
}
