import { createHash } from "node:crypto";

const rangeApiUrl = "https://api.pwnedpasswords.com/range/";
const requestTimeoutMs = 5_000;
const maximumResponseLength = 1_000_000;

export interface CompromisedPasswordChecker {
  isCompromised(password: string): Promise<boolean>;
}

export class PasswordCheckUnavailableError extends Error {
  constructor() {
    super("The compromised-password check is unavailable.");
    this.name = "PasswordCheckUnavailableError";
  }
}

export function createCompromisedPasswordChecker(
  fetchImpl: typeof fetch = globalThis.fetch,
): CompromisedPasswordChecker {
  return {
    async isCompromised(password) {
      const digest = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
      const prefix = digest.slice(0, 5);
      const expectedSuffix = digest.slice(5);

      try {
        const response = await fetchImpl(`${rangeApiUrl}${prefix}`, {
          method: "GET",
          headers: {
            "Add-Padding": "true",
            "User-Agent": "BriefReady",
          },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(requestTimeoutMs),
        });
        if (!response.ok) {
          throw new Error("The compromised-password service returned an error.");
        }

        const body = await response.text();
        if (body.length > maximumResponseLength) {
          throw new Error("The compromised-password response was too large.");
        }

        const lines = body.split(/\r?\n/).filter(Boolean);
        if (lines.length === 0) {
          throw new Error("The compromised-password response was empty.");
        }

        let compromised = false;
        for (const line of lines) {
          const match = /^([A-F0-9]{35}):(\d+)$/i.exec(line);
          if (!match) {
            throw new Error("The compromised-password response was invalid.");
          }
          const count = Number(match[2]);
          if (!Number.isSafeInteger(count)) {
            throw new Error("The compromised-password response was invalid.");
          }
          if (match[1].toUpperCase() === expectedSuffix && count > 0) {
            compromised = true;
          }
        }
        return compromised;
      } catch {
        throw new PasswordCheckUnavailableError();
      }
    },
  };
}
