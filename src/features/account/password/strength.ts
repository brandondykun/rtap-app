import commonPasswords from "./common-passwords.json";

export type Strength = {
  level: 0 | 1 | 2 | 3 | 4;
  label: "Too short" | "Not allowed" | "Weak" | "Fair" | "Good" | "Strong";
  allowed: boolean;
  reason?: string;
};

const MIN_LENGTH = 8;
const MAX_LENGTH = 128;
// Django's UserAttributeSimilarityValidator refuses quick_ratio >= 0.7. We match that
// exactly, and also refuse the stricter (and tighter) matching-blocks ratio >= 0.6.
const SERVER_SIMILARITY = 0.7;
const MAX_SIMILARITY = 0.6;
const MIN_PART_LENGTH = 3;

let commonSet: Set<string> | undefined;
const isCommon = (password: string): boolean => {
  commonSet ??= new Set(commonPasswords as string[]);
  return commonSet.has(password.toLowerCase().trim());
};

// difflib's SequenceMatcher.quick_ratio: 2 * shared characters / total characters.
const quickRatio = (a: string, b: string): number => {
  const total = a.length + b.length;
  if (total === 0) return 1;
  const counts = new Map<string, number>();
  for (const ch of b) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let shared = 0;
  for (const ch of a) {
    const left = counts.get(ch) ?? 0;
    if (left > 0) {
      shared += 1;
      counts.set(ch, left - 1);
    }
  }
  return (2 * shared) / total;
};

// difflib's SequenceMatcher.ratio: 2 * characters in matching blocks / total characters.
const matchingChars = (a: string, b: string): number => {
  let best = 0;
  let ai = 0;
  let bj = 0;
  let prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) {
      if (a[i - 1] === b[j - 1]) {
        cur[j] = prev[j - 1] + 1;
        if (cur[j] > best) {
          best = cur[j];
          ai = i - best;
          bj = j - best;
        }
      }
    }
    prev = cur;
  }
  if (best === 0) return 0;
  return (
    best +
    matchingChars(a.slice(0, ai), b.slice(0, bj)) +
    matchingChars(a.slice(ai + best), b.slice(bj + best))
  );
};

const ratio = (a: string, b: string): number => {
  const total = a.length + b.length;
  return total === 0 ? 1 : (2 * matchingChars(a, b)) / total;
};

// Python's \W on text: anything but a letter, a number or "_". JavaScript's \W is ASCII-only,
// so it would split "françoise" at the "ç" and miss passwords the server refuses.
const WORD_BREAK = /[^\p{L}\p{N}_]+/u;

const closeToEmail = (password: string, email: string): boolean => {
  const pw = password.toLowerCase();
  const value = email.trim().toLowerCase();
  if (!value) return false;
  const at = value.lastIndexOf("@");
  const local = at >= 0 ? value.slice(0, at) : value;
  const parts = [value, local, ...value.split(WORD_BREAK)].filter(
    (p) => p.length > 0,
  );
  // Containment only looks at the local part: domain labels like "com" or "mail"
  // would otherwise refuse passwords the server accepts.
  const localParts = [local, ...local.split(WORD_BREAK)].filter(
    (p) => p.length >= MIN_PART_LENGTH,
  );
  if (localParts.some((part) => pw.includes(part) || part.includes(pw)))
    return true;
  return parts.some(
    (part) =>
      quickRatio(pw, part) >= SERVER_SIMILARITY ||
      ratio(pw, part) >= MAX_SIMILARITY,
  );
};

const refused = (
  reason: string,
  label: "Too short" | "Not allowed" = "Not allowed",
): Strength => ({
  level: 0,
  label,
  allowed: false,
  reason,
});

export function passwordStrength(password: string, email: string): Strength {
  const chars = Array.from(password);
  if (chars.length < MIN_LENGTH)
    return refused("At least 8 characters.", "Too short");
  if (chars.length > MAX_LENGTH) return refused("At most 128 characters.");
  // Numbers first: most all-digit passwords are also common, and this is the clearer reason.
  if (/^\p{N}+$/u.test(password)) return refused("Can't be only numbers.");
  if (isCommon(password)) return refused("Too common.");
  if (closeToEmail(password, email)) return refused("Too close to your email.");

  const classes = [/\p{Ll}/u, /\p{Lu}/u, /\p{N}/u, /[^\p{L}\p{N}]/u].filter(
    (re) => re.test(password),
  ).length;
  let score =
    (chars.length >= 12 ? 1 : 0) +
    (chars.length >= 16 ? 1 : 0) +
    (classes >= 2 ? 1 : 0) +
    (classes >= 3 ? 1 : 0);
  // Few distinct characters (aaaaaaaa...) are weak whatever the length.
  if (new Set(chars).size < 5) score = 0;
  const level = Math.max(1, Math.min(4, score)) as 1 | 2 | 3 | 4;
  const label = (["Weak", "Fair", "Good", "Strong"] as const)[level - 1];
  return { level, label, allowed: true };
}
