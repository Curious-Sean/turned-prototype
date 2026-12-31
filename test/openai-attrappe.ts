import { createHash, randomUUID } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { z } from "zod";

// Ticket 584: die Server von OpenAI für "Sign in with ChatGPT", nachgestellt nach
// developers.openai.com/siwc/token-sharing-open-source (abgerufen am 27.12.2026). Kein Aufruf verlässt den Test.

const { publicKey, privateKey } = await generateKeyPair("RS256");
const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };

export const VOLL = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";

const anfrageSchema = z.looseObject({
  model: z.string(),
  input: z.array(z.looseObject({ type: z.string().optional(), role: z.string().optional() })),
  tools: z.array(z.looseObject({ type: z.string(), name: z.string().optional(), tools: z.array(z.looseObject({ name: z.string() })).optional() })).optional(),
  tool_choice: z.unknown().optional(),
  text: z.looseObject({ format: z.looseObject({ type: z.string() }).optional() }).optional(),
});
export type Anfrage = z.infer<typeof anfrageSchema>;

const sse = (ereignisse: object[]) =>
  new Response(ereignisse.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
const anfang = (model: string) => ({ type: "response.created", response: { id: "r1", created_at: 1, model } });
const ende = (model: string) => ({ type: "response.completed", response: { id: "r1", created_at: 1, model, usage: { input_tokens: 10, output_tokens: 2 } } });

export function textAntwort(model: string, text: string, fertig = true): Response {
  const item = { type: "message", id: "m1" };
  return sse([
    anfang(model),
    { type: "response.output_item.added", output_index: 0, item },
    { type: "response.output_text.delta", item_id: "m1", delta: text },
    { type: "response.output_item.done", output_index: 0, item },
    ...(fertig ? [ende(model)] : []),
  ]);
}

export function werkzeugAntwort(model: string, name: string, eingabe: object): Response {
  const item = { type: "function_call", id: "f1", call_id: "c1", name, namespace: "turned", arguments: JSON.stringify(eingabe) };
  return sse([
    anfang(model),
    { type: "response.output_item.added", output_index: 0, item: { ...item, arguments: "" } },
    { type: "response.function_call_arguments.delta", item_id: "f1", output_index: 0, delta: item.arguments },
    { type: "response.output_item.done", output_index: 0, item: { ...item, status: "completed" } },
    ende(model),
  ]);
}

/** Das Modell sucht so oft im Web, wie `mal` sagt (Ticket 708). */
export function websuchen(model: string, mal: number): Response {
  const suchen = Array.from({ length: mal }, (_, i) => {
    const item = { type: "web_search_call", id: `ws${String(i)}`, status: "completed" };
    return [
      { type: "response.output_item.added", output_index: i, item: { ...item, status: "in_progress" } },
      { type: "response.output_item.done", output_index: i, item: { ...item, action: { type: "search", query: "digoxin" } } },
    ];
  });
  return sse([anfang(model), ...suchen.flat(), ende(model)]);
}

export const ablehnung = (status: number, code: string, message: string) => Response.json({ error: { message, type: "invalid_request_error", param: null, code } }, { status });

/** Im strikten Modus verlangt OpenAI jedes Feld unter `required`, sonst HTTP 400 (Ticket 747). */
function felderFehlen(schema: unknown): boolean {
  if (typeof schema !== "object" || schema === null) return false;
  const { properties, required } = schema as { properties?: object; required?: string[] };
  if (properties && Object.keys(properties).some((feld) => !required?.includes(feld))) return true;
  return Object.values(schema).some(felderFehlen);
}

/** Antwortet auf den Selbsttest, wie es ein Modell täte, das alles kann. */
export function kannAlles(a: Anfrage): Response {
  const inhalt = JSON.stringify(a.input);
  if (a.input.some((e) => e.type === "function_call_output")) return textAntwort(a.model, "Raum 204");
  if (a.tools && inhalt.includes("Anatomie")) return werkzeugAntwort(a.model, "raumnummer", { vorlesung: "Anatomie" });
  if (a.text?.format?.type === "json_schema") return textAntwort(a.model, '{"tage":7}');
  return textAntwort(a.model, inhalt.includes("input_image") ? "Rot" : "OK");
}

export class OpenAiAttrappe {
  konto = { sub: "konto-1", email: "a@beispiel.ch" };
  scope = VOLL;
  /** Ändert Angaben im ID-Token, etwa eine falsche `nonce`. */
  idToken: Record<string, unknown> = {};
  antworten: (a: Anfrage) => Response | Promise<Response> = kannAlles;
  /** Ersetzt die Antwort auf das Erneuern. */
  erneuern: (() => Response) | null = null;
  /** OpenAI nimmt den Code nicht an, wie bei einem Gratiskonto. */
  tauschScheitert = false;
  widerrufScheitert = false;
  /** Läuft, bevor OpenAI einen Code gegen Token tauscht. */
  vorTausch: (() => Promise<void>) | null = null;
  /** Jedes ausgegebene Geheimnis. Keines darf in einer Antwort oder im Protokoll stehen. */
  readonly geheimnisse: string[] = [];
  readonly anfragen: Anfrage[] = [];
  readonly widerrufen: string[] = [];
  erneuert = 0;
  /** Das einzige gültige Token je Art. Jedes Erneuern macht das alte Erneuerungstoken wertlos. */
  zugriff = "";
  private erneuerung = "";
  private readonly codes = new Map<string, { challenge: string; nonce: string; redirect: string; clientId: string }>();

  /** Die Person stimmt auf der Seite von OpenAI zu. Gibt den Pfad des Rücksprungs mit Abfrage zurück. */
  zustimmen(adresse: string, clientId?: string): string {
    const a = new URL(adresse).searchParams;
    const gesendet = a.get("client_id") ?? "";
    const vergeben = clientId ?? (gesendet === "dynamic_agent_client" ? `oaiapp_${randomUUID()}` : gesendet);
    const code = this.geheim("code");
    this.codes.set(code, { challenge: a.get("code_challenge") ?? "", nonce: a.get("nonce") ?? "", redirect: a.get("redirect_uri") ?? "", clientId: vergeben });
    const ziel = new URL(a.get("redirect_uri") ?? "");
    ziel.search = new URLSearchParams({ code, state: a.get("state") ?? "", client_id: vergeben }).toString();
    return ziel.pathname + ziel.search;
  }

  private geheim(art: string): string {
    const wert = `${art}_${randomUUID()}`;
    this.geheimnisse.push(wert);
    return wert;
  }

  private neueToken() {
    this.zugriff = this.geheim("zugriff");
    this.erneuerung = this.geheim("erneuerung");
    return { access_token: this.zugriff, refresh_token: this.erneuerung, token_type: "Bearer", expires_in: 3600, scope: this.scope };
  }

  readonly fetch: typeof globalThis.fetch = async (eingabe, init) => {
    const adresse = eingabe instanceof Request ? eingabe.url : String(eingabe);
    init?.signal?.throwIfAborted();
    const koerper = typeof init?.body === "string" ? init.body : "";
    const felder = new URLSearchParams(koerper);
    switch (adresse) {
      case "https://auth.openai.com/.well-known/jwks.json":
        return Response.json({ keys: [jwk] });
      case "https://auth.openai.com/.well-known/openid-configuration":
        return Response.json({ revocation_endpoint: "https://auth.openai.com/widerruf" });
      case "https://auth.openai.com/widerruf":
        if (this.widerrufScheitert) return new Response(null, { status: 503 });
        this.widerrufen.push(felder.get("token") ?? "");
        return new Response(null);
      case "https://auth.openai.com/api/accounts/oauth/token":
        return felder.get("grant_type") === "refresh_token" ? this.erneuernLassen(felder) : this.tauschen(felder);
      default:
        return this.api(adresse, init, koerper);
    }
  };

  private async tauschen(f: URLSearchParams): Promise<Response> {
    await this.vorTausch?.();
    const code = this.codes.get(f.get("code") ?? "");
    this.codes.delete(f.get("code") ?? "");
    const passt =
      code !== undefined &&
      code.clientId === f.get("client_id") &&
      code.redirect === f.get("redirect_uri") &&
      code.challenge === createHash("sha256").update(f.get("code_verifier") ?? "").digest("base64url");
    if (!passt || this.tauschScheitert) return Response.json({ error: "invalid_grant" }, { status: 400 });
    const jetzt = Math.floor(Date.now() / 1000);
    const id_token = await new SignJWT({ iss: "https://auth.openai.com", nonce: code.nonce, email: this.konto.email, ...this.idToken })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setAudience(code.clientId)
      .setSubject(this.konto.sub)
      .setIssuedAt(jetzt)
      .setExpirationTime(jetzt + 3600)
      .sign(privateKey);
    this.geheimnisse.push(id_token);
    return Response.json({ ...this.neueToken(), id_token });
  }

  private erneuernLassen(f: URLSearchParams): Response {
    if (this.erneuern) return this.erneuern();
    if (f.get("refresh_token") !== this.erneuerung) return Response.json({ error: "refresh_token_reused" }, { status: 400 });
    this.erneuert++;
    return Response.json(this.neueToken());
  }

  private async api(adresse: string, init: RequestInit | undefined, koerper: string): Promise<Response> {
    if (new Headers(init?.headers).get("authorization") !== `Bearer ${this.zugriff}`) return Response.json({ detail: "Unauthorized" }, { status: 401 });
    if (adresse === "https://api.openai.com/v1/models") {
      return Response.json({
        models: [
          { slug: "gpt-stark", display_name: "GPT Stark", visibility: "list" },
          { slug: "gpt-klein", display_name: "GPT Klein", visibility: "list" },
          { slug: "gpt-intern", display_name: "Intern", visibility: "hide" },
        ],
      });
    }
    if (adresse !== "https://api.openai.com/v1/responses") throw new Error(`Unerwarteter Aufruf: ${adresse}`);
    const anfrage = anfrageSchema.parse(JSON.parse(koerper));
    this.anfragen.push(anfrage);
    const format = anfrage.text?.format;
    if (format?.strict === true && felderFehlen(format.schema)) return ablehnung(400, "invalid_json_schema", "Invalid schema for response_format: 'required' must include every key in properties.");
    const antwort = await this.antworten(anfrage);
    // Wie beim echten `fetch` bricht das Signal auch eine laufende Antwort ab.
    return new Response(antwort.body?.pipeThrough(new TransformStream(), init?.signal ? { signal: init.signal } : {}), antwort);
  }
}
