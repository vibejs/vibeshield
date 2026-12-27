import { SHIELD_NO_ADDRESS, SHIELD_PROXY_ADDRESS } from "./errors.ts";

/**
 * The default key: the address of the connection, which the vibe.js server puts on `req.ip`. Never
 * `x-forwarded-for`: without a trusted proxy the client writes it and picks its own limit.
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
    if (req.headers.has("x-forwarded-for")) {
      warn(
        SHIELD_PROXY_ADDRESS,
        `A request has x-forwarded-for, but the rate limit counts ${ip}, the address of the connection. If that is your proxy, all visitors share one limit: pass a key that reads the address your proxy sets.`,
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
  const ipv4 = /^::ffff:([\d.]+)$/.exec(key);
  if (ipv4) return ipv4[1];
  const ipv6 = URL.parse(`http://[${key}]`)?.hostname.slice(1, -1);
  if (ipv6 === undefined) return key;
  const [head, tail = []] = ipv6.split("::").map((part) => part.split(":").filter(Boolean));
  const zeros = Array<string>(8 - head.length - tail.length).fill("0");
  return `${[...head, ...zeros, ...tail].slice(0, 4).join(":")}::/64`;
}
