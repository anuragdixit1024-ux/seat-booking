import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { api, rupees, sessionHash } from "../api.js";
import { useToast } from "../toast.jsx";
import { eventDate, plural, poster, priceTiers } from "../ui.js";
import Checkout from "./Checkout.jsx";

// What a seat looks like to THIS viewer.
function viewStatus(seat, myHash, now) {
  if (seat.status === "sold") return "sold";
  if (seat.status === "held" && new Date(seat.holdExpiresAt).getTime() > now) {
    return seat.heldByHash === myHash ? "mine" : "held";
  }
  return "available";
}

const STATUS_LABEL = { available: "available", mine: "selected by you", held: "held by another customer", sold: "sold" };
const SEAT_SYMBOL = { mine: "✓", sold: "✕" }; // shapes, so status isn't shown by colour alone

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
  const [loadError, setLoadError] = useState(null);
  const [busySeat, setBusySeat] = useState(null);
  const [connected, setConnected] = useState(false);
  const [flash, setFlash] = useState(new Set());
  const [holdMinutes, setHoldMinutes] = useState(10);
  const now = useNow();
  const toast = useToast();
  const myHashRef = useRef(null);
  const mySeatIdsRef = useRef(new Set());
  const checkoutRef = useRef(null);

  const mergeSeats = useCallback((updates) => {
    setSeats((prev) => {
      const next = new Map(prev);
      for (const s of updates) next.set(s.id, s);
      return next;
    });
  }, []);

  useEffect(() => {
    sessionHash().then((h) => { myHashRef.current = h; setMyHash(h); });
    api("/config").then((c) => setHoldMinutes(c.holdMinutes)).catch(() => {});

    const load = () =>
      api(`/events/${eventId}`)
        .then(({ event, seats }) => {
          setEvent(event);
          setSeats(new Map(seats.map((s) => [s.id, s])));
        })
        .catch((e) => setLoadError(e.message));

    const socket = io();
    socket.on("connect", () => {
      setConnected(true);
      socket.emit("event:join", eventId);
      load(); // reload on (re)connect so we never miss changes
    });
    socket.on("disconnect", () => setConnected(false));
    socket.on("seats:update", (updates) => {
      mergeSeats(updates);
      setFlash(new Set(updates.map((s) => s.id)));
      setTimeout(() => setFlash(new Set()), 800);

      // Tell the viewer about other people's activity. It makes "live" visible.
      // Sold seats no longer carry a holder, so skip the ones we just held ourselves.
      const others = updates.filter((s) => s.heldByHash !== myHashRef.current && !mySeatIdsRef.current.has(s.id));
      const sold = others.filter((s) => s.status === "sold").length;
      if (sold) toast(`🎉 Someone just booked ${plural(sold, "seat")}`);
    });

    return () => {
      socket.emit("event:leave", eventId);
      socket.disconnect();
    };
  }, [eventId, mergeSeats, toast]);

  const allSeats = useMemo(() => [...seats.values()], [seats]);
  const tiers = useMemo(() => priceTiers(allSeats), [allSeats]);

  const rows = useMemo(() => {
    const byRow = Map.groupBy(allSeats, (s) => s.row);
    for (const list of byRow.values()) list.sort((a, b) => a.number - b.number);
    return [...byRow.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [allSeats]);

  const mine = allSeats.filter((s) => viewStatus(s, myHash, now) === "mine")
    .sort((a, b) => a.row.localeCompare(b.row) || a.number - b.number);
  mySeatIdsRef.current = new Set(mine.map((s) => s.id));
  const total = mine.reduce((sum, s) => sum + s.pricePaise, 0);
  const expiresAt = mine.length ? Math.min(...mine.map((s) => new Date(s.holdExpiresAt).getTime())) : null;
  const available = allSeats.filter((s) => viewStatus(s, myHash, now) === "available").length;

  async function toggleSeat(seat) {
    const status = viewStatus(seat, myHash, now);
    if (status === "sold" || status === "held" || busySeat) return;
    setBusySeat(seat.id);
    try {
      if (status === "mine") {
        await api(`/events/${eventId}/holds`, { method: "DELETE", body: { seatIds: [seat.id] } });
        mergeSeats([{ ...seat, status: "available", heldByHash: null, holdExpiresAt: null }]);
      } else {
        const { seats: held } = await api(`/events/${eventId}/holds`, { method: "POST", body: { seatIds: [seat.id] } });
        mergeSeats(held);
      }
    } catch (e) {
      toast(e.status === 409 ? `Seat ${seat.row}${seat.number} was just taken. Try another one.` : e.message, "error");
    } finally {
      setBusySeat(null);
    }
  }

  if (loadError) return <p className="alert error" style={{ marginTop: 32 }}>{loadError}</p>;
  if (!event) return <div className="skeleton" style={{ height: 480, marginTop: 32 }} />;

  const p = poster(event.id);
  const date = eventDate(event.starts_at);
  const step = mine.length ? 2 : 1;
  const half = Math.ceil((rows[0]?.[1].length ?? 0) / 2); // aisle position

  return (
    <div className={mine.length ? "has-mobile-bar" : ""}>
      <a href="#/" className="back">← All events</a>

      <header className="event-hero" style={{ background: p.background }}>
        <div>
          <span className="chip">{p.kind}</span>
          <h1>{event.name}</h1>
          <div className="meta">
            <span>📍 {event.venue}</span>
            <span>🗓️ {date.full}</span>
          </div>
        </div>
        <span className="chip">
          <span className={`dot ${connected ? "" : "off"}`} />
          {connected ? `${available} seats available · live` : "Reconnecting…"}
        </span>
        <span className="big-icon" aria-hidden="true">{p.icon}</span>
      </header>

      <ol className="steps" aria-label="Booking progress">
        <li className={`step ${step === 1 ? "active" : "done"}`}><span>{step > 1 ? "✓" : 1}</span>Choose seats</li>
        <li className={`step ${step === 2 ? "active" : ""}`}><span>2</span>Your details</li>
        <li className="step"><span>3</span>Pay & get tickets</li>
      </ol>

      <div className="layout">
        <section className="panel seat-map" aria-label="Seat map">
          <div className="map-head">
            <h3>Select your seats</h3>
            <div className="tiers">
              {[...tiers].map(([price, t]) => (
                <span key={price} className="tier"><i style={{ background: t.color }} />{t.name} <b>{rupees(price)}</b></span>
              ))}
            </div>
          </div>

          <div className="stage-wrap"><div className="stage">STAGE</div></div>

          <div className="seats-scroll">
            <div className="seat-grid">
              {rows.map(([row, list]) => (
                <div key={row} className="seat-row">
                  <span className="row-label">{row}</span>
                  {list.map((s, i) => {
                    const st = viewStatus(s, myHash, now);
                    const tier = tiers.get(s.pricePaise);
                    return (
                      <span key={s.id} style={{ display: "contents" }}>
                        {i === half && <span className="aisle" aria-hidden="true" />}
                        <button
                          className={`seat ${st} ${flash.has(s.id) ? "flash" : ""} ${busySeat === s.id ? "busy" : ""}`}
                          style={{ "--tier": tier?.color }}
                          disabled={st === "sold" || st === "held"}
                          aria-pressed={st === "mine"}
                          aria-label={`Row ${s.row} seat ${s.number}, ${tier?.name} ${rupees(s.pricePaise)}, ${STATUS_LABEL[st]}`}
                          title={`${s.row}${s.number} · ${tier?.name} · ${rupees(s.pricePaise)}`}
                          onClick={() => toggleSeat(s)}
                        >
                          {SEAT_SYMBOL[st] ?? s.number}
                        </button>
                      </span>
                    );
                  })}
                  <span className="row-label">{row}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="legend">
            <span><i className="seat" /> Available</span>
            <span><i className="seat mine">✓</i> Your seats</span>
            <span><i className="seat held" /> Held by others</span>
            <span><i className="seat sold">✕</i> Sold</span>
          </div>
        </section>

        <aside className="panel summary" ref={checkoutRef} aria-label="Booking summary">
          <div className="summary-head">
            <h2>Your seats</h2>
            <span className="count-badge">{mine.length} / 6</span>
          </div>

          {mine.length === 0 ? (
            <div className="empty">
              <div className="emoji" aria-hidden="true">💺</div>
              <p>Tap any open seat on the map. It's held for you for <b>{holdMinutes} minutes</b> while you check out.</p>
            </div>
          ) : (
            <>
              <ul className="picked">
                {mine.map((s) => (
                  <li key={s.id}>
                    <span className="seat-code">{s.row}{s.number}</span>
                    <span className="info">{tiers.get(s.pricePaise)?.name}<br /><small>Row {s.row} · Seat {s.number}</small></span>
                    <span className="price">{rupees(s.pricePaise)}</span>
                    <button className="remove" onClick={() => toggleSeat(s)} aria-label={`Remove seat ${s.row}${s.number}`}>✕</button>
                  </li>
                ))}
              </ul>
              <div className="totals"><span className="muted">Total</span><strong>{rupees(total)}</strong></div>
              <HoldTimer until={expiresAt} now={now} minutes={holdMinutes} />
              <Checkout eventId={eventId} amountPaise={total} />
            </>
          )}
          <p className="subtle" style={{ textAlign: "center" }}>💡 Open this page in two windows to watch seats change live.</p>
        </aside>
      </div>

      {mine.length > 0 && (
        <div className="mobile-bar">
          <div>
            <small>{plural(mine.length, "seat")} · {formatLeft(expiresAt - now)} left</small>
            <strong>{rupees(total)}</strong>
          </div>
          <button className="btn btn-primary" onClick={() => checkoutRef.current?.scrollIntoView({ behavior: "smooth" })}>
            Continue →
          </button>
        </div>
      )}
    </div>
  );
}

const formatLeft = (ms) => {
  const t = Math.max(0, ms);
  return `${Math.floor(t / 60000)}:${String(Math.floor((t % 60000) / 1000)).padStart(2, "0")}`;
};

function HoldTimer({ until, now, minutes }) {
  const ms = Math.max(0, until - now);
  const pct = Math.min(100, (ms / (minutes * 60000)) * 100);
  return (
    <div className={`timer ${ms < 60000 ? "urgent" : ""}`} role="timer" aria-label={`Seats held for ${formatLeft(ms)}`}>
      <div className="timer-row"><span>⏱ Seats held for you</span><b>{formatLeft(ms)}</b></div>
      <div className="bar"><span style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
