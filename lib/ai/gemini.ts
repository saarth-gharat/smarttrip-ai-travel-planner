import "server-only";

import { GoogleGenAI } from "@google/genai";

export type AIErrorCode =
  | "AI_UNAVAILABLE"
  | "GEMINI_QUOTA_EXCEEDED"
  | "GEMINI_RATE_LIMITED"
  | "AI_TIMEOUT";

export class AIServiceError extends Error {
  constructor(
    public readonly code: AIErrorCode,
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

const aiResultCache = new Map<string, { expiresAt: number; value: unknown }>();
const inFlightRequests = new Map<string, Promise<unknown>>();
const CACHE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 25_000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function providerMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function isQuotaError(message: string) {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("429") ||
    normalized.includes("resource_exhausted") ||
    normalized.includes("quota exceeded") ||
    normalized.includes("generaterequestsperday")
  );
}

function isTemporaryError(message: string) {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("503") ||
    normalized.includes("unavailable") ||
    normalized.includes("temporarily") ||
    normalized.includes("high demand")
  );
}

function timeout<T>(promise: Promise<T>) {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(
        () => reject(new AIServiceError("AI_TIMEOUT", "", 504)),
        REQUEST_TIMEOUT_MS
      );
    }),
  ]);
}

export async function getCachedAIResult<T>(
  cacheKey: string,
  create: () => Promise<T>
): Promise<T> {
  const cached = aiResultCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value as T;
  }

  const pending = inFlightRequests.get(cacheKey);
  if (pending) {
    return pending as Promise<T>;
  }

  const request = create()
    .then((value) => {
      aiResultCache.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        value,
      });
      return value;
    })
    .finally(() => {
      inFlightRequests.delete(cacheKey);
    });

  inFlightRequests.set(cacheKey, request);
  return request;
}

export async function generateGeminiJson<T>(
  prompt: string,
  temperature: number
): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new AIServiceError(
      "AI_UNAVAILABLE",
      "AI planning is not configured right now. Please try again later.",
      503
    );
  }

  const ai = new GoogleGenAI({ apiKey });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await timeout(
        ai.models.generateContent({
          model: "gemini-3.6-flash",
          contents: prompt,
          config: { responseMimeType: "application/json", temperature },
        })
      );

      if (!response.text) {
        throw new AIServiceError(
          "AI_UNAVAILABLE",
          "AI planning returned an empty result. Please try again later.",
          503
        );
      }

      try {
        return JSON.parse(response.text) as T;
      } catch {
        throw new AIServiceError(
          "AI_UNAVAILABLE",
          "AI planning returned an unexpected result. Please try again later.",
          502
        );
      }
    } catch (error) {
      if (error instanceof AIServiceError) {
        throw error;
      }

      const message = providerMessage(error);
      if (isQuotaError(message)) {
        console.error("Gemini quota or rate limit reached.");
        throw new AIServiceError(
          "GEMINI_QUOTA_EXCEEDED",
          "AI planning is temporarily unavailable because the current AI usage limit has been reached.",
          429
        );
      }

      if (isTemporaryError(message) && attempt === 0) {
        console.warn("Gemini temporarily unavailable; retrying once.");
        await sleep(750);
        continue;
      }

      console.error("Gemini request failed.", error);
      throw new AIServiceError(
        "AI_UNAVAILABLE",
        "AI planning is temporarily unavailable. Please try again later.",
        503
      );
    }
  }

  throw new AIServiceError(
    "AI_UNAVAILABLE",
    "AI planning is temporarily unavailable. Please try again later.",
    503
  );
}

export function stableRequestKey(prefix: string, value: unknown) {
  return `${prefix}:${JSON.stringify(value)}`;
}
