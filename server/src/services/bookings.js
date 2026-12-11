import { pool, withTransaction } from "../db/pool.js";
import { AppError } from "../errors.js";
import { payments } from "../payments/index.js";
import { broadcastSeats } from "../realtime.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Turns this session's held seats into a pending booking and creates a
 * payment order for the total.
 */
export async function createBooking({ eventId, sessionId, name, email }) {
  if (!name?.trim()) throw new AppError(400, "Please enter your name");
  if (!EMAIL_RE.test(email ?? "")) throw new AppError(400, "Please enter a valid email");

  const booking = await withTransaction(async (client) => {
    const { rows: seats } = await client.query(
      `SELECT * FROM seats
       WHERE event_id = $1 AND held_by = $2 AND status = 'held' AND hold_expires_at > now()
       FOR UPDATE`,
      [eventId, sessionId],
    );
    if (seats.length === 0) {
      throw new AppError(409, "Your seat hold has expired. Please pick seats again.");
    }

    // Any earlier unpaid attempt by this session is superseded by this one.
    await client.query(
      `UPDATE bookings SET status = 'failed'
       WHERE event_id = $1 AND session_id = $2 AND status = 'pending'`,
      [eventId, sessionId],
    );

    const amountPaise = seats.reduce((sum, s) => sum + s.price_paise, 0);
    const { rows } = await client.query(
      `INSERT INTO bookings (event_id, session_id, customer_name, customer_email, amount_paise, provider)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [eventId, sessionId, name.trim(), email.trim(), amountPaise, payments.name],
    );
    await client.query(
      "INSERT INTO booking_seats (booking_id, seat_id) SELECT $1, unnest($2::int[])",
      [rows[0].id, seats.map((s) => s.id)],
    );
    return { ...rows[0], holdExpiresAt: seats[0].hold_expires_at };
  });

  // Talk to the payment provider outside the transaction: never hold
  // database locks while waiting on a network call.
  const order = await payments.createOrder({ bookingId: booking.id, amountPaise: booking.amount_paise });
  await pool.query("UPDATE bookings SET provider_order_id = $1 WHERE id = $2", [order.orderId, booking.id]);

  return {
    bookingId: booking.id,
    amountPaise: booking.amount_paise,
    holdExpiresAt: booking.holdExpiresAt,
    provider: payments.name,
    checkout: { ...order.checkout, name: booking.customer_name, email: booking.customer_email },
  };
}

/**
 * Marks a booking paid and its seats sold. Safe to call many times for the
 * same order (browser callback AND webhook both call it): after the first
 * success it just returns the booking.
 */
export async function confirmPayment({ orderId, paymentId }) {
  const { booking, changedSeats } = await withTransaction(async (client) => {
    const { rows } = await client.query(
      "SELECT * FROM bookings WHERE provider_order_id = $1 FOR UPDATE",
      [orderId],
    );
    const booking = rows[0];
    if (!booking) throw new AppError(404, "Unknown payment order");
    if (booking.status === "paid" || booking.status === "needs_refund") {
      return { booking, changedSeats: [] };
    }

    const { rows: seats } = await client.query(
      `SELECT s.* FROM seats s JOIN booking_seats bs ON bs.seat_id = s.id
       WHERE bs.booking_id = $1 FOR UPDATE OF s`,
      [booking.id],
    );

    // A seat is still ours if we hold it (even if the timer just ran out),
    // or if it was released and nobody else took it.
    const stillOurs = seats.every(
      (s) => s.status === "available" || (s.status === "held" && s.held_by === booking.session_id),
    );

    if (!stillOurs) {
      // Paid too late: someone else got a seat. Flag it for a refund.
      const { rows: updated } = await client.query(
        `UPDATE bookings SET status = 'needs_refund', provider_payment_id = $2
         WHERE id = $1 RETURNING *`,
        [booking.id, paymentId],
      );
      return { booking: updated[0], changedSeats: [] };
    }

    const { rows: sold } = await client.query(
      `UPDATE seats SET status = 'sold', booking_id = $1, held_by = NULL, hold_expires_at = NULL
       WHERE id = ANY($2::int[]) RETURNING *`,
      [booking.id, seats.map((s) => s.id)],
    );
    const { rows: updated } = await client.query(
      `UPDATE bookings SET status = 'paid', provider_payment_id = $2, paid_at = now()
       WHERE id = $1 RETURNING *`,
      [booking.id, paymentId],
    );
    return { booking: updated[0], changedSeats: sold };
  });

  broadcastSeats(booking.event_id, changedSeats);
  return booking;
}

// A failed payment keeps the seats held, so the customer can retry until the timer ends.
export async function failPayment({ orderId }) {
  await pool.query(
    "UPDATE bookings SET status = 'failed' WHERE provider_order_id = $1 AND status = 'pending'",
    [orderId],
  );
}

/**
 * Handles a payment webhook. Each provider event is processed at most once:
 * providers retry webhooks, so duplicates are expected.
 */
export async function handleWebhook(rawBody, headers) {
  const evt = payments.parseWebhook(rawBody, headers);

  const { rows } = await pool.query(
    `INSERT INTO payment_events (provider, provider_event_id, event_type, payload)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (provider, provider_event_id) DO NOTHING RETURNING id`,
    [payments.name, evt.eventId, evt.type, evt.payload],
  );
  if (rows.length === 0) return { duplicate: true };

  try {
    if (evt.outcome === "paid") await confirmPayment(evt);
    else if (evt.outcome === "failed") await failPayment(evt);
  } catch (err) {
    // Forget the event so the provider's retry gets processed.
    await pool.query("DELETE FROM payment_events WHERE id = $1", [rows[0].id]);
    throw err;
  }
  return { duplicate: false };
}

export async function getBooking({ bookingId, sessionId }) {
  const { rows } = await pool.query(
    `SELECT b.id, b.event_id, b.status, b.amount_paise, b.customer_name, b.customer_email, b.paid_at,
            e.name AS event_name, e.venue, e.starts_at,
            json_agg(json_build_object('row', s.row_label, 'number', s.seat_number)
                     ORDER BY s.row_label, s.seat_number) AS seats
     FROM bookings b
     JOIN events e ON e.id = b.event_id
     JOIN booking_seats bs ON bs.booking_id = b.id
     JOIN seats s ON s.id = bs.seat_id
     WHERE b.id = $1 AND b.session_id = $2
     GROUP BY b.id, e.id`,
    [bookingId, sessionId],
  );
  if (!rows[0]) throw new AppError(404, "Booking not found");
  return rows[0];
}
