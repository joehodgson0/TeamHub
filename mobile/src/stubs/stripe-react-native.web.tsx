import { type ReactNode } from 'react';

export function StripeProvider({ children }: { children: ReactNode; publishableKey?: string }) {
  return children;
}

export async function initStripe() {
  return undefined;
}

export function useStripe() {
  return {
    initPaymentSheet: async () => ({ error: { message: 'Card payments are available in the iOS and Android apps.' } }),
    presentPaymentSheet: async () => ({ error: { message: 'Card payments are available in the iOS and Android apps.' } }),
  };
}
