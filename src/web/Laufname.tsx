/**
 * Tickets 337 und 516: der Text eines Namens in der Seitenleiste. Nur dieser Teil läuft beim Darüberfahren, sein Rahmen
 * und die Zeile stehen still. Siehe `laufschrift.ts`.
 */
export function Laufname(props: { children: string }) {
  return <span className="lauf">{props.children}</span>;
}
