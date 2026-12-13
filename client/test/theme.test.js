import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const themeCss = readFileSync("src/index.css", "utf8");
const authPage = readFileSync("src/pages/AuthPage.tsx", "utf8");

function getLightThemeToken(token) {
  const lightTheme = themeCss.match(
    /:root\[data-theme="light"\]\s*\{([\s\S]*?)\n\}/,
  )?.[1];
  const value = lightTheme?.match(
    new RegExp(`--br-${token}:\\s*(#[0-9a-f]{6});`, "i"),
  )?.[1];
  if (!value) {
    throw new Error(`Missing light-theme color token: ${token}`);
  }
  return value;
}

function getDarkThemeToken(token) {
  const darkTheme = themeCss.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1];
  const value = darkTheme?.match(
    new RegExp(`--br-${token}:\\s*(#[0-9a-f]{6});`, "i"),
  )?.[1];
  if (!value) {
    throw new Error(`Missing dark-theme color token: ${token}`);
  }
  return value;
}

function luminance(hex) {
  const channels = hex.match(/[0-9a-f]{2}/gi).map((channel) => {
    const value = parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return (
    channels[0] * 0.2126 +
    channels[1] * 0.7152 +
    channels[2] * 0.0722
  );
}

function contrastRatio(foreground, background) {
  const foregroundLuminance = luminance(foreground);
  const backgroundLuminance = luminance(background);
  return (
    (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
    (Math.min(foregroundLuminance, backgroundLuminance) + 0.05)
  );
}

describe("Bold Sunset theme palette", () => {
  it("defines the dark palette", () => {
    expect(themeCss).toContain("--br-palette-deep-plum: #24152b;");
    expect(themeCss).toContain("--br-palette-surface: #3b2545;");
    expect(themeCss).toContain("--br-palette-coral: #f97360;");
    expect(themeCss).toContain("--br-palette-orange: #fb923c;");
    expect(themeCss).toContain("--br-palette-highlight: #fbbf24;");
    expect(themeCss).toContain("--br-palette-rose: #e879a8;");
  });

  it("defines the light palette and accessible text accent", () => {
    expect(themeCss).toContain("--br-palette-warm-cream: #fff5eb;");
    expect(themeCss).toContain("--br-palette-peach: #fed7aa;");
    expect(themeCss).toContain("--br-palette-orange: #ea580c;");
    expect(themeCss).toContain("--br-palette-rose: #d94682;");
    expect(themeCss).toContain("--br-color-cyan: #c2410c;");
  });

  it("keeps muted and subtle text at WCAG AA contrast on light surfaces", () => {
    const lightSurfaceTokens = [
      "palette-warm-cream",
      "color-surface",
      "color-surface-muted",
      "color-surface-raised",
      "color-primary-subtle",
      "color-success-subtle",
      "color-danger-subtle",
      "color-warning-subtle",
    ];
    const backgrounds = lightSurfaceTokens.map(getLightThemeToken);

    for (const token of ["color-text-muted", "color-text-subtle"]) {
      const foreground = getLightThemeToken(token);
      for (const background of backgrounds) {
        expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    }
  });

  it("keeps the authentication tagline at WCAG AA contrast in both themes", () => {
    expect(authPage).toContain("br-auth-page-tagline");
    expect(themeCss).toMatch(
      /\.br-auth-page-tagline\s*\{\s*color:\s*var\(--br-color-primary-text-strong\);\s*\}/,
    );
    expect(themeCss).toContain(
      "--br-color-primary-text-strong: var(--br-palette-highlight);",
    );

    const themeColors = [
      [
        getDarkThemeToken("palette-highlight"),
        getDarkThemeToken("color-primary-subtle"),
      ],
      [
        getLightThemeToken("color-primary-text-strong"),
        getLightThemeToken("color-primary-subtle"),
      ],
    ];

    for (const [foreground, background] of themeColors) {
      expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });
});
