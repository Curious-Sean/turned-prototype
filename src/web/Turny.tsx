/** Turny als Figur, Form und Farben aus dem Mockup. `ruhig`: mit geschlossenen Augen, für die Atemübung (Ticket 474). */
export function Turny({ hoehe = 90, ruhig = false }: { hoehe?: number; ruhig?: boolean }) {
  return (
    <svg width={(hoehe * 120) / 182} height={hoehe} viewBox="0 0 120 182" aria-hidden="true">
      <path d="M0 0 H120 A60 60 0 0 1 0 0 Z" fill="#00A676" />
      {ruhig ? (
        <path d="M38 21 Q44 27 50 21 M70 21 Q76 27 82 21" fill="none" stroke="#0F2E27" strokeWidth="3.2" strokeLinecap="round" />
      ) : (
        <>
          <circle cx="44" cy="22" r="5.5" fill="#0F2E27" />
          <circle cx="76" cy="22" r="5.5" fill="#0F2E27" />
          <circle cx="46" cy="20" r="1.8" fill="#fff" />
          <circle cx="78" cy="20" r="1.8" fill="#fff" />
        </>
      )}
      <circle cx="32" cy="32" r="5" fill="#F4A6A0" opacity=".7" />
      <circle cx="88" cy="32" r="5" fill="#F4A6A0" opacity=".7" />
      <path d="M53 34 Q60 41 67 34" fill="none" stroke="#0F2E27" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M0 120 A60 60 0 0 1 120 120 Z" fill="#00A676" />
      <path d="M0 182 A60 60 0 0 1 120 182 Z" fill="#00A676" />
    </svg>
  );
}
