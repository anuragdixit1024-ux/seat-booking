// Shared display helpers used across pages.

// Each event gets a distinct poster look, picked from its id.
const POSTERS = [
  { from: "#7c3aed", via: "#db2777", to: "#f97316", icon: "🎸", kind: "Concert" },
  { from: "#0ea5e9", via: "#6366f1", to: "#a855f7", icon: "🎤", kind: "Comedy" },
  { from: "#10b981", via: "#0ea5e9", to: "#6366f1", icon: "🎭", kind: "Theatre" },
  { from: "#f43f5e", via: "#f59e0b", to: "#fde047", icon: "🎷", kind: "Jazz" },
];

export function poster(eventId) {
  const p = POSTERS[(Number(eventId) - 1) % POSTERS.length];
  return { ...p, background: `linear-gradient(135deg, ${p.from}, ${p.via} 55%, ${p.to})` };
}

const TIER_NAMES = ["Premium", "Gold", "Standard", "Saver"];
const TIER_COLORS = ["#f472b6", "#fbbf24", "#60a5fa", "#a3e635"];

// Groups an event's distinct prices into named tiers, most expensive first.
export function priceTiers(seats) {
  const prices = [...new Set(seats.map((s) => s.pricePaise))].sort((a, b) => b - a);
  return new Map(
    prices.map((p, i) => [p, { name: TIER_NAMES[i] ?? `Tier ${i + 1}`, color: TIER_COLORS[i % TIER_COLORS.length] }]),
  );
}

export function eventDate(iso) {
  const d = new Date(iso);
  return {
    day: d.toLocaleDateString("en-IN", { day: "2-digit" }),
    month: d.toLocaleDateString("en-IN", { month: "short" }).toUpperCase(),
    weekday: d.toLocaleDateString("en-IN", { weekday: "short" }),
    time: d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }),
    full: d.toLocaleString("en-IN", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }),
  };
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
