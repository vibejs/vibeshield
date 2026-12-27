import { SHIELD_NO_ADDRESS, SHIELD_PROXY_ADDRESS } from "./errors.ts";

/**
 * The default key: the address that the vibe.js server puts on `req.ip`. It is the one of the
 * connection, or of the client behind a proxy in `trustProxy`.
 */
export function connectionKey(): (req: Request) => string | undefined {
  const warned = new Set<string>();
  const warn = (code: string, message: string) => {
    if (!warned.has(code)) console.warn(`[${code}] ${message}`);
    warned.add(code);
  };
  return (req) => {
    const { ip } = req as { readonly ip?: string };
    if (!ip) {
      const { hostname } = new URL(req.url);
      // `app.request("/path")` is a call to localhost.
      if (hostname !== "localhost") {
        warn(
          SHIELD_NO_ADDRESS,
          `A request to ${hostname} has no client address, so it was not limited. Serve the app with listen(), or pass a key.`,
        );
      }
      return undefined;
    }
    // With `trustProxy` the address is one of the header. A proxy does not write its own there.
    if (req.headers.get("x-forwarded-for")?.includes(ip) === false) {
      warn(
        SHIELD_PROXY_ADDRESS,
        `A request has x-forwarded-for, but the rate limit counts ${ip}, the address of the connection. If that is your proxy, all visitors share one limit: name it in trustProxy of the app options.`,
      );
    }
    return ip;
  };
}

/**
 * Who a key stands for. A client with IPv6 has a whole /64 network and can take a new address for
 * each request, so the network counts.
 */
export function clientOf(key: string): string {
  // Some proxies add the port of the client.
  const ipv4 = /^(?:::ffff:)?(\d+(?:\.\d+){3})(?::\d+)?$/.exec(key);
  if (ipv4) return ipv4[1];
  const host = key.startsWith("[") ? key : `[${key}]`;
  const ipv6 = URL.parse(`http://${host}`)?.hostname.slice(1, -1);
  if (ipv6 === undefined) return key;
  const [head, tail = []] = ipv6.split("::").map((part) => part.split(":").filter(Boolean));
  const zeros = Array<string>(8 - head.length - tail.length).fill("0");
  return `${[...head, ...zeros, ...tail].slice(0, 4).join(":")}::/64`;
}
