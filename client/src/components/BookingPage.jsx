import { useEffect, useState } from "react";
import { api, rupees } from "../api.js";

const STATUS_TEXT = {
  paid: "Booking confirmed 🎉",
  pending: "Waiting for payment confirmation…",
  failed: "Payment failed",
  expired: "Booking expired",
  needs_refund: "Payment arrived after your hold expired. A refund will be issued.",
};

export default function BookingPage({ bookingId }) {
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let timer;
    const load = () =>
      api(`/bookings/${bookingId}`)
        .then((b) => {
          setBooking(b);
          // Keep checking while the payment is still being confirmed.
          if (b.status === "pending") timer = setTimeout(load, 2000);
        })
        .catch((e) => setError(e.message));
    load();
    return () => clearTimeout(timer);
  }, [bookingId]);

  if (error) return <p className="error">{error}</p>;
  if (!booking) return <p className="muted">Loading booking…</p>;

  return (
    <section className="ticket">
      <h1>{STATUS_TEXT[booking.status] ?? booking.status}</h1>
      <div className="ticket-card">
        <h2>{booking.event_name}</h2>
        <p className="muted">
          {booking.venue} · {new Date(booking.starts_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
        </p>
        <p><strong>Seats:</strong> {booking.seats.map((s) => `${s.row}${s.number}`).join(", ")}</p>
        <p><strong>Name:</strong> {booking.customer_name}</p>
        <p><strong>Amount:</strong> {rupees(booking.amount_paise)}</p>
        <p><strong>Booking #</strong>{booking.id}</p>
      </div>
      <a href="#/" className="back">← Back to events</a>
    </section>
  );
}
