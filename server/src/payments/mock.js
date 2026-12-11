// A pretend payment provider for local development: no account or keys needed.
// It follows the same flow as a real provider: create an order, then a
// "webhook" reports the result. The frontend shows a fake checkout dialog.
import crypto from "node:crypto";
import { AppError } from "../errors.js";

export function createMockProvider() {
  return {
    name: "mock",

    async createOrder({ amountPaise }) {
      const orderId = `mock_order_${crypto.randomUUID()}`;
      return { orderId, checkout: { orderId, amountPaise, currency: "INR" } };
    },

    verifyCheckout({ orderId, paymentId }) {
      if (!orderId || !paymentId) throw new AppError(400, "Missing payment details");
      return { orderId, paymentId };
    },

    // The mock "webhook" body is plain JSON: { eventId, orderId, outcome }.
    parseWebhook(rawBody) {
      const body = JSON.parse(rawBody);
      if (!["paid", "failed"].includes(body.outcome)) {
        throw new AppError(400, "outcome must be 'paid' or 'failed'");
      }
      return {
        eventId: body.eventId ?? crypto.randomUUID(),
        type: `mock.${body.outcome}`,
        orderId: body.orderId,
        paymentId: body.paymentId ?? `mock_pay_${crypto.randomUUID()}`,
        outcome: body.outcome,
        payload: body,
      };
    },
  };
}
