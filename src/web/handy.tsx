import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Handyseite } from "./Handyseite";
import "./schriften.css";
import "./stil.css";
import { SpracheAnbieter } from "./sprache";

// Ticket 513: der Einstieg für das Handy hinter dem QR-Code. Er lädt nur diese Seite, nicht die App: Jeder Import hier
// geht über die Mobilverbindung.
const wurzel = document.getElementById("root");
if (!wurzel) throw new Error("Element #root fehlt in handy.html");
createRoot(wurzel).render(
  <StrictMode>
    <SpracheAnbieter>
      <Handyseite />
    </SpracheAnbieter>
  </StrictMode>,
);
