/**
 * @vitest-environment node
 */
import type { GetServerSidePropsContext } from "next";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@calcom/prisma", () => ({ default: { payment: { findUnique } } }));
vi.mock("@calcom/prisma/enums", () => ({
  BookingStatus: { CANCELLED: "cancelled", REJECTED: "rejected", PENDING: "pending", ACCEPTED: "accepted" },
}));

import { getPaymentPageProps } from "./getPaymentPageProps";

const uid = "11111111-2222-4333-8444-555555555555";
const load = (value: string = uid) =>
  getPaymentPageProps({ params: { uid: value } } as unknown as GetServerSidePropsContext);

const row = (payment: Record<string, unknown> = {}, booking: Record<string, unknown> = {}) => ({
  id: 1,
  success: false,
  refunded: false,
  amount: 100,
  currency: "usd",
  paymentOption: "ON_BOOKING",
  appId: "stripe",
  data: {
    client_secret: "pi_1_secret_x",
    stripe_publishable_key: "pk_live_x",
    metadata: { bookerEmail: "booker@example.com" },
  },
  booking: {
    id: 4,
    uid: "booking-uid",
    title: "Payment test",
    startTime: new Date("2027-01-07T12:00:00Z"),
    endTime: new Date("2027-01-07T12:15:00Z"),
    status: "pending",
    paid: false,
    description: null,
    user: { name: "Host", username: "host", theme: null, hideBranding: true },
    eventType: {
      id: 5,
      title: "Payment test",
      length: 15,
      price: 100,
      currency: "usd",
      metadata: { apps: { stripe: { price: 100 } } },
      successRedirectUrl: null,
      forwardParamsSuccessRedirect: null,
      recurringEvent: null,
    },
    ...booking,
  },
  ...payment,
});

describe("getPaymentPageProps", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findUnique.mockResolvedValue(row());
  });

  it("gives the card form the booking, the client secret and the publishable key", async () => {
    const result = await load();
    expect(findUnique.mock.calls[0][0].where).toEqual({ uid });
    expect(result).toMatchObject({
      props: {
        clientSecret: "pi_1_secret_x",
        payment: { amount: 100, data: { stripe_publishable_key: "pk_live_x" } },
        booking: { uid: "booking-uid", startTime: "2027-01-07T12:00:00.000Z" },
      },
    });
  });

  it("never sends the booker's stored details or the meeting link to the page", async () => {
    const sent = JSON.stringify(await load());
    expect(sent).not.toContain("booker@example.com");
    expect(findUnique.mock.calls[0][0].select.booking.select).not.toHaveProperty("location");
    expect(await load()).toMatchObject({ props: { booking: { location: null } } });
  });

  it.each([
    ["paid", { success: true }, {}],
    ["refunded", { refunded: true }, {}],
    ["cancelled", {}, { status: "cancelled" }],
    ["rejected", {}, { status: "rejected" }],
  ])("sends a %s booking to its booking page instead of asking for a card", async (_n, payment, booking) => {
    findUnique.mockResolvedValue(row(payment, booking));
    expect(await load()).toEqual({ redirect: { destination: "/booking/booking-uid", permanent: false } });
  });

  it("answers not found for a bad address, an unknown payment or a deleted event", async () => {
    expect(await load("nope")).toEqual({ notFound: true });
    expect(findUnique).not.toHaveBeenCalled();
    findUnique.mockResolvedValue(null);
    expect(await load()).toEqual({ notFound: true });
    findUnique.mockResolvedValue(row({}, { eventType: null }));
    expect(await load()).toEqual({ notFound: true });
  });

  it("leaves the client secret out when the stored Stripe data is incomplete", async () => {
    findUnique.mockResolvedValue(row({ data: {} }));
    expect(await load()).toMatchObject({ props: { clientSecret: null } });
  });
});
