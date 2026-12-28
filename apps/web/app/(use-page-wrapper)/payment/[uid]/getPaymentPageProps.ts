import prisma from "@calcom/prisma";
import { BookingStatus } from "@calcom/prisma/enums";
import type { GetServerSidePropsContext, GetServerSidePropsResult } from "next";
import { z } from "zod";

const paramsSchema = z.object({ uid: z.string().uuid() });

const stripeDataSchema = z.object({
  client_secret: z.string(),
  stripe_publishable_key: z.string(),
});

const toRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

export type PaymentPageProps = {
  payment: {
    id: number;
    success: boolean;
    refunded: boolean;
    amount: number;
    currency: string;
    paymentOption: string | null;
    data: Record<string, unknown>;
    appId: string | null;
  };
  clientSecret: string | null;
  booking: {
    id: number;
    uid: string;
    title: string;
    startTime: string;
    endTime: string;
    status: string;
    paid: boolean;
    description: string | null;
    location: string | null;
  };
  eventType: {
    id: number;
    title: string;
    length: number;
    price: number;
    currency: string;
    metadata: Record<string, unknown> | null;
    successRedirectUrl: string | null;
    forwardParamsSuccessRedirect: boolean | null;
    recurringEvent: unknown;
  };
  profile: { theme: string | null; hideBranding: boolean };
  user: { name: string | null; username: string | null } | null;
};

export async function getPaymentPageProps(
  context: GetServerSidePropsContext
): Promise<GetServerSidePropsResult<PaymentPageProps>> {
  const params = paramsSchema.safeParse(context.params);
  if (!params.success) return { notFound: true };

  const row = await prisma.payment.findUnique({
    where: { uid: params.data.uid },
    select: {
      id: true,
      success: true,
      refunded: true,
      amount: true,
      currency: true,
      paymentOption: true,
      data: true,
      appId: true,
      booking: {
        select: {
          id: true,
          uid: true,
          title: true,
          startTime: true,
          endTime: true,
          status: true,
          paid: true,
          description: true,
          user: { select: { name: true, username: true, theme: true, hideBranding: true } },
          eventType: {
            select: {
              id: true,
              title: true,
              length: true,
              price: true,
              currency: true,
              metadata: true,
              successRedirectUrl: true,
              forwardParamsSuccessRedirect: true,
              recurringEvent: true,
            },
          },
        },
      },
    },
  });

  if (!row?.booking?.eventType) return { notFound: true };
  const { booking, data, ...payment } = row;
  const { eventType, user, ...bookingFields } = booking;
  if (!eventType) return { notFound: true };

  // Nothing left to pay: the booking page explains where a paid or cancelled booking stands.
  if (
    payment.success ||
    payment.refunded ||
    booking.status === BookingStatus.CANCELLED ||
    booking.status === BookingStatus.REJECTED
  ) {
    return { redirect: { destination: `/booking/${booking.uid}`, permanent: false } };
  }

  const isStripe = payment.appId === "stripe";
  const stripeData = stripeDataSchema.safeParse(data);

  return {
    props: {
      payment: {
        ...payment,
        // Only what the card form needs: the stored Stripe object also holds the booker's details.
        data: isStripe
          ? { stripe_publishable_key: stripeData.success ? stripeData.data.stripe_publishable_key : null }
          : toRecord(data),
      },
      clientSecret: isStripe && stripeData.success ? stripeData.data.client_secret : null,
      booking: {
        ...bookingFields,
        startTime: booking.startTime.toISOString(),
        endTime: booking.endTime.toISOString(),
        // The meeting link is part of what is being paid for, so it is never sent to this page.
        location: null,
      },
      eventType: { ...eventType, metadata: toRecord(eventType.metadata) },
      profile: { theme: user?.theme ?? null, hideBranding: user?.hideBranding ?? false },
      user: user ? { name: user.name, username: user.username } : null,
    },
  };
}
