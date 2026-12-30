/** Der Cookie, der im Browser-Test die Person wählt, siehe `browser/server.ts`. Turned selbst setzt und liest keinen. */
export const PERSON_COOKIE = "turned_test_person";

export function personCookie(personId: string): string {
  return `${PERSON_COOKIE}=${personId}`;
}

/** Die Person aus dem Kopf `cookie`, null ohne. */
export function personAus(cookie: string): string | null {
  const paar = cookie.split("; ").find((c) => c.startsWith(`${PERSON_COOKIE}=`));
  return paar?.slice(PERSON_COOKIE.length + 1) ?? null;
}
