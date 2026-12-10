import logger from "@calcom/lib/logger";

import getAppKeysFromSlug from "../../_utils/getAppKeysFromSlug";
import { appKeysSchema } from "../zod";

const log = logger.getSubLogger({ prefix: ["stripe-app-keys"] });

/** Each key, the environment variable that overrides it, and the prefix Stripe gives that kind of key. */
const ENV_KEYS = [
  { key: "client_id", env: "STRIPE_CLIENT_ID", prefix: "ca_" },
  { key: "client_secret", env: "STRIPE_PRIVATE_KEY", prefix: "sk_" },
  { key: "public_key", env: "NEXT_PUBLIC_STRIPE_PUBLIC_KEY", prefix: "pk_" },
  { key: "webhook_secret", env: "STRIPE_WEBHOOK_SECRET", prefix: "whsec_" },
] as const;

/** Strips whitespace and one pair of surrounding quotes, which pasted dashboard values often carry. */
const clean = (value: string) => value.trim().replace(/^(["'])(.*)\1$/, "$2").trim();

/**
 * The deployment's environment variables win over the keys stored in the App row, so a rotated key only has to
 * be changed in the environment. A variable that is set but malformed is skipped (the stored key is used) and
 * named in the log, never with its value.
 */
const envOverrides = () => {
  const overrides: Record<string, string> = {};
  for (const { key, env, prefix } of ENV_KEYS) {
    const raw = process.env[env];
    if (!raw) continue;
    const value = clean(raw);
    if (value.startsWith(prefix)) overrides[key] = value;
    else log.warn(`${env} is set but does not start with "${prefix}"; using the stored ${key} instead`);
  }
  return overrides;
};

export const getStripeAppKeys = async () => {
  const stored = await getAppKeysFromSlug("stripe");
  return appKeysSchema.parse({ ...stored, ...envOverrides() });
};
