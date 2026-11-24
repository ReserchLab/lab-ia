import StripeSDK from 'stripe';

function getStripe(secretKey) {
  if (!stripeInstance) {
    const Stripe = StripeSDK;
    stripeInstance = Stripe(secretKey, {
      apiVersion: "2024-12-18.acacia",
      maxNetworkRetries: 2
    });
  }
  return stripeInstance;
}

async function initStripe(env) {
  const Stripe = StripeSDK;
  stripeInstance = Stripe(env.STRIPE_SECRET_KEY, {
    apiVersion: "2024-12-18.acacia",
    maxNetworkRetries: 2
  });
  return stripeInstance;
}

let stripeInstance = null;

let stripe = new Proxy({}, {
      get(_2, prop) {
        if (!stripeInstance) {
          throw new Error("Stripe no inicializado. Llama a initStripe(env) primero.");
        }
        return stripeInstance[prop];
      }
    });

export { getStripe, initStripe, stripe };
