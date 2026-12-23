import "server-only";

import { GoogleGenAI, ThinkingLevel, type ThinkingConfig } from "@google/genai";
import { z, type ZodType } from "zod";

import { claudeAvailable, claudeText } from "@/lib/ai/claude";
import { DEMO } from "@/lib/demo/flag";
import { optionalEnv, requireEnv } from "@/lib/env";

/**
 * The single door to Gemini. Everything the AI produces comes back through
 * here, shaped by a Zod schema, and nothing it says reaches the database
 * without passing a review UI and a server action first.
 */

/** Overridden by GEMINI_MODEL. */
const DEFAULT_MODEL = "gemini-3.6-flash";
const TEMPERATURE = 0.2;

export class AiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiError";
  }
}

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!client) client = new GoogleGenAI({ apiKey: requireEnv("GEMINI_API_KEY") });
  return client;
}

export function geminiModel(): string {
  return process.env.GEMINI_MODEL || DEFAULT_MODEL;
}

/** Models sometimes fence JSON even when asked for `application/json`. */
function stripFence(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/.exec(trimmed);
  return (fenced ? fenced[1] : trimmed).trim();
}

/** A picture sent along with the prompt, base64 without the `data:` prefix. */
export interface ImagePart {
  mimeType: string;
  data: string;
}

/**
 * Models to try, in order: the configured one, then the newest general flash
 * and flash-lite aliases. When Google is overloaded the lighter model usually
 * still answers.
 */
export function geminiModels(): string[] {
  const list = [
    geminiModel(),
    process.env.GEMINI_FALLBACK_MODEL || "gemini-flash-latest",
    "gemini-flash-lite-latest",
  ];
  return [...new Set(list.filter(Boolean))];
}

/** What an AI feature says when there is no model to ask. */
export const NO_KEY = DEMO
  ? "This needs an AI key, and the demo uses none: it never calls an outside service. The README says how to run 1826 with your own."
  : "This needs an AI key. Set GEMINI_API_KEY or ANTHROPIC_API_KEY in .env.local and start the app again.";

/** Busy, rate-limited or briefly broken: worth another try. */
export function isRetryable(cause: unknown): boolean {
  const text = cause instanceof Error ? `${cause.name} ${cause.message}` : String(cause);
  return /\b(?:429|500|502|503|504)\b|overload|unavailable|resource[_ ]?exhausted|high demand|try again|deadline|timed? ?out|fetch failed|ECONNRESET/i.test(
    text,
  );
}

/** A model name Google does not serve (retired, or never existed). */
function isMissingModel(cause: unknown): boolean {
  const text = cause instanceof Error ? cause.message : String(cause);
  return /\b404\b|not found|is not supported|no longer available/i.test(text);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One Gemini call, at most: inside a 60-second function with room for a fallback. */
const CALL_TIMEOUT_MS = 35_000;

/** Pauses between tries of one model: a short one, then a longer one. */
const BACKOFF_MS = [1_200, 3_000];

/** How much the model thinks first: less is faster, for long plain outputs. */
export type Thinking = "minimal" | "low";

function thinkingConfig(model: string, thinking: Thinking | undefined): ThinkingConfig | undefined {
  if (!thinking) return undefined;
  if (/gemini-3/i.test(model)) return { thinkingLevel: thinking === "minimal" ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW };
  // Gemini 2.5 Flash takes a budget; an alias may be any generation, so it is left alone.
  if (/gemini-2\.5-flash/i.test(model)) return { thinkingBudget: thinking === "minimal" ? 0 : 512 };
  return undefined;
}

async function generateWith(model: string, system: string, user: string, images: ImagePart[], thinking?: Thinking): Promise<string> {
  const response = await getClient().models.generateContent({
    model,
    contents:
      images.length === 0
        ? user
        : [
            {
              role: "user",
              parts: [{ text: user }, ...images.map((image) => ({ inlineData: { mimeType: image.mimeType, data: image.data } }))],
            },
          ],
    config: {
      systemInstruction: system,
      responseMimeType: "application/json",
      temperature: TEMPERATURE,
      ...(thinkingConfig(model, thinking) ? { thinkingConfig: thinkingConfig(model, thinking) } : {}),
      // A swamped model can hang rather than answer 503: give up and let the next one try.
      httpOptions: { timeout: CALL_TIMEOUT_MS },
    },
  });

  const text = response.text;
  if (!text || text.trim().length === 0) throw new AiError("Gemini returned an empty response.");
  return text;
}

/**
 * One answer, however busy Gemini is: each model gets up to three tries a
 * little apart, then the next model; if every Gemini model is busy and a
 * Claude key is set, Claude answers instead.
 */
async function generate(system: string, user: string, images: ImagePart[] = [], thinking?: Thinking): Promise<string> {
  if (!optionalEnv("GEMINI_API_KEY") && !claudeAvailable()) throw new AiError(NO_KEY);
  let lastError: unknown = null;

  for (const model of optionalEnv("GEMINI_API_KEY") ? geminiModels() : []) {
    for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt++) {
      try {
        return await generateWith(model, system, user, images, thinking);
      } catch (cause) {
        lastError = cause;
        if (isMissingModel(cause) || !isRetryable(cause) || attempt === BACKOFF_MS.length) break;
        await sleep(BACKOFF_MS[attempt]);
      }
    }
    // Something other than busy (a bad key, a refused prompt) will fail on every model alike.
    if (lastError && !isMissingModel(lastError) && !isRetryable(lastError)) break;
  }

  if (claudeAvailable() && (lastError === null || isRetryable(lastError) || isMissingModel(lastError))) {
    try {
      const { text } = await claudeText({
        system: `${system}\n\nReply with JSON only: no prose, no code fences.`,
        user,
        images,
        maxTokens: 4_000,
      });
      if (text) return text;
    } catch (cause) {
      lastError = cause;
    }
  }

  throw new AiError(
    isRetryable(lastError)
      ? "Gemini is overloaded right now and every fallback was busy too. Your note is kept; try again in a minute."
      : `Gemini request failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
  );
}

type Checked<T> = { ok: true; value: T } | { ok: false; problem: string };

function check<T>(schema: ZodType<T>, raw: string): Checked<T> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripFence(raw));
  } catch (cause) {
    return {
      ok: false,
      problem: `the reply was not valid JSON (${cause instanceof Error ? cause.message : String(cause)})`,
    };
  }

  const result = schema.safeParse(parsed);
  if (result.success) return { ok: true, value: result.data };

  return { ok: false, problem: z.prettifyError(result.error) };
}

/**
 * Asks Gemini for JSON and returns it validated against `schema`.
 *
 * On invalid JSON or a schema mismatch it retries exactly once, appending the
 * validation error so the model can see what it got wrong. A second failure
 * throws; callers surface that to the owner rather than guessing.
 */
export async function callJson<T>(
  schema: ZodType<T>,
  system: string,
  user: string,
  options: { images?: ImagePart[]; thinking?: Thinking } = {},
): Promise<T> {
  const images = options.images ?? [];
  const first = check(schema, await generate(system, user, images, options.thinking));
  if (first.ok) return first.value;

  const retryPrompt = [
    user,
    "",
    "Your previous reply was rejected because " + first.problem,
    "Return only JSON matching the required shape. No prose, no code fences.",
  ].join("\n");

  const second = check(schema, await generate(system, retryPrompt, images, options.thinking));
  if (second.ok) return second.value;

  throw new AiError(`Gemini returned unusable JSON twice. Last problem: ${second.problem}`);
}
