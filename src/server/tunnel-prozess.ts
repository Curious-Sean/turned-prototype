// Ticket 694: startet `cloudflared` und beendet es, sobald die Verbindung zum Server abbricht. Das geschieht auch, wenn der
// Server abstürzt: Allein liefe `cloudflared` dann weiter. eigener-tunnel.ts startet diesen Prozess mit Node.
import { spawn } from "node:child_process";

delete process.env.ELECTRON_RUN_AS_NODE;
const [programm = "", ...argumente] = process.argv.slice(2);
const kind = spawn(programm, argumente, { stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
kind.once("error", (fehler) => {
  console.error(fehler.message);
  process.exit(1);
});
kind.once("exit", () => { process.exit(1); });
// Mit Gewalt: Auf ein freundliches Signal wartet `cloudflared` bis zu 30 Sekunden auf offene Anfragen.
const beenden = () => { kind.kill("SIGKILL"); };
process.once("disconnect", beenden);
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.once(signal, beenden);
