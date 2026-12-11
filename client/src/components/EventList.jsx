import { useEffect, useState } from "react";
import { api, rupees } from "../api.js";

export default function EventList() {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api("/events").then(setEvents).catch((e) => setError(e.message));
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!events) return <p className="muted">Loading events…</p>;

  return (
    <section>
      <h1>Upcoming events</h1>
      <div className="event-grid">
        {events.map((ev) => (
          <a key={ev.id} href={`#/events/${ev.id}`} className="event-card">
            <h2>{ev.name}</h2>
            <p className="muted">{ev.venue}</p>
            <p>{new Date(ev.starts_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>
            <div className="event-meta">
              <span>From {rupees(ev.min_price_paise)}</span>
              <span className={ev.seats_left < 10 ? "warn" : ""}>{ev.seats_left} seats left</span>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}
