// Whether an IP address is one of the public internet. What isn't is this
// machine, the network it is on, or kept for something else: nothing that a
// stranger may have this server connect to.
//
// The ranges are IANA's special-purpose registries, for IPv4 and IPv6, as
// they were on 2027-01-01, and multicast. Of IPv6 only 2000::/3 is public at
// all (RFC 4291, section 2.4), so what is outside it needs no list: loopback,
// link-local, unique local, and IPv4 written as IPv6 in every form.

import { BlockList, isIP } from "node:net";

const NOT_PUBLIC_4 = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.31.196.0", 24],
  ["192.52.193.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["192.175.48.0", 24],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  // Multicast, and what is kept for later, the broadcast address with it.
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const;

/** Inside 2000::/3. Those that carry an IPv4 address could be any of them. */
const NOT_PUBLIC_6 = [
  // Protocol assignments, Teredo among them.
  ["2001::", 23],
  // Documentation.
  ["2001:db8::", 32],
  ["3fff::", 20],
  // 6to4.
  ["2002::", 16],
  ["2620:4f:8000::", 48],
] as const;

const notPublic = new BlockList();
for (const [net, bits] of NOT_PUBLIC_4) notPublic.addSubnet(net, bits, "ipv4");
for (const [net, bits] of NOT_PUBLIC_6) notPublic.addSubnet(net, bits, "ipv6");

const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");

/** False for what isn't an IP address at all. */
export function isPublicAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !notPublic.check(address, "ipv4");
    case 6:
      // A zone (`%eth0`) is only ever of a link's own addresses.
      return (
        !address.includes("%") &&
        global6.check(address, "ipv6") &&
        !notPublic.check(address, "ipv6")
      );
    default:
      return false;
  }
}
