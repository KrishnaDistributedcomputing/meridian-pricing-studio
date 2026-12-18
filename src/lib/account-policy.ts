const RESERVED = [
  "admin",
  "administrator",
  "root",
  "system",
  "support",
  "api",
  "auth",
  "login",
  "signup",
  "register",
  "owner",
  "superuser",
  "moderator",
  "meridian",
  "null",
  "undefined",
] as const;

const RESERVED_NAMES = new Set<string>(RESERVED);

const COMMON_PASSWORDS = new Set(
  [
    "password123!",
    "password1234!",
    "admin123456!",
    "qwerty123456!",
    "welcome12345!",
    "welcome123456!",
    "changeme123!",
    "letmein12345!",
    "passw0rd123!",
    "p@ssw0rd1234",
    "p@ssword123!",
    "summer2024!!",
    "winter2024!!",
    "azure123456!",
    "iloveyou123!",
    "monkey12345!",
    "dragon12345!",
    "football123!",
    "baseball123!",
    "trustno1!abc",
    "abc123456789!",
    "admin@123456",
    "qwertyuiop1!",
    "password!234",
    "welcome1!2345",
    "meridian123!",
  ].map((value) => value.toLowerCase()),
);

const SPECIAL = /[!@#$%^&*()_+=[\]{}|;:'",.<>?/-]/;

export type PolicyRule = { id: string; label: string; pass: boolean };

const USERNAME_MESSAGES: Record<string, string> = {
  length: "Usernames are 4 to 32 characters.",
  charset: "Use lowercase letters, numbers, dots, underscores, or hyphens.",
  start: "Usernames start with a letter.",
  end: "Usernames end with a letter or number.",
  consecutive: "Don't use two dots, underscores, or hyphens in a row.",
  reserved: "That username is reserved.",
};

const PASSWORD_MESSAGES: Record<string, string> = {
  length: "Passwords are 12 to 128 characters.",
  upper: "Include an uppercase letter.",
  lower: "Include a lowercase letter.",
  number: "Include a number.",
  special: "Include a special character.",
  username: "The password can't contain the username.",
  edges: "Don't start or end the password with a space.",
  common: "That password is too common.",
};

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function usernameRules(raw: string): PolicyRule[] {
  const name = normalizeUsername(raw);
  return [
    { id: "length", label: "4 to 32 characters", pass: name.length >= 4 && name.length <= 32 },
    { id: "charset", label: "Letters, numbers, dots, underscores, or hyphens", pass: /^[a-z0-9._-]+$/.test(name) },
    { id: "start", label: "Starts with a letter", pass: /^[a-z]/.test(name) },
    { id: "end", label: "Ends with a letter or number", pass: /[a-z0-9]$/.test(name) },
    { id: "consecutive", label: "No consecutive dots, underscores, or hyphens", pass: name.length > 0 && !/[._-]{2,}/.test(name) },
    { id: "reserved", label: "Not a reserved name", pass: name.length > 0 && !RESERVED_NAMES.has(name) },
  ];
}

export function passwordRules(password: string, username: string): PolicyRule[] {
  const name = normalizeUsername(username);
  const folded = password.toLowerCase();
  return [
    { id: "length", label: "12 to 128 characters", pass: password.length >= 12 && password.length <= 128 },
    { id: "upper", label: "One uppercase letter", pass: /[A-Z]/.test(password) },
    { id: "lower", label: "One lowercase letter", pass: /[a-z]/.test(password) },
    { id: "number", label: "One number", pass: /[0-9]/.test(password) },
    { id: "special", label: "One special character", pass: SPECIAL.test(password) },
    {
      id: "username",
      label: "Does not contain the username",
      pass: password.length > 0 && (name.length === 0 || !folded.includes(name)),
    },
    { id: "edges", label: "No space at the start or end", pass: password.length > 0 && password === password.trim() },
    { id: "common", label: "Not a common password", pass: password.length > 0 && !COMMON_PASSWORDS.has(folded) },
  ];
}

export function usernameError(raw: string): string | null {
  const failed = usernameRules(raw).find((rule) => !rule.pass);
  return failed ? USERNAME_MESSAGES[failed.id] : null;
}

export function passwordError(password: string, username: string): string | null {
  const failed = passwordRules(password, username).find((rule) => !rule.pass);
  return failed ? PASSWORD_MESSAGES[failed.id] : null;
}

export function passwordStrength(password: string, username: string): { score: number; label: string } {
  if (!password) return { score: 0, label: "Start a password" };
  const rules = passwordRules(password, username);
  const score = rules.filter((rule) => rule.pass).length / rules.length;
  if (rules.every((rule) => rule.pass) && password.length >= 16) return { score: 1, label: "Strong" };
  if (rules.every((rule) => rule.pass)) return { score, label: "Good" };
  if (score >= 0.5) return { score, label: "Fair" };
  return { score, label: "Weak" };
}

/**
 * Profile names are always Title Case: the first letter of each word upper case, the rest lower
 * case. A word is a run of letters and digits, so "o'brien" becomes "O'Brien" and "mary-jane"
 * becomes "Mary-Jane". This matches Postgres initcap(), which migration 014 used on stored names.
 */
export function titleCaseName(raw: string): string {
  return raw.replace(/[\p{L}\p{M}\p{N}]+/gu, (word) => {
    const [first = "", ...rest] = Array.from(word.toLocaleLowerCase());
    return first.toLocaleUpperCase() + rest.join("");
  });
}

export function cleanDisplayName(raw: string): string {
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return titleCaseName(cleaned).slice(0, 80).trim();
}

export function cleanEmail(raw: string): { ok: true; email: string } | { ok: false; error: string } {
  const email = raw.trim().toLowerCase();
  if (!email) return { ok: true, email: "" };
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Enter a valid email address, or leave it blank." };
  }
  return { ok: true, email };
}

export function passwordsMatch(password: string, confirm: string): boolean {
  return password.length > 0 && password === confirm;
}
