import { createServer, type Server } from "node:http";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 634: Lokale KI einschalten, gegen einen nachgestellten Modellserver auf diesem Computer. Der Weg durch den echten
// Server von Turned gehört dazu, darum läuft hier ein echter Port.

let server: Server;
let adresse = "";

test.beforeAll(async () => {
  server = createServer((anfrage, antwort) => {
    if (anfrage.url === "/v1/models") {
      antwort.setHeader("content-type", "application/json").end(JSON.stringify({ data: [{ id: "qwen-klein" }, { id: "gemma" }] }));
      return;
    }
    let text = "";
    anfrage.on("data", (teil: Buffer) => { text += teil.toString(); });
    anfrage.on("end", () => {
      // Bilder kann dieses Modell nicht.
      if (text.includes("image_url")) {
        antwort.statusCode = 400;
        antwort.setHeader("content-type", "application/json").end(JSON.stringify({ error: { message: "no vision" } }));
        return;
      }
      const teil = (delta: object, finish: string | null) =>
        `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 0, model: "qwen-klein", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      antwort.setHeader("content-type", "text/event-stream").end(`${teil({ role: "assistant", content: '{"tage":7}' }, null)}${teil({}, "stop")}data: [DONE]\n\n`);
    });
  });
  await new Promise<void>((fertig) => { server.listen(0, "127.0.0.1", fertig); });
  const a = server.address();
  adresse = `127.0.0.1:${String(typeof a === "object" && a ? a.port : 0)}`;
});
test.afterAll(() => { server.close(); });

test("Lokale KI: Modelle laden, einschalten, tiefere Grenze fürs Zusammenfassen, ausschalten", async ({ person: { page } }) => {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: de["einstellungen.titel"] }).click();
  const fenster = page.getByRole("dialog", { name: de["einstellungen.titel"] });
  await fenster.getByRole("navigation").getByRole("button", { name: de["einstellungen.bereich_schluessel"], exact: true }).click();
  const form = fenster.getByRole("form", { name: de["lokal.titel"] });

  await form.getByLabel(de["lokal.adresse"]).fill(adresse);
  await form.getByRole("button", { name: de["lokal.laden"] }).click();
  await expect(form.getByLabel(de["modelle.sprach.gut"])).toHaveValue("qwen-klein");
  await expect(form.getByLabel(de["modelle.sprach.guenstig"])).toHaveValue("qwen-klein");
  await form.getByRole("button", { name: de["claudecode.einschalten"] }).click();
  await expect(form.getByText(de["lokal.an"].replace("{adresse}", `http://${adresse}/v1`))).toBeVisible();
  await expect(form.getByText(de["chatgpt.folge.bild"])).toBeVisible();

  const grenze = fenster.getByLabel(de["einstellungen.zusammenfassen_ab"]);
  await expect(grenze).toHaveValue("170000");
  await grenze.fill("16000");
  await grenze.blur();
  await expect.poll(async () => ((await (await page.request.get("/api/ich")).json()) as { zusammenfassenAb: number }).zusammenfassenAb).toBe(16_000);
  await form.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("lokal.png") });
  await grenze.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("grenze.png") });

  await form.getByRole("button", { name: de["lokal.ausschalten"] }).click();
  await expect(form.getByRole("button", { name: de["claudecode.einschalten"] })).toBeVisible();
});
