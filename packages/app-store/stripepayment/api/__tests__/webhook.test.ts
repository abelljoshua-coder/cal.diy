/**
 * @vitest-environment node
 */
import { Readable } from "node:stream";
import type { NextApiRequest, NextApiResponse } from "next";
import Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { HttpError } from "@calcom/lib/http-error";

const SECRET = "whsec_test_secret";
const { findFirst, handlePaymentSuccess } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  handlePaymentSuccess: vi.fn(),
}));

vi.mock("@calcom/prisma", () => ({ default: { payment: { findFirst } }, prisma: { payment: { findFirst } } }));
vi.mock("@calcom/app-store/_utils/payments/handlePaymentSuccess", () => ({ handlePaymentSuccess }));
vi.mock("@calcom/lib/tracing/factory", () => ({ distributedTracing: { createTrace: () => ({}) } }));
vi.mock("@calcom/lib/logger", () => ({
  default: { getSubLogger: () => ({ error: vi.fn(), warn: vi.fn(), debug: vi.fn() }) },
}));
vi.mock("../../lib/getStripeAppKeys", () => ({ getStripeAppKeys: async () => ({ webhook_secret: SECRET }) }));
vi.mock("../../lib/server", async () => {
  const { default: StripeSdk } = await import("stripe");
  return { default: new StripeSdk("sk_test_x", { apiVersion: "2020-08-27" }) };
});

import handler from "../webhook";

const stripe = new Stripe("sk_test_x", { apiVersion: "2020-08-27" });

const buildEvent = (overrides: Record<string, unknown> = {}, intent: Record<string, unknown> = {}) => ({
  id: "evt_1",
  object: "event",
  type: "payment_intent.succeeded",
  account: "acct_host",
  data: { object: { id: "pi_1", amount_received: 10000, currency: "usd", ...intent } },
  ...overrides,
});

async function send(event: unknown, options: { secret?: string; signature?: string | null; method?: string } = {}) {
  const payload = JSON.stringify(event);
  const signature =
    options.signature === undefined
      ? stripe.webhooks.generateTestHeaderString({ payload, secret: options.secret ?? SECRET })
      : options.signature;
  const req = Object.assign(Readable.from([Buffer.from(payload)]), {
    method: options.method ?? "POST",
    headers: signature ? { "stripe-signature": signature } : {},
  }) as unknown as NextApiRequest;
  const result = { status: 0, body: undefined as unknown };
  const res = {
    status(code: number) {
      result.status = code;
      return res;
    },
    json(body: unknown) {
      result.body = body;
      return res;
    },
  };
  await handler(req, res as unknown as NextApiResponse);
  return result;
}

const unpaid = {
  id: 7,
  bookingId: 42,
  success: false,
  amount: 10000,
  currency: "usd",
  data: { stripeAccount: "acct_host" },
};

describe("stripe payment webhook", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findFirst.mockResolvedValue(unpaid);
    handlePaymentSuccess.mockRejectedValue(new HttpError({ statusCode: 200, message: "paid and confirmed" }));
  });

  it("confirms the booking when Stripe says the payment succeeded", async () => {
    expect((await send(buildEvent())).status).toBe(200);
    expect(findFirst.mock.calls[0][0].where).toEqual({ externalId: "pi_1" });
    expect(handlePaymentSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: 7, bookingId: 42, appSlug: "stripe" })
    );
  });

  it("does not confirm twice when Stripe repeats an event", async () => {
    findFirst.mockResolvedValue({ ...unpaid, success: true });
    expect((await send(buildEvent())).status).toBe(200);
    expect(handlePaymentSuccess).not.toHaveBeenCalled();
  });

  it.each([
    ["signed with another secret", { secret: "whsec_other" }],
    ["unsigned", { signature: null }],
    ["badly signed", { signature: "t=1,v1=abc" }],
  ])("rejects an event that is %s", async (_name, options) => {
    expect((await send(buildEvent(), options)).status).toBe(400);
    expect(findFirst).not.toHaveBeenCalled();
    expect(handlePaymentSuccess).not.toHaveBeenCalled();
  });

  it("ignores other event types and payments that belong to no booking", async () => {
    expect((await send(buildEvent({ type: "payment_intent.payment_failed" }))).status).toBe(200);
    findFirst.mockResolvedValue(null);
    expect((await send(buildEvent())).status).toBe(200);
    expect(handlePaymentSuccess).not.toHaveBeenCalled();
  });

  it.each([
    ["the wrong Stripe account", buildEvent({ account: "acct_other" })],
    ["no connected account", buildEvent({ account: undefined })],
    ["too little money", buildEvent({}, { amount_received: 100 })],
    ["another currency", buildEvent({}, { currency: "jpy" })],
  ])("refuses to confirm on %s", async (_name, event) => {
    expect((await send(event)).status).toBe(400);
    expect(handlePaymentSuccess).not.toHaveBeenCalled();
  });

  it("asks Stripe to retry when confirming fails", async () => {
    handlePaymentSuccess.mockRejectedValue(new Error("database is down"));
    expect((await send(buildEvent())).status).toBe(500);
  });

  it("only accepts POST", async () => {
    expect((await send(buildEvent(), { method: "GET" })).status).toBe(405);
  });
});
