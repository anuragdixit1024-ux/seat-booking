import { useCallback, useEffect, useMemo, useState } from "react";
import { io } from "socket.io-client";
import { api, rupees, sessionHash } from "../api.js";
import Checkout from "./Checkout.jsx";

// What a seat looks like to THIS viewer.
function viewStatus(seat, myHash, now) {
  if (seat.status === "sold") return "sold";
  if (seat.status === "held" && new Date(seat.holdExpiresAt).getTime() > now) {
    return seat.heldByHash === myHash ? "mine" : "held";
  }
  return "available";
}

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export default function EventPage({ eventId }) {
  const [event, setEvent] = useState(null);
  const [seats, setSeats] = useState(new Map());
  const [myHash, setMyHash] = useState(null);
  const [message, setMessage] = useState(null);
  const [busySeat, setBusySeat] = useState(null);
  const [connected, setConnected] = useState(false);
  const [flash, setFlash] = useState(new Set());
  const now = useNow();

  const mergeSeats = useCallback((updates) => {
    setSeats((prev) => {
      const next = new Map(prev);
      for (const s of updates) next.set(s.id, s);
      return next;
    });
  }, []);

  // Load the seat map, then listen for live changes.
  useEffect(() => {
    sessionHash().then(setMyHash);

    const load = () =>
      api(`/events/${eventId}`)
        .then(({ event, seats }) => {
          setEvent(event);
          setSeats(new Map(seats.map((s) => [s.id, s])));
        })
        .catch((e) => setMessage({ type: "error", text: e.message }));

    const socket = io();
    socket.on("connect", () => {
      setConnected(true);
      socket.emit("event:join", eventId);
      load(); // reload on (re)connect so we never miss changes
    });
    socket.on("disconnect", () => setConnected(false));
    socket.on("seats:update", (updates) => {
      mergeSeats(updates);
      // Briefly highlight seats that changed, to make live updates visible.
      setFlash(new Set(updates.map((s) => s.id)));
      setTimeout(() => setFlash(new Set()), 700);
    });

    return () => {
      socket.emit("event:leave", eventId);
      socket.disconnect();
    };
  }, [eventId, mergeSeats]);

  const rows = useMemo(() => {
    const byRow = new Map();
    for (const s of seats.values()) {
      if (!byRow.has(s.row)) byRow.set(s.row, []);
      byRow.get(s.row).push(s);
    }
    for (const list of byRow.values()) list.sort((a, b) => a.number - b.number);
    return [...byRow.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [seats]);

  const mine = [...seats.values()].filter((s) => viewStatus(s, myHash, now) === "mine");
  const total = mine.reduce((sum, s) => sum + s.pricePaise, 0);
  const expiresAt = mine.length ? Math.min(...mine.map((s) => new Date(s.holdExpiresAt).getTime())) : null;

  async function toggleSeat(seat) {
    const status = viewStatus(seat, myHash, now);
    if (status === "sold" || status === "held" || busySeat) return;
    setBusySeat(seat.id);
    setMessage(null);
    try {
      if (status === "mine") {
        await api(`/events/${eventId}/holds`, { method: "DELETE", body: { seatIds: [seat.id] } });
        mergeSeats([{ ...seat, status: "available", heldByHash: null, holdExpiresAt: null }]);
      } else {
        const { seats: held } = await api(`/events/${eventId}/holds`, { method: "POST", body: { seatIds: [seat.id] } });
        mergeSeats(held);
      }
    } catch (e) {
      setMessage({ type: "error", text: e.message });
    } finally {
      setBusySeat(null);
    }
  }

  if (!event) return <p className="muted">{message?.text ?? "Loading seats…"}</p>;

  return (
    <section className="event-page">
      <a href="#/" className="back">← All events</a>
      <h1>{event.name}</h1>
      <p className="muted">
        {event.venue} · {new Date(event.starts_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
        <span className={`live ${connected ? "on" : ""}`}>{connected ? "● Live" : "○ Reconnecting…"}</span>
      </p>

      <div className="layout">
        <div className="seat-map">
          <div className="stage">STAGE</div>
          {rows.map(([row, list]) => (
            <div key={row} className="seat-row">
              <span className="row-label">{row}</span>
              {list.map((s) => {
                const st = viewStatus(s, myHash, now);
                return (
                  <button
                    key={s.id}
                    className={`seat ${st} ${flash.has(s.id) ? "flash" : ""}`}
                    disabled={st === "sold" || st === "held" || busySeat === s.id}
                    title={`${s.row}${s.number} · ${rupees(s.pricePaise)} · ${st}`}
                    onClick={() => toggleSeat(s)}
                  >
                    {s.number}
                  </button>
                );
              })}
            </div>
          ))}
          <div className="legend">
            <span><i className="seat available" /> Available</span>
            <span><i className="seat mine" /> Your hold</span>
            <span><i className="seat held" /> Held by someone</span>
            <span><i className="seat sold" /> Sold</span>
          </div>
        </div>

        <aside className="summary">
          <h2>Your seats</h2>
          {mine.length === 0 ? (
            <p className="muted">Click seats on the map to hold them.</p>
          ) : (
            <>
              <ul className="picked">
                {mine.map((s) => (
                  <li key={s.id}><span>{s.row}{s.number}</span><span>{rupees(s.pricePaise)}</span></li>
                ))}
              </ul>
              <p className="total"><span>Total</span><span>{rupees(total)}</span></p>
              <Countdown until={expiresAt} now={now} />
              <Checkout eventId={eventId} amountPaise={total} />
            </>
          )}
          {message && <p className={message.type}>{message.text}</p>}
          <p className="hint">Tip: open this page in a second window to watch seats update live.</p>
        </aside>
      </div>
    </section>
  );
}

function Countdown({ until, now }) {
  const ms = Math.max(0, until - now);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return (
    <p className={`countdown ${ms < 60000 ? "urgent" : ""}`}>
      Seats held for {m}:{String(s).padStart(2, "0")}
    </p>
  );
}
