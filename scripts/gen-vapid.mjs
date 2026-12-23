#!/usr/bin/env node
/**
 * Prints a fresh VAPID keypair for Web Push.
 *
 *   npm run gen:vapid
 *
 * Paste the two values into .env.local (and into the Vercel project settings).
 */
import webpush from "web-push";

const { publicKey, privateKey } = webpush.generateVAPIDKeys();

process.stdout.write(
  [
    "",
    "VAPID keypair generated. Copy these into .env.local:",
    "",
    `NEXT_PUBLIC_VAPID_PUBLIC_KEY=${publicKey}`,
    `VAPID_PRIVATE_KEY=${privateKey}`,
    "",
    "Keep VAPID_PRIVATE_KEY secret. Never commit it.",
    "",
    "",
  ].join("\n"),
);
