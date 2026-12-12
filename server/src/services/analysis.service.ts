import { env } from "../config/env.js";
import { createValidatedGeminiAnalysisSchema } from "../schemas/extraction.schema.js";
import type {
  RequirementExtraction,
  RequirementCandidate,
} from "../types/extraction.types.js";
import { ApiError } from "../utils/api-error.js";
import { isDevelopmentMode } from "../utils/runtime-mode.js";
import { checkSourceReference } from "../utils/source-reference-check.js";
import {
  createGeminiTextGenerator,
  type GeminiTextGenerator,
} from "./gemini-requirement-extraction.service.js";

const maxModelResponseCharacters = 100_000;
const maxDiagnosticMessageCharacters = 1_000;
const totalRequestTimeoutMs = 90_000;
const maxProviderAttempts = 3;
const baseRetryDelayMs = 500;
const maxRetryDelayMs = 4_000;
const retryableProviderStatuses = new Set([408, 429, 500, 502, 503, 504]);
const safeProviderCodes = new Set([
  "ABORTED",
  "ALREADY_EXISTS",
  "CANCELLED",
  "DATA_LOSS",
  "DEADLINE_EXCEEDED",
  "FAILED_PRECONDITION",
  "INTERNAL",
  "INVALID_ARGUMENT",
  "NOT_FOUND",
  "OUT_OF_RANGE",
  "PERMISSION_DENIED",
  "RESOURCE_EXHAUSTED",
  "UNAUTHENTICATED",
  "UNAVAILABLE",
  "UNIMPLEMENTED",
  "UNKNOWN",
]);

type Wait = (milliseconds: number) => Promise<void>;

export interface AnalysisServiceOptions {
  apiKey?: string;
  model: string;
  generateText?: GeminiTextGenerator;
  wait?: Wait;
  random?: () => number;
}

export type AnalysisService = (
  originalInputText: string,
) => Promise<RequirementExtraction>;

function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    [
      "APIConnectionTimeoutError",
      "ContinuationTimeoutError",
      "RequestTimeoutError",
      "TimeoutError",
      "AbortError",
    ].includes(error.name)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getProviderStatus(error: unknown): number | null {
  if (!isRecord(error)) {
    return null;
  }

  if (typeof error.status === "number") {
    return error.status;
  }

  return typeof error.statusCode === "number" ? error.statusCode : null;
}

function getProviderPayload(error: unknown): Record<string, unknown> | null {
  if (isRecord(error) && isRecord(error.error)) {
    return error.error;
  }

  if (!(error instanceof Error)) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(error.message);
    if (isRecord(parsed)) {
      return isRecord(parsed.error) ? parsed.error : parsed;
    }
  } catch {
    return null;
  }

  return null;
}

function getSafeProviderCode(
  error: unknown,
  status: number | null,
): string {
  const payload = getProviderPayload(error);
  const providerCode = payload?.status;
  if (
    typeof providerCode === "string" &&
    safeProviderCodes.has(providerCode)
  ) {
    return providerCode;
  }

  switch (status) {
    case 400:
      return "INVALID_ARGUMENT";
    case 401:
      return "UNAUTHENTICATED";
    case 403:
      return "PERMISSION_DENIED";
    case 404:
      return "NOT_FOUND";
    case 408:
    case 504:
      return "DEADLINE_EXCEEDED";
    case 429:
      return "RESOURCE_EXHAUSTED";
    case 500:
      return "INTERNAL";
    case 502:
      return "BAD_GATEWAY";
    case 503:
      return "UNAVAILABLE";
    default:
      return "PROVIDER_ERROR";
  }
}

function getProviderRetryAfterHeader(error: unknown): string | null {
  if (!isRecord(error) || !isRecord(error.headers)) {
    return null;
  }

  const headers = error.headers;
  if (headers instanceof Headers) {
    return headers.get("retry-after");
  }

  const header = Object.entries(headers).find(
    ([name]) => name.toLowerCase() === "retry-after",
  );
  return typeof header?.[1] === "string" ? header[1] : null;
}

function getRetryAfterMs(error: unknown): number | null {
  const value = getProviderRetryAfterHeader(error);

  if (value === null || value.trim() === "") {
    return null;
  }

  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1_000;
  }

  const retryAt = Date.parse(value);
  return Number.isNaN(retryAt) ? null : Math.max(0, retryAt - Date.now());
}

function getRetryAfterSeconds(error: unknown): number | undefined {
  const value = getProviderRetryAfterHeader(error)?.trim();
  if (!value) {
    return undefined;
  }

  if (/^\d+$/.test(value)) {
    const retryAfterSeconds = Number(value);
    return Number.isSafeInteger(retryAfterSeconds)
      ? retryAfterSeconds
      : undefined;
  }

  if (
    !/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(
      value,
    )
  ) {
    return undefined;
  }

  const retryAt = Date.parse(value);
  if (
    Number.isNaN(retryAt) ||
    new Date(retryAt).toUTCString() !== value
  ) {
    return undefined;
  }

  const retryAfterSeconds = Math.ceil(
    Math.max(0, retryAt - Date.now()) / 1_000,
  );
  return Number.isSafeInteger(retryAfterSeconds)
    ? retryAfterSeconds
    : undefined;
}

function isRetryableProviderError(error: unknown): boolean {
  const status = getProviderStatus(error);
  return status !== null && retryableProviderStatuses.has(status);
}

function getRetryDelayMs(
  error: unknown,
  retryNumber: number,
  random: () => number,
): number {
  const backoffCap = Math.min(
    baseRetryDelayMs * 2 ** (retryNumber - 1),
    maxRetryDelayMs,
  );
  const retryAfterMs = getRetryAfterMs(error);
  const jitterCap =
    retryAfterMs === null ? backoffCap : Math.min(backoffCap, 1_000);
  const jitter = Math.floor(random() * jitterCap);

  return retryAfterMs === null ? jitter : retryAfterMs + jitter;
}

function createRequestTimeoutError(): Error {
  const error = new Error("Gemini request exceeded the analysis time limit.");
  error.name = "RequestTimeoutError";
  return error;
}

async function generateWithProviderRetries(
  generateText: GeminiTextGenerator,
  request: Omit<Parameters<GeminiTextGenerator>[0], "timeoutMs">,
  deadline: number,
  wait: Wait,
  random: () => number,
): Promise<string | null> {
  for (
    let providerAttempt = 1;
    providerAttempt <= maxProviderAttempts;
    providerAttempt += 1
  ) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw createRequestTimeoutError();
    }

    try {
      return await generateText({
        ...request,
        timeoutMs: remainingMs,
      });
    } catch (error) {
      if (
        !isRetryableProviderError(error) ||
        providerAttempt === maxProviderAttempts
      ) {
        throw error;
      }

      const delayMs = getRetryDelayMs(error, providerAttempt, random);
      if (delayMs >= deadline - Date.now()) {
        throw error;
      }

      await wait(delayMs);
    }
  }

  throw new Error("Gemini provider retry loop ended unexpectedly.");
}

function getProviderMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return "Unknown provider error.";
  }

  try {
    const parsed: unknown = JSON.parse(error.message);
    if (isRecord(parsed)) {
      const details = isRecord(parsed.error) ? parsed.error : parsed;
      return typeof details.message === "string"
        ? details.message
        : "Gemini returned a structured error response.";
    }
  } catch {
    return error.message;
  }

  return error.message;
}

function sanitizeProviderMessage(
  message: string,
  originalInputText: string,
): string {
  const messageWithoutRequestText = originalInputText
    ? message.split(originalInputText).join("[request text redacted]")
    : message;

  return messageWithoutRequestText
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED]")
    .replace(/\b(Bearer\s+)[^\s,;]+/gi, "$1[REDACTED]")
    .replace(
      /((?:x-goog-api-key|authorization|api[\s_-]?key|access[\s_-]?token|token|password|secret|key)\s*[:=]\s*)["']?[^\s"',;]+["']?/gi,
      "$1[REDACTED]",
    )
    .slice(0, maxDiagnosticMessageCharacters);
}

function logProviderFailure(error: unknown, originalInputText: string): void {
  if (!isDevelopmentMode()) {
    return;
  }

  console.error("[Gemini] Provider request failed", {
    status: getProviderStatus(error),
    message: sanitizeProviderMessage(
      getProviderMessage(error),
      originalInputText,
    ),
  });
}

function parseModelJson(responseText: string): unknown | null {
  try {
    return JSON.parse(responseText) as unknown;
  } catch {
    return null;
  }
}

function deriveQuotedSourcePositions(
  originalInputText: string,
  modelData: unknown,
): unknown {
  if (!isRecord(modelData) || !Array.isArray(modelData.candidates)) {
    return modelData;
  }

  const derivedData: Record<string, unknown> = {
    ...modelData,
    candidates: modelData.candidates.map((candidate) => {
      if (!isRecord(candidate) || typeof candidate.sourceQuotation !== "string") {
        return candidate;
      }

      const positions = getSourcePositions(
        originalInputText,
        candidate.sourceQuotation,
        candidate.startPosition,
        candidate.endPosition,
      );
      if (!positions) {
        return candidate;
      }

      return {
        ...candidate,
        ...positions,
      };
    }),
  };

  if (modelData.analysisOutput !== undefined) {
    derivedData.analysisOutput = deriveAnalysisOutputSourcePositions(
      originalInputText,
      modelData.analysisOutput,
    );
  }

  if (modelData.qualityReview !== undefined) {
    derivedData.qualityReview = deriveAnalysisOutputSourcePositions(
      originalInputText,
      modelData.qualityReview,
    );
  }

  return derivedData;
}

function getSourcePositions(
  originalInputText: string,
  quotation: string,
  proposedStartPosition: unknown,
  proposedEndPosition: unknown,
): { startPosition: number; endPosition: number } | null {
  if (
    typeof proposedStartPosition === "number" &&
    typeof proposedEndPosition === "number" &&
    Number.isInteger(proposedStartPosition) &&
    Number.isInteger(proposedEndPosition) &&
    proposedEndPosition > proposedStartPosition &&
    originalInputText.slice(proposedStartPosition, proposedEndPosition) ===
      quotation
  ) {
    return {
      startPosition: proposedStartPosition,
      endPosition: proposedEndPosition,
    };
  }

  if (quotation.length === 0) {
    return null;
  }

  const firstPosition = originalInputText.indexOf(quotation);
  if (firstPosition === -1) {
    return null;
  }

  const nextPosition = originalInputText.indexOf(
    quotation,
    firstPosition + 1,
  );
  if (nextPosition !== -1) {
    return null;
  }

  return {
    startPosition: firstPosition,
    endPosition: firstPosition + quotation.length,
  };
}

function deriveAnalysisOutputSourcePositions(
  originalInputText: string,
  value: unknown,
): unknown {
  if (Array.isArray(value)) {
    return value.map((item) =>
      deriveAnalysisOutputSourcePositions(originalInputText, item),
    );
  }

  if (!isRecord(value)) {
    return value;
  }

  if (typeof value.quotation === "string") {
    const positions = getSourcePositions(
      originalInputText,
      value.quotation,
      value.startPosition,
      value.endPosition,
    );
    if (positions) {
      return {
        ...value,
        ...positions,
      };
    }

    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, nestedValue]) => [
      key,
      deriveAnalysisOutputSourcePositions(originalInputText, nestedValue),
    ]),
  );
}

function withSourceChecks(
  originalInputText: string,
  extraction: {
    candidates: RequirementCandidate[];
    analysisOutput?: RequirementExtraction["analysisOutput"];
    qualityReview?: RequirementExtraction["qualityReview"];
  },
): RequirementExtraction {
  return {
    ...extraction,
    candidates: extraction.candidates.map((candidate) => ({
      ...candidate,
      sourceReferenceCheck: checkSourceReference(originalInputText, candidate),
    })),
  };
}

export function createAnalysisService(
  options: AnalysisServiceOptions,
): AnalysisService {
  let generateText = options.generateText;
  const wait =
    options.wait ??
    ((milliseconds) =>
      new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));
  const random = options.random ?? Math.random;

  return async (originalInputText) => {
    if (!options.apiKey) {
      throw new ApiError(
        503,
        "GEMINI_NOT_CONFIGURED",
        "The analysis service is not configured with a Gemini API key.",
      );
    }

    const validatedSchema =
      createValidatedGeminiAnalysisSchema(originalInputText);
    const requestDeadline = Date.now() + totalRequestTimeoutMs;

    for (const attempt of [1, 2] as const) {
      let responseText: string | null;

      try {
        generateText ??= createGeminiTextGenerator(options.apiKey);
        responseText = await generateWithProviderRetries(
          generateText,
          {
            model: options.model,
            originalInputText,
            attempt,
          },
          requestDeadline,
          wait,
          random,
        );
      } catch (error) {
        logProviderFailure(error, originalInputText);

        if (isTimeoutError(error)) {
          throw new ApiError(
            504,
            "GEMINI_TIMEOUT",
            "Gemini did not respond before the request timed out.",
          );
        }

        if (getProviderStatus(error) === 429) {
          throw new ApiError(
            503,
            "AI_PROVIDER_RATE_LIMITED",
            "The analysis service is temporarily rate-limited. Please try again later.",
            undefined,
            undefined,
            getRetryAfterSeconds(error),
          );
        }

        throw new ApiError(
          502,
          "GEMINI_REQUEST_FAILED",
          "The requirement extraction service could not complete the request.",
          undefined,
          {
            providerCode: getSafeProviderCode(
              error,
              getProviderStatus(error),
            ),
            providerStatus: getProviderStatus(error),
          },
        );
      }

      if (
        responseText === null ||
        responseText.length > maxModelResponseCharacters
      ) {
        continue;
      }

      const modelData = parseModelJson(responseText);
      if (modelData === null) {
        continue;
      }

      const parsedResponse = validatedSchema.safeParse(
        deriveQuotedSourcePositions(originalInputText, modelData),
      );
      if (parsedResponse.success) {
        return withSourceChecks(originalInputText, parsedResponse.data);
      }
    }

    throw new ApiError(
      502,
      "INVALID_GEMINI_RESPONSE",
      "Gemini returned a response that did not match the required extraction format.",
    );
  };
}

export const analyzeRequest = createAnalysisService({
  apiKey: env.GEMINI_API_KEY,
  model: env.GEMINI_MODEL,
});
