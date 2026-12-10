import getAppKeysFromSlug from "../../_utils/getAppKeysFromSlug";
import { appKeysSchema } from "../zod";

/**
 * The deployment's environment variables win over the keys stored in the App row.
 * Payments already use STRIPE_PRIVATE_KEY directly, so a rotated key only has to be
 * changed in the environment; a stale copy in the database no longer blocks the app.
 */
const envOverrides = () => {
  const fromEnv = {
    client_id: process.env.STRIPE_CLIENT_ID,
    client_secret: process.env.STRIPE_PRIVATE_KEY,
    public_key: process.env.NEXT_PUBLIC_STRIPE_PUBLIC_KEY,
    webhook_secret: process.env.STRIPE_WEBHOOK_SECRET,
  };
  return Object.fromEntries(Object.entries(fromEnv).filter(([, value]) => !!value));
};

export const getStripeAppKeys = async () => {
  const stored = await getAppKeysFromSlug("stripe");
  return appKeysSchema.parse({ ...stored, ...envOverrides() });
};
