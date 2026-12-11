import { useEffect, useState } from "react";
import { api, rupees } from "../api.js";
import { eventDate, poster } from "../ui.js";

const STATUS = {
  paid: { icon: "✓", tone: "", title: "You're going! 🎉", text: "Your booking is confirmed. We've saved your tickets below." },
  pending: { icon: "…", tone: "warn", title: "Confirming payment…", text: "This usually takes a few seconds. You can stay on this page." },
  failed: { icon: "!", tone: "bad", title: "Payment failed", text: "No money was taken. Head back and try again while your seats are still held." },
  expired: { icon: "⏱", tone: "bad", title: "Booking expired", text: "The hold ran out before payment finished." },
  needs_refund: { icon: "↺", tone: "warn", title: "Refund on its way", text: "Your payment arrived after the hold expired and the seats were taken. You'll be refunded in full." },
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
          if (b.status === "pending") timer = setTimeout(load, 2000);
        })
        .catch((e) => setError(e.message));
    load();
    return () => clearTimeout(timer);
  }, [bookingId]);

  if (error) return <p className="alert error" style={{ marginTop: 32 }}>{error}</p>;
  if (!booking) return <div className="skeleton" style={{ height: 420, maxWidth: 560, margin: "40px auto" }} />;

  const s = STATUS[booking.status] ?? STATUS.pending;
  const date = eventDate(booking.starts_at);
  const p = poster(booking.event_id ?? 1);
  const code = `SS-${String(booking.id).padStart(6, "0")}`;

  return (
    <section className="ticket-page">
      <div className={`status-icon ${s.tone}`} aria-hidden="true">{s.icon}</div>
      <h1>{s.title}</h1>
      <p>{s.text}</p>

      <article className="ticket" aria-label="Your ticket">
        <div className="ticket-top" style={{ background: p.background }}>
          <span className="chip">{p.icon} {p.kind}</span>
          <h2>{booking.event_name}</h2>
          <p className="meta">📍 {booking.venue}</p>
        </div>
        <div className="perforation" aria-hidden="true" />
        <div className="ticket-body">
          <div><div className="k">Date</div><div className="v">{date.weekday}, {date.day} {date.month}</div></div>
          <div><div className="k">Time</div><div className="v">{date.time}</div></div>
          <div><div className="k">Seats</div><div className="v">{booking.seats.map((x) => `${x.row}${x.number}`).join(", ")}</div></div>
          <div><div className="k">Paid</div><div className="v">{rupees(booking.amount_paise)}</div></div>
          <div><div className="k">Name</div><div className="v">{booking.customer_name}</div></div>
          <div><div className="k">Email</div><div className="v" style={{ fontSize: 14, wordBreak: "break-all" }}>{booking.customer_email}</div></div>
          <div className="ticket-code">
            <div><div className="k">Booking code</div><div className="v">{code}</div></div>
            <span className="chip" style={{ background: booking.status === "paid" ? "#22c55e33" : "#f59e0b33" }}>
              {booking.status.replace("_", " ")}
            </span>
          </div>
        </div>
      </article>

      <div className="ticket-actions">
        {booking.status === "paid" && <button className="btn" onClick={() => window.print()}>🖨️ Print ticket</button>}
        <a href="#/" className="btn btn-primary">Browse more events</a>
      </div>
    </section>
  );
}
