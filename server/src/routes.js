import express from "express";
import { config } from "./config.js";
import { AppError } from "./errors.js";
import { payments } from "./payments/index.js";
import { publicSeat } from "./realtime.js";
import * as bookings from "./services/bookings.js";
import * as seats from "./services/seats.js";

export const api = express.Router();

// Each browser tab sends a random session id (no login yet). It identifies
// who holds which seats.
function sessionId(req) {
  const id = req.get("x-session-id");
  if (!id || id.length < 16 || id.length > 100) {
    throw new AppError(401, "Missing or invalid session id");
  }
  return id;
}

api.get("/config", (req, res) => {
  res.json({ paymentProvider: payments.name, holdMinutes: config.holdMinutes, maxSeats: config.maxSeatsPerBooking });
});

api.get("/events", async (req, res) => {
  res.json(await seats.listEvents());
});

api.get("/events/:eventId", async (req, res) => {
  const event = await seats.getEvent(req.params.eventId);
  const rows = await seats.listSeats(event.id);
  res.json({ event, seats: rows.map(publicSeat) });
});

api.post("/events/:eventId/holds", async (req, res) => {
  const held = await seats.holdSeats({
    eventId: Number(req.params.eventId),
    sessionId: sessionId(req),
    seatIds: req.body?.seatIds,
  });
  res.json({ seats: held.map(publicSeat) });
});

api.delete("/events/:eventId/holds", async (req, res) => {
  const released = await seats.releaseSeats({
    eventId: Number(req.params.eventId),
    sessionId: sessionId(req),
    seatIds: req.body?.seatIds,
  });
  res.json({ released: released.length });
});

api.post("/events/:eventId/bookings", async (req, res) => {
  const result = await bookings.createBooking({
    eventId: Number(req.params.eventId),
    sessionId: sessionId(req),
    name: req.body?.name,
    email: req.body?.email,
  });
  res.status(201).json(result);
});

api.get("/bookings/:bookingId", async (req, res) => {
  res.json(await bookings.getBooking({ bookingId: Number(req.params.bookingId), sessionId: sessionId(req) }));
});

// The browser calls this right after checkout succeeds, for a fast result.
// The webhook below is the source of truth if the browser closes early.
api.post("/payments/verify", async (req, res) => {
  const { orderId, paymentId } = payments.verifyCheckout(req.body ?? {});
  const booking = await bookings.confirmPayment({ orderId, paymentId });
  res.json({ bookingId: booking.id, status: booking.status });
});

api.post("/payments/failed", async (req, res) => {
  await bookings.failPayment({ orderId: req.body?.orderId });
  res.json({ ok: true });
});

// Turns errors into JSON responses.
api.use((err, req, res, _next) => {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: err.message, ...err.details });
  }
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON" });
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong" });
});

// Webhooks need the raw, unparsed body to check the signature, so this
// router is mounted before express.json().
export const webhooks = express.Router();

webhooks.post("/payments/webhook", express.text({ type: "*/*" }), async (req, res) => {
  try {
    const result = await bookings.handleWebhook(req.body, req.headers);
    res.json({ ok: true, ...result });
  } catch (err) {
    const status = err instanceof AppError ? err.status : 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: err.message });
  }
});
