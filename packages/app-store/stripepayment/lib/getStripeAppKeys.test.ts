import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import getAppKeysFromSlug from "../../_utils/getAppKeysFromSlug";
import { getStripeAppKeys } from "./getStripeAppKeys";

vi.mock("../../_utils/getAppKeysFromSlug", () => ({ default: vi.fn() }));
const { warn } = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock("@calcom/lib/logger", () => ({ default: { getSubLogger: () => ({ warn }) } }));

const stored = {
  client_id: "ca_stored",
  client_secret: "rk_live_stale_restricted_key",
  public_key: "pk_stored",
  webhook_secret: "whsec_stored",
};

const ENV_NAMES = [
  "STRIPE_CLIENT_ID",
  "STRIPE_PRIVATE_KEY",
  "NEXT_PUBLIC_STRIPE_PUBLIC_KEY",
  "STRIPE_WEBHOOK_SECRET",
] as const;
const saved: Record<string, string | undefined> = {};

describe("getStripeAppKeys", () => {
  beforeEach(() => {
    for (const name of ENV_NAMES) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
    vi.mocked(getAppKeysFromSlug).mockResolvedValue({ ...stored });
  });

  afterEach(() => {
    for (const name of ENV_NAMES) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });

  it("uses STRIPE_PRIVATE_KEY over a stale stored secret", async () => {
    process.env.STRIPE_PRIVATE_KEY = "sk_live_new";
    const keys = await getStripeAppKeys();
    expect(keys.client_secret).toBe("sk_live_new");
    expect(keys.client_id).toBe("ca_stored");
  });

  it("lets every environment variable win over the stored value", async () => {
    process.env.STRIPE_CLIENT_ID = "ca_env";
    process.env.STRIPE_PRIVATE_KEY = "sk_env";
    process.env.NEXT_PUBLIC_STRIPE_PUBLIC_KEY = "pk_env";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_env";
    expect(await getStripeAppKeys()).toEqual({
      client_id: "ca_env",
      client_secret: "sk_env",
      public_key: "pk_env",
      webhook_secret: "whsec_env",
    });
  });

  it("still rejects a non-sk_ secret when nothing overrides it", async () => {
    await expect(getStripeAppKeys()).rejects.toThrow();
  });

  it("strips quotes and spaces pasted around a value", async () => {
    process.env.NEXT_PUBLIC_STRIPE_PUBLIC_KEY = ' "pk_live_quoted" \n';
    process.env.STRIPE_PRIVATE_KEY = "'sk_live_single'";
    const keys = await getStripeAppKeys();
    expect(keys.public_key).toBe("pk_live_quoted");
    expect(keys.client_secret).toBe("sk_live_single");
  });

  it("keeps the stored key and names the variable when the env value has the wrong prefix", async () => {
    warn.mockClear();
    process.env.STRIPE_PRIVATE_KEY = "sk_live_new";
    process.env.NEXT_PUBLIC_STRIPE_PUBLIC_KEY = "sk_live_pasted_in_the_wrong_box";
    const keys = await getStripeAppKeys();
    expect(keys.public_key).toBe("pk_stored");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("NEXT_PUBLIC_STRIPE_PUBLIC_KEY");
    expect(warn.mock.calls[0][0]).not.toContain("sk_live_pasted");
  });

  it("ignores empty environment variables", async () => {
    process.env.STRIPE_PRIVATE_KEY = "";
    vi.mocked(getAppKeysFromSlug).mockResolvedValue({ ...stored, client_secret: "sk_stored" });
    expect((await getStripeAppKeys()).client_secret).toBe("sk_stored");
  });
});
