const fallbackInitial = "B";

function firstUppercaseLetter(value: string): string | null {
  for (const character of value) {
    if (!/\p{L}/u.test(character)) {
      continue;
    }

    const uppercase = character.toUpperCase();
    if (/^\p{L}$/u.test(uppercase)) {
      return uppercase;
    }
  }

  return null;
}

export function getAvatarInitial(
  name?: string | null,
  email?: string | null,
): string {
  return (
    firstUppercaseLetter(name?.trim() ?? "") ??
    firstUppercaseLetter(email?.trim() ?? "") ??
    fallbackInitial
  );
}
