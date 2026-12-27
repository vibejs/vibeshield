import { expect, it } from "vitest";
import { clientOf } from "./client.ts";

it("takes an IPv6 address as its /64 network", () => {
  const network = "2001:db8:0:2::/64";
  expect(clientOf("2001:db8:0:2::1")).toBe(network);
  expect(clientOf("2001:DB8::2:ffff:0:0:9")).toBe(network);
  expect(clientOf("2001:db8:0:2:1:2:3:4")).toBe(network);
  expect(clientOf("2001:db8:0:3::1")).not.toBe(network);
  expect(clientOf("::1")).toBe("0:0:0:0::/64");
});

it("leaves an IPv4 address and any other key as it is", () => {
  expect(clientOf("10.0.0.1")).toBe("10.0.0.1");
  // How a socket that listens on both versions shows an IPv4 client.
  expect(clientOf("::ffff:10.0.0.1")).toBe("10.0.0.1");
  expect(clientOf("user:1")).toBe("user:1");
});

it("leaves out the port that some proxies add", () => {
  expect(clientOf("10.0.0.1:52011")).toBe("10.0.0.1");
  expect(clientOf("[2001:db8:0:2::1]:52011")).toBe("2001:db8:0:2::/64");
});
