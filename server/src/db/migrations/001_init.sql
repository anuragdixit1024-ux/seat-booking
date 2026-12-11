-- Events people can book seats for.
CREATE TABLE events (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  venue       TEXT NOT NULL,
  starts_at   TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A booking groups the seats one customer pays for together.
CREATE TABLE bookings (
  id                   SERIAL PRIMARY KEY,
  event_id             INT NOT NULL REFERENCES events(id),
  session_id           TEXT NOT NULL,
  customer_name        TEXT NOT NULL,
  customer_email       TEXT NOT NULL,
  amount_paise         INT NOT NULL CHECK (amount_paise > 0),
  status               TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending', 'paid', 'failed', 'expired', 'needs_refund')),
  provider             TEXT NOT NULL,
  provider_order_id    TEXT UNIQUE,
  provider_payment_id  TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at              TIMESTAMPTZ
);

-- Every seat of every event, with its live state.
--   available: anyone can pick it
--   held:      reserved for one session until hold_expires_at, while they pay
--   sold:      paid for, belongs to booking_id
CREATE TABLE seats (
  id               SERIAL PRIMARY KEY,
  event_id         INT NOT NULL REFERENCES events(id),
  row_label        TEXT NOT NULL,
  seat_number      INT NOT NULL,
  price_paise      INT NOT NULL CHECK (price_paise > 0),
  status           TEXT NOT NULL DEFAULT 'available'
                   CHECK (status IN ('available', 'held', 'sold')),
  held_by          TEXT,
  hold_expires_at  TIMESTAMPTZ,
  booking_id       INT REFERENCES bookings(id),
  UNIQUE (event_id, row_label, seat_number),
  CHECK (status <> 'held' OR (held_by IS NOT NULL AND hold_expires_at IS NOT NULL)),
  CHECK (status <> 'sold' OR booking_id IS NOT NULL)
);

CREATE INDEX seats_event_idx ON seats (event_id);
CREATE INDEX seats_expiring_idx ON seats (hold_expires_at) WHERE status = 'held';

-- Which seats a booking covers.
CREATE TABLE booking_seats (
  booking_id  INT NOT NULL REFERENCES bookings(id),
  seat_id     INT NOT NULL REFERENCES seats(id),
  PRIMARY KEY (booking_id, seat_id)
);

-- Every payment notification we have processed. The unique key makes
-- webhook handling idempotent: a retried webhook is recognised and skipped.
CREATE TABLE payment_events (
  id                 SERIAL PRIMARY KEY,
  provider           TEXT NOT NULL,
  provider_event_id  TEXT NOT NULL,
  event_type         TEXT NOT NULL,
  payload            JSONB NOT NULL,
  received_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_event_id)
);
