import { useEffect, useState } from "react";
import { api, rupees } from "../api.js";
import { eventDate, poster } from "../ui.js";

export default function EventList() {
  const [events, setEvents] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    api("/events").then(setEvents).catch((e) => setError(e.message));
  }, []);

  return (
    <>
      <section className="hero">
        <p className="eyebrow">Live events near you</p>
        <h1>Pick your seat.<br />Watch it update live.</h1>
        <p>
          Every seat on the map updates in real time. When you choose one, it's held just for you
          while you check out, so nobody can take it mid-payment.
        </p>
      </section>

      {error && <p className="alert error">{error}</p>}

      <div className="event-grid">
        {!events && !error && [0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 340 }} />)}
        {events?.map((ev) => <EventCard key={ev.id} ev={ev} />)}
      </div>
    </>
  );
}

function EventCard({ ev }) {
  const p = poster(ev.id);
  const date = eventDate(ev.starts_at);
  const total = ev.total_seats ?? ev.seats_left;
  const pctLeft = total ? Math.round((ev.seats_left / total) * 100) : 0;
  const low = ev.seats_left > 0 && pctLeft <= 20;

  return (
    <a href={`#/events/${ev.id}`} className="event-card" aria-label={`${ev.name}, ${date.full}, ${ev.seats_left} seats left`}>
      <div className="poster" style={{ background: p.background }}>
        <span className="chip poster-kind">{p.kind}</span>
        <span className="date-badge"><span className="d">{date.day}</span><span className="m">{date.month}</span></span>
        <span className="poster-icon" aria-hidden="true">{p.icon}</span>
      </div>
      <div className="event-body">
        <h2>{ev.name}</h2>
        <p className="meta">{ev.venue}</p>
        <p className="meta">{date.weekday} · {date.time}</p>
        <div className="event-foot">
          <div className="price-from">
            <small>From</small>
            <strong>{rupees(ev.min_price_paise)}</strong>
          </div>
          <div className="avail">
            <span className={`avail-label ${low ? "low" : ""}`}>
              {ev.seats_left === 0 ? "Sold out" : low ? `Only ${ev.seats_left} left!` : `${ev.seats_left} of ${total} left`}
            </span>
            <div className="bar"><span style={{ width: `${pctLeft}%` }} /></div>
          </div>
        </div>
      </div>
    </a>
  );
}
