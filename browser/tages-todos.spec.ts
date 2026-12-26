import { de, expect, test, themaVorbereiten } from "./fixtures";

// Ticket 359 (04-oberflaeche.md, "Tages-Todos"): Ein Öffnen von Turned zählt erst nach einer Minute. Wer kürzer öffnet,
// lässt graue Tages-Todos für das nächste Öffnen stehen. Die Uhr der Seite ist gestellt.

test("Turned meldet das Öffnen einmal, nach einer Minute", async ({ person: { page } }) => {
  let meldungen = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname === "/api/tages-todos/geoeffnet") meldungen += 1;
  });
  await page.clock.install();
  await page.reload();
  await expect(page.getByRole("heading", { name: /^Hallo/ })).toBeVisible();

  await page.clock.fastForward("00:59");
  expect(meldungen).toBe(0);
  await page.clock.fastForward("00:01");
  await expect.poll(() => meldungen).toBe(1);
  await page.clock.fastForward("05:00");
  expect(meldungen).toBe(1);
});

test("ein Todo \"Flüchtiges Todo\" hängt in der Lasche unter dem Kasten Todos", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Haushalt");
  const kasten = page.getByRole("region", { name: de["leiste.inhalte.todos"] });
  await kasten.getByRole("button", { name: de["todo.neu"] }).click();
  const dialog = page.getByRole("dialog", { name: de["todo.neu"] });
  await dialog.getByRole("textbox", { name: de["todo.titel"] }).fill("Wäsche");
  await dialog.getByRole("radio", { name: de["todo.nur_heute"] }).click();
  await expect(dialog.getByLabel(de["todo.faellig"])).toBeHidden();
  await dialog.getByRole("button", { name: de["todo.speichern"] }).click();

  const lasche = page.getByRole("button", { name: de["tages_todo.lasche"].replace("{zahl}", "1") });
  await lasche.click();
  await expect(page.getByRole("list", { name: de["tages_todo.liste"] }).getByText("Wäsche")).toBeVisible();
  await expect(kasten.getByText("Wäsche")).toBeHidden();
});
