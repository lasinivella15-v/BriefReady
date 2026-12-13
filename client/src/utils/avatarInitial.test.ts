import { describe, expect, it } from "vitest";
import { getAvatarInitial } from "./avatarInitial";

describe("getAvatarInitial", () => {
  it("uses the first letter in a name and falls back to email when the name is blank", () => {
    expect(getAvatarInitial("  maya Chen ", "person@example.com")).toBe("M");
    expect(getAvatarInitial("   ", " person@example.com ")).toBe("P");
  });

  it("finds a letter in unusual email formats instead of showing punctuation or digits", () => {
    expect(getAvatarInitial(null, "123@例え.テスト")).toBe("例");
    expect(getAvatarInitial(undefined, '"quoted.local"@example.com')).toBe("Q");
  });

  it("avoids uppercase mappings that expand to multiple letters", () => {
    expect(getAvatarInitial("ß", "person@example.com")).toBe("P");
  });

  it("uses one reliable fallback letter when no usable input is available", () => {
    expect(getAvatarInitial("", "   ")).toBe("B");
    expect(getAvatarInitial(null, null)).toBe("B");
  });
});
