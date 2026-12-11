import { useEffect, useState } from "react";
import EventList from "./components/EventList.jsx";
import EventPage from "./components/EventPage.jsx";
import BookingPage from "./components/BookingPage.jsx";

// Tiny hash router: #/  ·  #/events/1  ·  #/bookings/5
function useRoute() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return hash.replace(/^#/, "").split("/").filter(Boolean);
}

export default function App() {
  const [page, id] = useRoute();

  return (
    <div className="app">
      <header className="topbar">
        <a href="#/" className="brand">🎟️ SeatSync</a>
        <span className="tag">Live seat booking</span>
      </header>
      <main>
        {page === "events" && id ? <EventPage key={id} eventId={id} />
          : page === "bookings" && id ? <BookingPage bookingId={id} />
          : <EventList />}
      </main>
    </div>
  );
}
