// Socket.IO: each event has a "room"; everyone viewing that event's seat map joins it
// and receives seat changes the moment they happen.
import crypto from "node:crypto";
import { Server } from "socket.io";

let io;

export function initRealtime(httpServer) {
  io = new Server(httpServer, { cors: { origin: true } });

  io.on("connection", (socket) => {
    socket.on("event:join", (eventId) => socket.join(room(eventId)));
    socket.on("event:leave", (eventId) => socket.leave(room(eventId)));
  });

  return io;
}

const room = (eventId) => `event:${eventId}`;

// Sends changed seats to everyone viewing the event.
export function broadcastSeats(eventId, seats) {
  if (!io || seats.length === 0) return;
  io.to(room(eventId)).emit("seats:update", seats.map(publicSeat));
}

// The shape of a seat that clients see. Never expose another user's session id.
export function publicSeat(s) {
  return {
    id: s.id,
    row: s.row_label,
    number: s.seat_number,
    pricePaise: s.price_paise,
    status: s.status,
    holdExpiresAt: s.hold_expires_at,
    heldByHash: s.held_by ? hashSession(s.held_by) : null,
  };
}

// A short, non-reversible tag so a browser can recognise its own holds
// without learning anyone else's session id.
export function hashSession(sessionId) {
  return crypto.createHash("sha256").update(sessionId).digest("hex").slice(0, 12);
}
