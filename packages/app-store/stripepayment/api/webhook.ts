import type { NextApiRequest, NextApiResponse } from "next";
import getRawBody from "raw-body";
import type Stripe from "stripe";

import { handlePaymentSuccess } from "@calcom/app-store/_utils/payments/handlePaymentSuccess";
import { HttpError } from "@calcom/lib/http-error";
import logger from "@calcom/lib/logger";
import { getServerErrorFromUnknown } from "@calcom/lib/server/getServerErrorFromUnknown";
import { distributedTracing } from "@calcom/lib/tracing/factory";
import prisma from "@calcom/prisma";

import { getStripeAppKeys } from "../lib/getStripeAppKeys";
import stripe from "../lib/server";

const log = logger.getSubLogger({ prefix: ["[stripe-webhook]"] });

/**
 * Bookings are charged on the host's connected Stripe account, so the endpoint in Stripe must listen to
 * "Connected accounts". Events from the platform's own account (plans, gifts) match no booking and are ignored.
 */
async function confirmPaidBooking(event: Stripe.Event): Promise<string> {
  const paymentIntent = event.data.object as Stripe.PaymentIntent;

  const payment = await prisma.payment.findFirst({
    where: { externalId: paymentIntent.id },
    select: { id: true, bookingId: true, success: true, amount: true, currency: true, data: true },
  });
  if (!payment) return "No booking for this payment";
  // Stripe repeats events. Confirming twice would send the emails twice.
  if (payment.success) return "Already confirmed";

  const { stripeAccount } = (payment.data ?? {}) as { stripeAccount?: string };
  if (stripeAccount !== event.account) {
    throw new HttpError({ statusCode: 400, message: "Stripe account does not match the booking" });
  }
  if (
    paymentIntent.amount_received < payment.amount ||
    paymentIntent.currency.toLowerCase() !== payment.currency.toLowerCase()
  ) {
    throw new HttpError({ statusCode: 400, message: "Amount received does not match the booking" });
  }

  const traceContext = distributedTracing.createTrace("stripe_webhook", {
    meta: { paymentId: payment.id, bookingId: payment.bookingId },
  });
  // Reports success by throwing an HttpError with status 200.
  await handlePaymentSuccess({
    paymentId: payment.id,
    bookingId: payment.bookingId,
    appSlug: "stripe",
    traceContext,
  });
  return "Confirmed";
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") return res.status(405).json({ message: "Method not allowed" });

  const signature = req.headers["stripe-signature"];
  if (typeof signature !== "string") return res.status(400).json({ message: "Missing stripe-signature" });

  let event: Stripe.Event;
  try {
    const { webhook_secret } = await getStripeAppKeys();
    const payload = await getRawBody(req);
    event = stripe.webhooks.constructEvent(payload, signature, webhook_secret);
  } catch (error) {
    log.error("Rejected a Stripe event", error instanceof Error ? error.message : "unknown error");
    return res.status(400).json({ message: "Invalid Stripe event" });
  }

  if (event.type !== "payment_intent.succeeded") return res.status(200).json({ message: "Ignored" });

  try {
    return res.status(200).json({ message: await confirmPaidBooking(event) });
  } catch (error) {
    const { statusCode, message } = getServerErrorFromUnknown(error);
    if (statusCode < 300) return res.status(200).json({ message });
    log.error(`Could not confirm the booking for event ${event.id}: ${message}`);
    // Anything but a 2xx makes Stripe send the event again later.
    return res.status(statusCode).json({ message: "Could not confirm the booking" });
  }
}
