import { config } from "../config.js";
import { pool, withTransaction } from "../db/pool.js";
import { AppError } from "../errors.js";
import { broadcastSeats } from "../realtime.js";

export async function listEvents() {
  const { rows } = await pool.query(`
    SELECT e.id, e.name, e.venue, e.starts_at,
           count(s.*) FILTER (WHERE s.status = 'available'
                              OR (s.status = 'held' AND s.hold_expires_at < now()))::int AS seats_left,
           count(s.*)::int AS total_seats,
           min(s.price_paise)::int AS min_price_paise
    FROM events e JOIN seats s ON s.event_id = e.id
    GROUP BY e.id ORDER BY e.starts_at`);
  return rows;
}

export async function getEvent(eventId) {
  const { rows } = await pool.query("SELECT * FROM events WHERE id = $1", [eventId]);
  if (!rows[0]) throw new AppError(404, "Event not found");
  return rows[0];
}

export async function listSeats(eventId) {
  const { rows } = await pool.query(
    "SELECT * FROM seats WHERE event_id = $1 ORDER BY row_label, seat_number",
    [eventId],
  );
  return rows;
}

/**
 * Holds seats for one session. All-or-nothing: if ANY requested seat is
 * already held or sold by someone else, nothing is held.
 *
 * Race safety: the UPDATE only matches seats that are still free at the moment
 * it runs, and Postgres row locks make concurrent UPDATEs on the same row wait
 * for each other. So when two people click the same seat at the same instant,
 * exactly one UPDATE matches it.
 */
export async function holdSeats({ eventId, sessionId, seatIds }) {
  if (!Array.isArray(seatIds) || seatIds.length === 0) {
    throw new AppError(400, "Pick at least one seat");
  }
  const ids = [...new Set(seatIds.map(Number))];

  const held = await withTransaction(async (client) => {
    // Seats this session already holds count towards the per-booking limit.
    const { rows: mine } = await client.query(
      `SELECT count(*)::int AS n FROM seats
       WHERE event_id = $1 AND held_by = $2 AND status = 'held' AND hold_expires_at > now()
         AND id <> ALL($3::int[])`,
      [eventId, sessionId, ids],
    );
    if (mine[0].n + ids.length > config.maxSeatsPerBooking) {
      throw new AppError(400, `You can hold at most ${config.maxSeatsPerBooking} seats`);
    }

    const { rows } = await client.query(
      `UPDATE seats
       SET status = 'held', held_by = $3,
           hold_expires_at = now() + make_interval(mins => $4)
       WHERE event_id = $1 AND id = ANY($2::int[])
         AND (status = 'available'
              OR (status = 'held' AND (hold_expires_at < now() OR held_by = $3)))
       RETURNING *`,
      [eventId, ids, sessionId, config.holdMinutes],
    );

    if (rows.length !== ids.length) {
      const got = new Set(rows.map((r) => r.id));
      throw new AppError(409, "Some seats were just taken by someone else", {
        unavailableSeatIds: ids.filter((id) => !got.has(id)),
      });
    }

    // Keep all of this session's holds on one timer, so the checkout
    // countdown is the same for every seat.
    const { rows: refreshed } = await client.query(
      `UPDATE seats SET hold_expires_at = now() + make_interval(mins => $3)
       WHERE event_id = $1 AND held_by = $2 AND status = 'held'
       RETURNING *`,
      [eventId, sessionId, config.holdMinutes],
    );
    return refreshed;
  });

  broadcastSeats(eventId, held);
  return held;
}

// Releases seats this session holds (e.g. the user un-ticks a seat).
export async function releaseSeats({ eventId, sessionId, seatIds }) {
  const { rows } = await pool.query(
    `UPDATE seats SET status = 'available', held_by = NULL, hold_expires_at = NULL
     WHERE event_id = $1 AND held_by = $2 AND status = 'held'
       AND ($3::int[] IS NULL OR id = ANY($3::int[]))
     RETURNING *`,
    [eventId, sessionId, seatIds?.length ? seatIds.map(Number) : null],
  );
  broadcastSeats(eventId, rows);
  return rows;
}

/**
 * Frees every hold whose timer ran out and expires pending bookings for them.
 * Runs on a timer (see jobs.js).
 */
export async function expireHolds() {
  const { rows } = await pool.query(
    `UPDATE seats SET status = 'available', held_by = NULL, hold_expires_at = NULL
     WHERE status = 'held' AND hold_expires_at < now()
     RETURNING *`,
  );
  const byEvent = Map.groupBy(rows, (s) => s.event_id);
  for (const [eventId, seats] of byEvent) broadcastSeats(eventId, seats);

  await pool.query(
    `UPDATE bookings b SET status = 'expired'
     WHERE b.status = 'pending'
       AND b.created_at < now() - make_interval(mins => $1)
       AND NOT EXISTS (
         SELECT 1 FROM booking_seats bs JOIN seats s ON s.id = bs.seat_id
         WHERE bs.booking_id = b.id AND s.status = 'held' AND s.held_by = b.session_id)`,
    [config.holdMinutes],
  );
  return rows.length;
}
