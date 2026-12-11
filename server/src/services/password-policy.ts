const commonPasswords = new Set([
  "password1234",
  "password12345",
  "password123456",
  "passw0rd1234",
  "passwordpassword",
  "qwerty123456",
  "qwertyuiop123",
  "123456789012",
  "1234567890123",
  "1234567890123456",
  "letmein123456",
  "welcome123456",
  "admin123456789",
  "iloveyou123456",
  "changeme123456",
]);

const obviousSequences = [
  "0123456789",
  "1234567890",
  "9876543210",
  "abcdefghij",
  "bcdefghijk",
  "cdefghijkl",
  "defghijklm",
  "efghijklmn",
  "fghijklmno",
  "ghijklmnop",
  "hijklmnopq",
  "ijklmnopqr",
  "jklmnopqrs",
  "klmnopqrst",
  "lmnopqrstu",
  "mnopqrstuv",
  "nopqrstuvw",
  "opqrstuvwx",
  "pqrstuvwxy",
  "qrstuvwxyz",
  "qwertyuiop",
  "poiuytrewq",
  "asdfghjkl",
  "lkjhgfdsa",
  "zxcvbnm",
  "mnbvcxz",
];

const commonPasswordWithSuffix =
  /^(?:password|passw0rd|qwerty|letmein|welcome|admin|iloveyou|changeme)[!@#$%^&*._-]*\d*$/i;

export function isCommonOrEasilyGuessedPassword(password: string): boolean {
  const normalized = password.toLowerCase();
  if (
    commonPasswords.has(normalized) ||
    commonPasswordWithSuffix.test(password)
  ) {
    return true;
  }

  const characters = Array.from(normalized);
  if (
    characters.length >= 12 &&
    characters.every((character) => character === characters[0])
  ) {
    return true;
  }

  return obviousSequences.some((sequence) => normalized.includes(sequence));
}
