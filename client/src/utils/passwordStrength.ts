export type PasswordStrength = {
  score: 0 | 1 | 2 | 3;
  label: "Enter a password" | "Weak" | "Fair" | "Strong";
};

export function estimatePasswordStrength(password: string): PasswordStrength {
  if (password.length === 0) {
    return { score: 0, label: "Enter a password" };
  }
  const normalized = password.toLowerCase();
  const characters = Array.from(normalized);
  const repeatedCharacter =
    characters.length >= 12 &&
    characters.every((character) => character === characters[0]);
  const obviousPattern = [
    "password",
    "0123456789",
    "1234567890",
    "abcdefghij",
    "qwertyuiop",
  ].some((pattern) => normalized.includes(pattern));

  if (password.length < 12 || repeatedCharacter || obviousPattern) {
    return { score: 1, label: "Weak" };
  }
  if (password.length < 16) {
    return { score: 2, label: "Fair" };
  }
  return { score: 3, label: "Strong" };
}
