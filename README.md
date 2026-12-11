# SeatSync: Realtime Event Seat Booking

A full-stack ticket booking app where everyone sees seats change **live**. When you pick a seat it is
held for you for 10 minutes while you pay. Everyone else sees it turn orange instantly. Pay in time
and it's yours; run out of time and it is released back to everyone automatically.

**Stack:** React + Vite · Node.js + Express · Socket.IO · PostgreSQL · Razorpay

## What makes it interesting

| Problem | How it's solved |
|---|---|
| Two people click the same seat at the same millisecond | One atomic `UPDATE … WHERE status = 'available'`. Postgres row locks make concurrent updates queue, so exactly one wins. Tested with 25 simultaneous requests. |
| Everyone must see changes instantly | Socket.IO rooms per event. Every hold, release, sale and expiry is broadcast as a seat diff. Clients reload the map on reconnect so nothing is missed. |
| Abandoned checkouts lock seats forever | Holds carry an expiry. A background job releases expired holds every 3 s and broadcasts them. |
| Payment gateways retry webhooks | Each webhook event id is recorded under a unique key, so retries are detected and skipped. Confirmation logic is also idempotent. |
| Browser closes before payment returns | The signed **webhook** is the source of truth. The browser callback is just a fast path, and both are safe to run together. |
| Payment arrives after the hold expired and someone else took the seat | Booking is flagged `needs_refund` and the seat is never double-sold. |
| Forged payment confirmations | Razorpay signatures (checkout and webhook) are verified with HMAC-SHA256 and a constant-time compare. |
| Network calls inside DB transactions | The payment order is created *after* commit, so locks are never held during a network call. |

## Architecture

```
 React (Vite)  ──HTTP /api──▶  Express API  ──SQL──▶  PostgreSQL
      ▲                          │   ▲
      └──── Socket.IO (live) ────┘   └── Razorpay webhook (signed)
```

```
server/
  scripts/start-db.js      embedded PostgreSQL for local dev (no install needed)
  src/db/migrations/       schema (events, seats, bookings, booking_seats, payment_events)
  src/services/seats.js    hold / release / expire, with race-safe SQL
  src/services/bookings.js booking, payment confirmation, idempotent webhooks
  src/payments/            provider interface: mock + razorpay
  src/realtime.js          Socket.IO rooms and seat broadcasts
  test/                    integration tests (concurrency, payments, late payments)
client/src/
  components/EventPage.jsx live seat map, holds, countdown
  components/Checkout.jsx  mock + Razorpay checkout
```

## Run it locally

Needs Node.js 22+.

```bash
npm install
cp server/.env.example server/.env    # Windows: copy server\.env.example server\.env
npm run dev                            # starts database, API (:4000) and web app (:5173)
```

Open http://localhost:5173 in **two browser windows** and pick seats in one to watch the other update.

Run the tests while `npm run dev` is running:

```bash
npm test
```

## Payments

By default `PAYMENT_PROVIDER=mock`: a fake checkout lets you simulate success or failure with no account.

To use **Razorpay test mode**:
1. Create a Razorpay account and switch the dashboard to **Test Mode**.
2. Generate API keys and put them in `server/.env` as `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`.
3. Set `PAYMENT_PROVIDER=razorpay` and restart.
4. For webhooks, expose port 4000 (e.g. with a tunnel), add a webhook for `payment.captured` and
   `payment.failed` pointing to `/api/payments/webhook`, and set `RAZORPAY_WEBHOOK_SECRET`.

## Roadmap
- [ ] User accounts (JWT) and "My bookings"
- [ ] Automatic refunds for `needs_refund` bookings
- [ ] Email tickets with QR codes
- [ ] Admin dashboard: create events, live sales
- [ ] Docker Compose and cloud deployment
