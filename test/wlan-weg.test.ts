// Ticket 761: Foto vom Handy über das WLAN, bis der Tunnel bereit ist. Die Tests öffnen den Port auf 127.0.0.1.
import type { NetworkInterfaceInfo } from "node:os";
import { afterAll, beforeAll, expect, test } from "vitest";
import { handyfotosErstellen } from "../src/server/handyfoto";
import { wlanAdresse, wlanWegErstellen } from "../src/server/wlan-weg";
import { handykanalSchema } from "../src/shared/schemas";
import { freieSession, personAnmelden, umgebungErstellen, type Umgebung } from "./umgebung";

const netz = (address: string, mac = "a4:b1:c1:12:34:56"): NetworkInterfaceInfo[] => [
  { address, netmask: "255.255.255.0", family: "IPv4", mac, internal: address.startsWith("127."), cidr: `${address}/24` },
];

test("der QR-Code nennt die Adresse im WLAN, nicht die von VPN oder virtuellen Netzen", () => {
  const fremde = {
    "Loopback Pseudo-Interface 1": netz("127.0.0.1"),
    "vEthernet (WSL (Hyper-V firewall))": netz("172.28.16.1", "00:15:5d:aa:bb:cc"),
    "Ethernet 3": netz("192.168.56.1", "0a:00:27:00:00:05"),
    docker0: netz("172.17.0.1", "02:42:ac:11:00:01"),
    NordLynx: netz("10.5.0.2", "00:00:00:00:00:00"),
    Tailscale: netz("100.101.1.2"),
    "Ethernet 4": netz("169.254.10.10"),
  };
  expect(wlanAdresse(fremde)).toBeNull();
  expect(wlanAdresse({ ...fremde, Ethernet: netz("192.168.1.20"), WLAN: netz("192.168.1.30") })).toBe("192.168.1.30");
  expect(wlanAdresse({ ...fremde, en0: netz("10.0.0.7") })).toBe("10.0.0.7");
});

let u: Umgebung;
let cookie: string;
let sessionId: string;
let adresse: string | null = "127.0.0.1";
const fotos = handyfotosErstellen();
beforeAll(async () => {
  u = await umgebungErstellen([], undefined, { handyfotos: fotos, wlanweg: wlanWegErstellen(fotos, () => adresse) });
  cookie = await personAnmelden(u, "lena");
  sessionId = await freieSession(u, cookie);
});
afterAll(() => u.schliessen());
const oeffnen = () => u.anfrage(`/api/sessions/${sessionId}/handykanal/wlan`, { cookie, body: {} });

test("der Port kennt nur das Hochladen, überlebt den Ausfall des Tunnels und schliesst mit dem QR-Code", async () => {
  const kanal = handykanalSchema.parse(await (await oeffnen()).json());
  expect(kanal.ueberCloudflare).toBe(false);
  const seite = kanal.adresse ?? "";
  expect((await fetch(new URL("/api/ich", seite), { headers: { cookie } })).status).toBe(404);
  const hochladen = () => fetch(new URL("/api/handyfoto", seite), { method: "POST", headers: { authorization: `Bearer ${kanal.token}` }, body: "kein Foto" });
  expect((await hochladen()).status).toBe(400);

  fotos.tunnelVerwerfen();
  expect((await hochladen()).status).toBe(400);

  await u.anfrage(`/api/handykanal/${kanal.id}`, { cookie, methode: "DELETE" });
  await expect(hochladen()).rejects.toThrow();
});

test("ohne Adresse im WLAN öffnet kein Port", async () => {
  adresse = null;
  const antwort = await oeffnen();
  expect([antwort.status, await antwort.json()]).toMatchObject([503, { code: "wlan_fehlt" }]);
});
