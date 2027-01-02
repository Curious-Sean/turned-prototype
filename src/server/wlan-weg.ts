import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";
import { serve } from "@hono/node-server";
import type { Handyfotos } from "./handyfoto";
import { handyAppErstellen } from "./handytunnel";

// Ticket 761, ADR 0013, entschieden am 01.01.2027 vom Gründer: Solange Cloudflare nicht bereit ist, geht "Foto vom Handy"
// über das WLAN. Der Port öffnet erst, wenn die Person diesen Weg wählt, und schliesst mit ihrem QR-Code.

/** Netze, in denen kein Handy ist: VPN und virtuelle Netze von WSL, Docker und virtuellen Maschinen. */
const OHNE_HANDY = /vethernet|wsl|docker|^br-|^bridge|^veth|virbr|virtual|vmware|vmnet|vbox|hyper-v|^tun|^utun|^tap|vpn|^ppp|^wg|wireguard|tailscale|zerotier|^zt|nordlynx|proton|mullvad|openvpn|bluetooth|^awdl|^llw/i;
/** Hersteller virtueller Netzkarten am Anfang der Hardware-Adresse: VirtualBox, VMware, Hyper-V, Docker, TAP. Nullen: kein Gerät, etwa WireGuard. */
const VIRTUELL = /^(0a:00:27|08:00:27|00:50:56|00:0c:29|00:05:69|00:15:5d|02:42|00:ff|00:00:00:00:00:00)/i;
/** Private Adressen, wie ein Router sie im Haus vergibt. */
const IM_HAUS = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const FUNK = /wlan|wi-?fi|^wl/i;

/** Die Adresse dieses Computers im WLAN, sonst die am Kabel desselben Routers. null: keine. */
export function wlanAdresse(netze: NodeJS.Dict<NetworkInterfaceInfo[]> = networkInterfaces()): string | null {
  const moeglich = Object.entries(netze).flatMap(([name, adressen]) =>
    OHNE_HANDY.test(name)
      ? []
      : (adressen ?? []).filter((a) => a.family === "IPv4" && !a.internal && IM_HAUS.test(a.address) && !VIRTUELL.test(a.mac)).map((a) => ({ name, adresse: a.address })),
  );
  return (moeglich.find((m) => FUNK.test(m.name)) ?? moeglich[0])?.adresse ?? null;
}

/** Öffnet einen freien Port nur unter der Adresse im WLAN. Er kennt nur die Seite zum Hochladen und das Hochladen. */
export type Wlanweg = () => Promise<{ adresse: string; schliessen: () => void } | null>;

export function wlanWegErstellen(fotos: Handyfotos, finden: () => string | null = wlanAdresse): Wlanweg {
  return async () => {
    const hostname = finden();
    if (hostname === null) return null;
    return new Promise((offen, scheitern) => {
      const server = serve({ fetch: handyAppErstellen(fotos).fetch, port: 0, hostname }, (info) => {
        offen({
          adresse: `http://${hostname}:${String(info.port)}`,
          schliessen: () => {
            server.close();
            if ("closeAllConnections" in server) server.closeAllConnections();
          },
        });
      });
      server.once("error", scheitern);
    });
  };
}
