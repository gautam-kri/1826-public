import "server-only";

import { logUsage } from "@/lib/ai/claude";
import type { createAdminClient } from "@/lib/db/admin";
import { CURRENCY } from "@/config/owner";
import { optionalEnv } from "@/lib/env";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * Butler's voice: ElevenLabs, a mellow British man ("George" unless
 * ELEVENLABS_VOICE_ID says otherwise). Each line is spoken once and kept in
 * the private butler-audio bucket, so two devices saying the
 * same line cost one line. With no key, or once the month's credits are
 * gone, this returns null and the device speaks with its own voice instead.
 */

const BUCKET = "butler-audio";
/** ElevenLabs' "George": warm, mature, British. */
const DEFAULT_VOICE = "JBFqnCBsd6RMkjVDRZzb";
/** Half the credits of multilingual v2 per character, and quick. */
const DEFAULT_MODEL = "eleven_flash_v2_5";
/** Starter is $5 for 30,000 credits; flash spends half a credit a character. */
const USD_PER_CHAR = 5 / 60_000;

export function voiceAvailable(): boolean {
  return Boolean(optionalEnv("ELEVENLABS_API_KEY"));
}

/** What the voice should say: money said in words, no symbols read aloud. */
export function speakable(text: string): string {
  return text
    .replace(new RegExp(`${CURRENCY.symbol}\\s?([\\d,]+(?:\\.\\d+)?)`, "g"), (_, n: string) => `${n.replace(/,/g, "")} ${CURRENCY.words}`)
    .replace(/\s*·\s*/g, ", ")
    .replace(/[*_#`]/g, "")
    .trim()
    .slice(0, 1200);
}

async function synthesise(text: string): Promise<ArrayBuffer | null> {
  const key = optionalEnv("ELEVENLABS_API_KEY");
  if (!key) return null;
  const voice = optionalEnv("ELEVENLABS_VOICE_ID") ?? DEFAULT_VOICE;
  const model = optionalEnv("ELEVENLABS_MODEL") ?? DEFAULT_MODEL;

  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({
      text,
      model_id: model,
      voice_settings: { stability: 0.55, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true, speed: 0.96 },
    }),
  });
  if (!response.ok) {
    console.error("ElevenLabs refused", response.status, (await response.text()).slice(0, 200));
    return null;
  }
  return await response.arrayBuffer();
}

/** The MP3 of one Butler message, made the first time it is asked for. */
export async function speechFor(admin: Admin, userId: string, messageId: string): Promise<ArrayBuffer | null> {
  const { data: message } = await admin
    .from("butler_messages")
    .select("id, content, audio_path, role")
    .eq("user_id", userId)
    .eq("id", messageId)
    .maybeSingle();
  if (!message || message.role !== "assistant") return null;

  if (message.audio_path) {
    const { data } = await admin.storage.from(BUCKET).download(message.audio_path);
    if (data) return await data.arrayBuffer();
  }

  const text = speakable(message.content);
  const audio = await synthesise(text);
  if (!audio) return null;

  const path = `${userId}/${message.id}.mp3`;
  const { error } = await admin.storage.from(BUCKET).upload(path, audio, { contentType: "audio/mpeg", upsert: true });
  if (!error) await admin.from("butler_messages").update({ audio_path: path }).eq("id", message.id);
  await logUsage(admin, userId, {
    provider: "elevenlabs",
    model: optionalEnv("ELEVENLABS_MODEL") ?? DEFAULT_MODEL,
    job: "speech",
    characters: text.length,
    costUsd: text.length * USD_PER_CHAR,
  });
  return audio;
}
