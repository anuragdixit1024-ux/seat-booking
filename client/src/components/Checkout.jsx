import { useState } from "react";
import { api, rupees } from "../api.js";

// Loads Razorpay's checkout script once, only when needed.
let razorpayScript;
function loadRazorpay() {
  razorpayScript ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = resolve;
    s.onerror = () => reject(new Error("Could not load Razorpay checkout"));
    document.body.appendChild(s);
  });
  return razorpayScript;
}

export default function Checkout({ eventId, amountPaise }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [mockOrder, setMockOrder] = useState(null);

  const goToBooking = (bookingId) => { window.location.hash = `#/bookings/${bookingId}`; };

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const booking = await api(`/events/${eventId}/bookings`, { method: "POST", body: { name, email } });
      if (booking.provider === "razorpay") await payWithRazorpay(booking);
      else setMockOrder(booking);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function payWithRazorpay(booking) {
    await loadRazorpay();
    const { checkout } = booking;
    const rzp = new window.Razorpay({
      key: checkout.keyId,
      order_id: checkout.orderId,
      amount: checkout.amountPaise,
      currency: checkout.currency,
      name: "SeatSync",
      description: "Event tickets",
      prefill: { name: checkout.name, email: checkout.email },
      theme: { color: "#8b5cf6" },
      handler: async (response) => {
        try {
          await api("/payments/verify", { method: "POST", body: response });
          goToBooking(booking.bookingId);
        } catch (err) {
          setError(err.message);
        }
      },
    });
    rzp.on("payment.failed", () => {
      api("/payments/failed", { method: "POST", body: { orderId: checkout.orderId } }).catch(() => {});
      setError("Payment didn't go through. Your seats are still held, so you can try again.");
    });
    rzp.open();
  }

  // Mock checkout: pretends to be the payment provider.
  async function finishMock(outcome) {
    const { checkout, bookingId } = mockOrder;
    setBusy(true);
    try {
      const paymentId = `mock_pay_${crypto.randomUUID()}`;
      // 1) The "provider" sends its webhook (server-to-server in real life).
      await fetch("/api/payments/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId: crypto.randomUUID(), orderId: checkout.orderId, paymentId, outcome }),
      });
      if (outcome === "paid") {
        // 2) The browser also confirms. Both paths are safe to run together.
        await api("/payments/verify", { method: "POST", body: { orderId: checkout.orderId, paymentId } });
        goToBooking(bookingId);
      } else {
        setError("Payment didn't go through. Your seats are still held, so you can try again.");
        setMockOrder(null);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form className="checkout" onSubmit={submit}>
        <div className="field">
          <label htmlFor="name">Full name</label>
          <input id="name" autoComplete="name" placeholder="As on your ID" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="email" placeholder="Tickets are sent here" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        {error && <p className="alert error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? "Securing your seats…" : `Pay ${rupees(amountPaise)}`}
        </button>
        <p className="secure">🔒 Secure checkout · Test mode, no real charge</p>
      </form>

      {mockOrder && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="mock-title">
          <div className="modal">
            <span className="badge">TEST MODE</span>
            <p className="muted" id="mock-title">Mock payment gateway</p>
            <p className="amount">{rupees(mockOrder.amountPaise)}</p>
            <p className="subtle">No real money moves. Choose what the "bank" should do.</p>
            <div className="modal-actions">
              <button className="btn btn-primary btn-block" disabled={busy} onClick={() => finishMock("paid")} autoFocus>
                ✓ Simulate successful payment
              </button>
              <button className="btn btn-block" disabled={busy} onClick={() => finishMock("failed")}>
                Simulate failed payment
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
