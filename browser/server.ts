// Der echte Webserver für die Browser-Tests. Einziger Unterschied (Ticket 696): Ein Cookie wählt die Person. Turned hat nur
// ein Konto, die Tests brauchen je ein eigenes, damit sie sich nicht sehen.
import { desktopApp } from "../src/server/desktop";
import { personAus } from "./person";

desktopApp.konto = (kopf) => Promise.resolve(personAus(kopf.get("cookie") ?? ""));
await import("../src/server/index");
