import "server-only";

import Anthropic from "@anthropic-ai/sdk";

import type { createAdminClient } from "@/lib/db/admin";
import { CURRENCY } from "@/config/owner";
import { now as clockNow } from "@/lib/clock";
import { localMonthStart } from "@/lib/engine/dates";
import { optionalEnv } from "@/lib/env";

/**
 * Claude, through the API. Butler talks with the "talk" tier and writes short
 * unprompted lines with the "fast" tier. Model ids come from the environment,
 * with the newest known names as defaults and older ones to fall back to if
 * Anthropic answers that a name does not exist.
 */

export type ClaudeTier = "talk" | "fast";

const CANDIDATES: Record<ClaudeTier, string[]> = {
  talk: ["claude-sonnet-5-5", "claude-sonnet-5"],
  fast: ["claude-haiku-5-5", "claude-haiku-4-5"],
};

/** USD per million tokens: input, output, cache read, cache write (5 minutes). */
const PRICING: Array<{ prefix: string; price: [number, number, number, number] }> = [
  { prefix: "claude-opus", price: [5, 25, 0.5, 6.25] },
  { prefix: "claude-sonnet", price: [2, 10, 0.2, 2.5] },
  { prefix: "claude-haiku", price: [1, 5, 0.1, 1.25] },
];

/** The cap's currency per dollar. */
export const PER_USD = CURRENCY.perUsd;

export function claudeAvailable(): boolean {
  return Boolean(optionalEnv("ANTHROPIC_API_KEY"));
}

let client: Anthropic | null = null;

export function claudeClient(): Anthropic {
  if (!client) client = new Anthropic({ apiKey: optionalEnv("ANTHROPIC_API_KEY"), maxRetries: 2 });
  return client;
}

/** The model that last worked for a tier, so a missing name is tried only once per instance. */
const working: Partial<Record<ClaudeTier, string>> = {};

export function modelsFor(tier: ClaudeTier): string[] {
  const configured = optionalEnv(tier === "talk" ? "BUTLER_MODEL" : "BUTLER_FAST_MODEL");
  const list = [working[tier], configured, ...CANDIDATES[tier]].filter((m): m is string => Boolean(m));
  return [...new Set(list)];
}

export function rememberWorking(tier: ClaudeTier, model: string) {
  working[tier] = model;
}

export function isModelMissing(cause: unknown): boolean {
  return cause instanceof Anthropic.NotFoundError ||
    (cause instanceof Anthropic.BadRequestError && /model/i.test(cause.message));
}

export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

export function costUsd(model: string, usage: TokenUsage): number {
  const price = PRICING.find((p) => model.startsWith(p.prefix))?.price ?? PRICING[1].price;
  const [input, output, cacheRead, cacheWrite] = price;
  return (
    (usage.input_tokens * input +
      usage.output_tokens * output +
      (usage.cache_read_input_tokens ?? 0) * cacheRead +
      (usage.cache_creation_input_tokens ?? 0) * cacheWrite) /
    1_000_000
  );
}

type Admin = ReturnType<typeof createAdminClient>;

/** One row per call, so the monthly cap and the Butler page can count it. */
export async function logUsage(
  admin: Admin,
  userId: string,
  row: { provider: string; model: string; job: string; usage?: TokenUsage; characters?: number; costUsd: number },
): Promise<void> {
  await admin.from("butler_usage").insert({
    user_id: userId,
    provider: row.provider,
    model: row.model,
    job: row.job,
    input_tokens: row.usage?.input_tokens ?? 0,
    output_tokens: row.usage?.output_tokens ?? 0,
    cache_read_tokens: row.usage?.cache_read_input_tokens ?? 0,
    cache_write_tokens: row.usage?.cache_creation_input_tokens ?? 0,
    characters: row.characters ?? 0,
    cost_usd: Math.round(row.costUsd * 1_000_000) / 1_000_000,
  });
}

/** What Butler has cost since the first of this month, in dollars. */
export async function spentThisMonthUsd(admin: Admin, userId: string, now = clockNow()): Promise<number> {
  const { data } = await admin
    .from("butler_usage")
    .select("cost_usd")
    .eq("user_id", userId)
    .gte("at", localMonthStart(now).toISOString());
  return (data ?? []).reduce((sum, row) => sum + Number(row.cost_usd ?? 0), 0);
}

/**
 * A single reply as plain text from the cheapest tier that answers. Used for
 * short lines and as the last resort when Gemini is down.
 */
export async function claudeText(options: {
  system: string;
  user: string;
  tier?: ClaudeTier;
  maxTokens?: number;
  images?: Array<{ mimeType: string; data: string }>;
}): Promise<{ text: string; model: string; usage: TokenUsage }> {
  const tier = options.tier ?? "fast";
  let lastError: unknown = null;

  for (const model of modelsFor(tier)) {
    try {
      const response = await claudeClient().messages.create({
        model,
        max_tokens: options.maxTokens ?? 600,
        system: options.system,
        messages: [
          {
            role: "user",
            content: [
              ...(options.images ?? []).map((image) => ({
                type: "image" as const,
                source: {
                  type: "base64" as const,
                  media_type: image.mimeType as "image/jpeg" | "image/png" | "image/webp" | "image/gif",
                  data: image.data,
                },
              })),
              { type: "text" as const, text: options.user },
            ],
          },
        ],
      });
      rememberWorking(tier, model);
      const text = response.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("")
        .trim();
      return { text, model, usage: response.usage };
    } catch (cause) {
      lastError = cause;
      if (isModelMissing(cause)) continue;
      throw cause;
    }
  }

  throw lastError ?? new Error("No Claude model answered.");
}
