// All settings come from environment variables (see .env.example).
const env = process.env;

export const config = {
  port: Number(env.PORT ?? 4000),
  databaseUrl:
    env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:54329/seat_booking",
  holdMinutes: Number(env.HOLD_MINUTES ?? 10),
  maxSeatsPerBooking: 6,
  payment: {
    provider: env.PAYMENT_PROVIDER ?? "mock",
    razorpay: {
      keyId: env.RAZORPAY_KEY_ID ?? "",
      keySecret: env.RAZORPAY_KEY_SECRET ?? "",
      webhookSecret: env.RAZORPAY_WEBHOOK_SECRET ?? "",
    },
  },
};
