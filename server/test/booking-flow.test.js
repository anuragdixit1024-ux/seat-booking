// Integration tests against the running API (npm run dev) and database.
// Each run creates its own throwaway event, so it never touches demo data.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, test } from "node:test";
import { pool } from "../src/db/pool.js";

const BASE = `http://localhost:${process.env.PORT ?? 4000}/api`;
let eventId;
let seatIds;

const newSession = () => crypto.randomUUID();

async function call(path, { method = "GET", body, session, raw } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(session && { "X-Session-Id": session }) },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

before(async () => {
  const { rows } = await pool.query(
    "INSERT INTO events (name, venue, starts_at) VALUES ('Test event', 'Test venue', now() + interval '1 day') RETURNING id",
  );
  eventId = rows[0].id;
  const { rows: seats } = await pool.query(
    `INSERT INTO seats (event_id, row_label, seat_number, price_paise)
     SELECT $1, 'A', n, 50000 FROM generate_series(1, 5) n RETURNING id`,
    [eventId],
  );
  seatIds = seats.map((s) => s.id);
});

after(async () => {
  await pool.query(
    `DELETE FROM payment_events WHERE payload->>'orderId' IN
       (SELECT provider_order_id FROM bookings WHERE event_id = $1)`,
    [eventId],
  );
  await pool.query("DELETE FROM booking_seats WHERE seat_id IN (SELECT id FROM seats WHERE event_id = $1)", [eventId]);
  await pool.query("DELETE FROM seats WHERE event_id = $1", [eventId]);
  await pool.query("DELETE FROM bookings WHERE event_id = $1", [eventId]);
  await pool.query("DELETE FROM events WHERE id = $1", [eventId]);
  await pool.end();
});

test("25 people grabbing the same seat at once: exactly one wins", async () => {
  const seat = seatIds[0];
  const results = await Promise.all(
    Array.from({ length: 25 }, () =>
      call(`/events/${eventId}/holds`, { method: "POST", session: newSession(), body: { seatIds: [seat] } }),
    ),
  );
  const wins = results.filter((r) => r.status === 200);
  const conflicts = results.filter((r) => r.status === 409);
  assert.equal(wins.length, 1, "exactly one hold should succeed");
  assert.equal(conflicts.length, 24, "everyone else should get 409 Conflict");
});

test("hold → book → pay: seat is sold; a repeated webhook is ignored", async () => {
  const session = newSession();
  const seat = seatIds[1];

  const hold = await call(`/events/${eventId}/holds`, { method: "POST", session, body: { seatIds: [seat] } });
  assert.equal(hold.status, 200);

  const booking = await call(`/events/${eventId}/bookings`, {
    method: "POST", session, body: { name: "Test User", email: "test@example.com" },
  });
  assert.equal(booking.status, 201);
  assert.equal(booking.body.amountPaise, 50000);

  const webhook = { eventId: crypto.randomUUID(), orderId: booking.body.checkout.orderId, paymentId: "mock_pay_1", outcome: "paid" };
  const first = await call("/payments/webhook", { method: "POST", raw: JSON.stringify(webhook) });
  const again = await call("/payments/webhook", { method: "POST", raw: JSON.stringify(webhook) });
  assert.equal(first.body.duplicate, false);
  assert.equal(again.body.duplicate, true, "the retried webhook must be recognised");

  const { body } = await call(`/bookings/${booking.body.bookingId}`, { session });
  assert.equal(body.status, "paid");

  const other = await call(`/events/${eventId}/holds`, { method: "POST", session: newSession(), body: { seatIds: [seat] } });
  assert.equal(other.status, 409, "a sold seat cannot be held");
});

test("payment arriving after someone else took the seat is flagged for refund", async () => {
  const late = newSession();
  const seat = seatIds[2];

  await call(`/events/${eventId}/holds`, { method: "POST", session: late, body: { seatIds: [seat] } });
  const booking = await call(`/events/${eventId}/bookings`, {
    method: "POST", session: late, body: { name: "Slow Payer", email: "slow@example.com" },
  });

  // Simulate the hold timer running out, then someone else grabbing the seat.
  await pool.query("UPDATE seats SET hold_expires_at = now() - interval '1 second' WHERE id = $1", [seat]);
  const grab = await call(`/events/${eventId}/holds`, { method: "POST", session: newSession(), body: { seatIds: [seat] } });
  assert.equal(grab.status, 200, "an expired hold can be taken by someone else");

  await call("/payments/webhook", {
    method: "POST",
    raw: JSON.stringify({ eventId: crypto.randomUUID(), orderId: booking.body.checkout.orderId, outcome: "paid" }),
  });

  const { body } = await call(`/bookings/${booking.body.bookingId}`, { session: late });
  assert.equal(body.status, "needs_refund");
});

test("holding more than the per-booking limit is refused", async () => {
  const { rows } = await pool.query(
    `INSERT INTO seats (event_id, row_label, seat_number, price_paise)
     SELECT $1, 'B', n, 50000 FROM generate_series(1, 7) n RETURNING id`,
    [eventId],
  );
  const res = await call(`/events/${eventId}/holds`, {
    method: "POST", session: newSession(), body: { seatIds: rows.map((r) => r.id) },
  });
  assert.equal(res.status, 400);
});
