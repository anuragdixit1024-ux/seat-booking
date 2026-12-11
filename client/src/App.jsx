import { useEffect, useState } from "react";
import EventList from "./components/EventList.jsx";
import EventPage from "./components/EventPage.jsx";
import BookingPage from "./components/BookingPage.jsx";
import { ToastProvider } from "./toast.jsx";

// Tiny hash router: #/  ·  #/events/1  ·  #/bookings/5
function useRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => {
      setHash(window.location.hash);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return hash.replace(/^#/, "").split("/").filter(Boolean);
}

export default function App() {
  const [page, id] = useRoute();

  return (
    <ToastProvider>
      <div className="glow" aria-hidden="true" />
      <header className="topbar">
        <div className="container topbar-inner">
          <a href="#/" className="brand">
            <span className="brand-mark" aria-hidden="true">◆</span> SeatSync
          </a>
          <span className="pill live-pill"><span className="dot" /> Live seat availability</span>
        </div>
      </header>
      <main className="container">
        {page === "events" && id ? <EventPage key={id} eventId={id} />
          : page === "bookings" && id ? <BookingPage bookingId={id} />
          : <EventList />}
      </main>
      <footer className="container footer">
        Built with React, Node.js, Socket.IO & PostgreSQL · Payments in test mode
      </footer>
    </ToastProvider>
  );
}
