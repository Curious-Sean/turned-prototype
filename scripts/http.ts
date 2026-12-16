/** Liest die Cookies aus einer Antwort, so wie der Browser sie bei der nächsten Anfrage mitschickt. */
export function cookieAus(antwort: Response): string {
  return antwort.headers
    .getSetCookie()
    .map((c) => c.split(";")[0] ?? "")
    .join("; ");
}
