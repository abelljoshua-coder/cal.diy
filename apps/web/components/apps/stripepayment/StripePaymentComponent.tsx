"use client";

import getStripe from "@calcom/app-store/stripepayment/lib/client";
import { WEBAPP_URL } from "@calcom/lib/constants";
import { useLocale } from "@calcom/lib/hooks/useLocale";
import { Button } from "@calcom/ui/components/button";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import type { FormEvent } from "react";
import { useEffect, useState } from "react";

const CardForm = ({ bookingUid }: { bookingUid: string }) => {
  const { t } = useLocale();
  const stripe = useStripe();
  const elements = useElements();
  const [isReady, setIsReady] = useState(false);
  const [isPaying, setIsPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pay = async (event: FormEvent) => {
    event.preventDefault();
    if (!stripe || !elements || isPaying) return;
    setIsPaying(true);
    setError(null);
    // On success Stripe sends the visitor to return_url, so this only comes back with an error.
    const result = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: `${WEBAPP_URL}/booking/${bookingUid}` },
    });
    setError(result.error.message ?? t("something_went_wrong"));
    setIsPaying(false);
  };

  return (
    <form onSubmit={pay} className="mt-4" data-testid="stripe-payment-form">
      <PaymentElement onReady={() => setIsReady(true)} onChange={() => setError(null)} />
      {error && (
        <p role="alert" className="mt-4 text-error text-sm">
          {error}
        </p>
      )}
      <Button
        type="submit"
        className="mt-4 w-full justify-center"
        loading={isPaying}
        disabled={!stripe || !isReady || isPaying}>
        {t("pay_now")}
      </Button>
    </form>
  );
};

export const StripePaymentComponent = ({
  clientSecret,
  publishableKey,
  bookingUid,
}: {
  clientSecret: string;
  publishableKey: string;
  bookingUid: string;
}) => {
  const [theme, setTheme] = useState<"stripe" | "night" | null>(null);

  useEffect(() => {
    setTheme(document.documentElement.classList.contains("dark") ? "night" : "stripe");
  }, []);

  if (!theme) return null;

  return (
    <Elements stripe={getStripe(publishableKey)} options={{ clientSecret, appearance: { theme } }}>
      <CardForm bookingUid={bookingUid} />
    </Elements>
  );
};
