// Razorpay provider. Use TEST mode keys (they start with rzp_test_) while developing.
// Docs: https://razorpay.com/docs/payments/server-integration/nodejs/
import crypto from "node:crypto";
import Razorpay from "razorpay";
import { AppError } from "../errors.js";

const hmac = (secret, data) =>
  crypto.createHmac("sha256", secret).update(data).digest("hex");

// Constant-time comparison so attackers can't guess a signature byte by byte.
const safeEqual = (a, b) =>
  typeof a === "string" && typeof b === "string" && a.length === b.length &&
  crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function createRazorpayProvider({ keyId, keySecret, webhookSecret }) {
  if (!keyId || !keySecret) {
    throw new Error("PAYMENT_PROVIDER=razorpay needs RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in server/.env");
  }
  const client = new Razorpay({ key_id: keyId, key_secret: keySecret });

  return {
    name: "razorpay",

    async createOrder({ bookingId, amountPaise }) {
      const order = await client.orders.create({
        amount: amountPaise,
        currency: "INR",
        receipt: `booking_${bookingId}`,
        notes: { bookingId: String(bookingId) },
      });
      // What the browser needs to open Razorpay Checkout.
      return { orderId: order.id, checkout: { keyId, orderId: order.id, amountPaise, currency: "INR" } };
    },

    // Called with what Razorpay Checkout hands the browser after payment.
    verifyCheckout({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
      const expected = hmac(keySecret, `${razorpay_order_id}|${razorpay_payment_id}`);
      if (!safeEqual(expected, razorpay_signature)) {
        throw new AppError(400, "Payment signature is invalid");
      }
      return { orderId: razorpay_order_id, paymentId: razorpay_payment_id };
    },

    // Called with the raw webhook body. Razorpay signs it with the webhook secret.
    parseWebhook(rawBody, headers) {
      if (!webhookSecret) throw new AppError(500, "RAZORPAY_WEBHOOK_SECRET is not set");
      const signature = headers["x-razorpay-signature"];
      if (!safeEqual(hmac(webhookSecret, rawBody), signature)) {
        throw new AppError(400, "Webhook signature is invalid");
      }
      const body = JSON.parse(rawBody);
      const payment = body.payload?.payment?.entity;
      const outcome =
        body.event === "payment.captured" || body.event === "order.paid" ? "paid"
        : body.event === "payment.failed" ? "failed"
        : null;
      return {
        eventId: headers["x-razorpay-event-id"] ?? `${body.event}:${payment?.id}`,
        type: body.event,
        orderId: payment?.order_id ?? body.payload?.order?.entity?.id,
        paymentId: payment?.id,
        outcome,
        payload: body,
      };
    },
  };
}
