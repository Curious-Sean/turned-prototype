import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./schriften.css";
import "./stil.css";
import { laufschriftBeobachten } from "./laufschrift";
import { gemerktesTheme, themeAnwenden } from "./theme";

laufschriftBeobachten();
themeAnwenden(gemerktesTheme());

const wurzel = document.getElementById("root");
if (!wurzel) throw new Error("Element #root fehlt in index.html");
createRoot(wurzel).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
