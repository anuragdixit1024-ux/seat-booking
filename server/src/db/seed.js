// Adds demo events with seat maps when the database has no events yet.
import { pool, withTransaction } from "./pool.js";

const DEMO_EVENTS = [
  {
    name: "Indie Rock Night",
    venue: "Blue Frog Arena",
    daysFromNow: 14,
    rows: "ABCDEFGH",
    seatsPerRow: 12,
    // Front rows cost more. Prices are in paise (₹1 = 100 paise).
    priceForRow: (i) => (i < 2 ? 2500_00 : i < 5 ? 1500_00 : 900_00),
  },
  {
    name: "Stand-up Comedy Special",
    venue: "Laugh Factory Hall",
    daysFromNow: 21,
    rows: "ABCDEF",
    seatsPerRow: 10,
    priceForRow: (i) => (i < 2 ? 1200_00 : 700_00),
  },
];

export async function seedIfEmpty() {
  const { rows } = await pool.query("SELECT count(*)::int AS n FROM events");
  if (rows[0].n > 0) return;

  for (const ev of DEMO_EVENTS) {
    await withTransaction(async (client) => {
      const startsAt = new Date(Date.now() + ev.daysFromNow * 86_400_000);
      const { rows } = await client.query(
        "INSERT INTO events (name, venue, starts_at) VALUES ($1, $2, $3) RETURNING id",
        [ev.name, ev.venue, startsAt],
      );
      const eventId = rows[0].id;

      // Build every seat, then insert them all in one statement.
      const labels = [], numbers = [], prices = [];
      [...ev.rows].forEach((rowLabel, i) => {
        for (let n = 1; n <= ev.seatsPerRow; n++) {
          labels.push(rowLabel);
          numbers.push(n);
          prices.push(ev.priceForRow(i));
        }
      });
      await client.query(
        `INSERT INTO seats (event_id, row_label, seat_number, price_paise)
         SELECT $1, * FROM unnest($2::text[], $3::int[], $4::int[])`,
        [eventId, labels, numbers, prices],
      );
    });
    console.log(`Seeded event "${ev.name}"`);
  }
}
