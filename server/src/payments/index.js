import { config } from "../config.js";
import { createMockProvider } from "./mock.js";
import { createRazorpayProvider } from "./razorpay.js";

// Picks the provider from PAYMENT_PROVIDER. The rest of the app only talks to
// this interface: createOrder, verifyCheckout, parseWebhook.
export const payments =
  config.payment.provider === "razorpay"
    ? createRazorpayProvider(config.payment.razorpay)
    : createMockProvider();
