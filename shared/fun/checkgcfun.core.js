// "for:anya.v3:all@>=3.1.0"

export const FUN_CHECK_COMMANDS = Object.freeze([
  { name: "gaycheck", alias: [], react: "👨🏼‍❤️‍👨🏻" },
  { name: "cutecheck", alias: [], react: "🥺" },
  { name: "lesbicheck", alias: ["lesbiancheck"], react: "💄" },
  { name: "hornycheck", alias: [], react: "💦" },
  { name: "prettycheck", alias: [], react: "🦋" },
  { name: "lovelycheck", alias: [], react: "🌹" },
  { name: "uglycheck", alias: [], react: "🤢" },
  { name: "handsomecheck", alias: [], react: "🌟" },
  { name: "smartcheck", alias: [], react: "😼" },
  { name: "dumbcheck", alias: [], react: "🥴" },
  { name: "strongcheck", alias: [], react: "💪🏻" },
  { name: "weakcheck", alias: [], react: "😩" },
  { name: "perfectcheck", alias: [], react: "✨" },
  { name: "flirtycheck", alias: [], react: "😚" },
  { name: "simpcheck", alias: [], react: "🫠" },
  { name: "genzcheck", alias: [], react: "🤓" },
  { name: "sigmacheck", alias: [], react: "🔥" },
  { name: "rizzcheck", alias: ["rizcheck"], react: "😏" },
  { name: "maturecheck", alias: [], react: "❤️" },
  { name: "vibeycheck", alias: [], react: "🎶" },
  { name: "wholesomecheck", alias: [], react: "🥰" },
  { name: "toxiccheck", alias: [], react: "☠️" },
  { name: "dripcheck", alias: [], react: "💧" },
  { name: "savagecheck", alias: [], react: "😈" },
  { name: "cringecheck", alias: [], react: "😬" },
  { name: "edgycheck", alias: [], react: "🖤" },
  { name: "nerdcheck", alias: [], react: "🤓" },
  { name: "chadcheck", alias: [], react: "😎" },
  { name: "goblincheck", alias: [], react: "👹" },
  { name: "gigachadcheck", alias: [], react: "💪" },
  { name: "sturdycheck", alias: [], react: "🕺" },
  { name: "wokecheck", alias: [], react: "🌍" },
  { name: "basiccheck", alias: [], react: "💁‍♀️" },
  { name: "suscheck", alias: [], react: "👀" },
  { name: "basedcheck", alias: [], react: "🧠" },
  { name: "kingcheck", alias: [], react: "👑" },
  { name: "queencheck", alias: [], react: "👸" },
  { name: "lgbtqcheck", alias: [], react: "🏳️‍🌈" },
  { name: "beautifulcheck", alias: ["beautycheck"], react: "😍" },
]);

export const POSITIVE_TRAITS = Object.freeze([
  "good", "helpful", "joyful", "kind", "brave", "friendly", "cheerful",
  "ambitious", "energetic", "honest", "funny", "creative", "thoughtful",
  "caring", "optimistic", "curious", "adventurous", "trustworthy",
  "practical", "loyal", "patient", "sincere", "supportive", "generous",
  "wise", "humble", "passionate", "perceptive", "resilient", "mature",
  "sensitive", "tolerant", "modest", "open-minded", "empathetic",
  "compassionate", "charming", "adaptable", "dedicated", "enthusiastic",
  "gentle", "genuine", "hardworking", "humorous", "independent",
  "insightful", "inspiring", "level-headed", "nurturing", "polite",
  "positive", "responsible", "selfless", "sophisticated", "spontaneous",
  "sympathetic", "understanding", "warm", "witty", "diligent",
  "reliable", "tactful", "versatile", "considerate", "faithful",
  "forgiving", "grateful", "idealistic", "just", "lively", "persistent",
  "resourceful", "sociable", "steadfast", "unselfish", "vigilant",
]);

export const NEGATIVE_TRAITS = Object.freeze([
  "bad", "mean", "cowardly", "hostile", "gloomy", "lazy", "dishonest",
  "impulsive", "selfish", "pessimistic", "indifferent", "fearful",
  "untrustworthy", "disloyal", "impatient", "insincere", "critical",
  "stingy", "foolish", "arrogant", "apathetic", "oblivious", "fragile",
  "childish", "insensitive", "intolerant", "antisocial", "showy",
  "aggressive", "bossy", "cold", "controlling", "cynical", "defensive",
  "demanding", "disrespectful", "domineering", "envious", "greedy",
  "harsh", "hateful", "ignorant", "imprudent", "insecure", "jealous",
  "manipulative", "moody", "narcissistic", "overbearing", "paranoid",
  "petty", "prejudiced", "reckless", "rude", "self-centered", "spiteful",
  "stubborn", "superficial", "unforgiving", "vain", "vindictive",
  "boastful", "chaotic", "clumsy", "conceited", "deceitful", "defiant",
  "dependent", "disorganized", "distant", "egotistical", "grumpy",
  "inflexible", "inconsistent", "obsessive", "overconfident", "overcritical",
  "overemotional", "overzealous", "passive-aggressive", "pompous",
  "possessive", "resentful", "sarcastic", "secretive", "self-indulgent",
  "short-tempered", "sneaky", "ungrateful", "unstable", "vague",
  "vengeful", "volatile", "withdrawn",
]);

export const NEUTRAL_TRAITS = Object.freeze([
  "serious", "emotional", "quiet", "introverted", "extroverted",
  "observant", "reserved", "unpredictable", "dreamy", "realistic",
  "skeptical", "logical", "dreamer", "philosophical", "competitive",
  "traditional", "free-spirited", "eccentric", "detached", "melancholic",
  "stoic", "neutral", "objective", "frugal", "shy", "bold", "analytical",
  "balanced", "calm", "cautious", "careful", "charismatic", "complicated",
  "conservative", "decisive", "diplomatic", "imaginative", "intuitive",
  "judgmental", "laid-back", "liberal", "minimalistic", "mysterious",
  "nervous", "open", "pragmatic", "rational", "reflective",
  "risk-taking", "sentimental", "straightforward", "subtle", "unassuming",
  "unique", "unorthodox", "vulnerable", "zealous",
]);

export const ALL_CHARACTER_TRAITS = Object.freeze([
  ...POSITIVE_TRAITS.map((trait) => ({ trait, vibe: "Positive", icon: "✨" })),
  ...NEGATIVE_TRAITS.map((trait) => ({ trait, vibe: "Chaotic", icon: "🔥" })),
  ...NEUTRAL_TRAITS.map((trait) => ({ trait, vibe: "Neutral", icon: "🌗" })),
]);

export function randomPercent() {
  return Math.floor(Math.random() * 101);
}

export function randomCharacterResult() {
  const picked = ALL_CHARACTER_TRAITS[Math.floor(Math.random() * ALL_CHARACTER_TRAITS.length)];
  const label = picked.trait.charAt(0).toUpperCase() + picked.trait.slice(1);
  return { trait: label, vibe: picked.vibe, icon: picked.icon };
}

export function randomTrait() {
  return randomCharacterResult().trait;
}
