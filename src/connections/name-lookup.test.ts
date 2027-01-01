// Asking DNS, against a small name server of this machine.

import { createSocket } from "node:dgram";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createNameLookup, type NameLookup } from "./name-lookup.js";

const A = 1;
const AAAA = 28;
const NO_SUCH_NAME = 3;
const BROKEN = 2;

/** By name: what it has of each kind, an error, or no answer at all. */
const NAMES: Readonly<
  Record<string, { [A]?: number[]; [AAAA]?: number[]; error?: number } | null>
> = {
  "both.example.com": {
    [A]: [93, 184, 215, 14],
    [AAAA]: [0x26, 0x06, 0x47, 0, ...Array(11).fill(0), 1],
  },
  "four.example.com": { [A]: [93, 184, 215, 14] },
  "six.example.com": { [AAAA]: [0x26, 0x06, 0x47, 0, ...Array(11).fill(0), 1] },
  "broken.example.com": { error: BROKEN },
  "silent.example.com": null,
};

const server = createSocket("udp4");
let lookup: NameLookup;

/** RFC 1035, section 4.1: a header, the question again, and an answer. */
function answerTo(question: Buffer): Buffer | null {
  const labels: string[] = [];
  let at = 12;
  for (let size = question[at] ?? 0; size > 0; size = question[at] ?? 0) {
    labels.push(question.toString("latin1", at + 1, at + 1 + size));
    at += size + 1;
  }
  const type = question.readUInt16BE(at + 1);
  const known = NAMES[labels.join(".").toLowerCase()];
  if (known === null) return null;
  const address = type === A || type === AAAA ? known?.[type] : undefined;
  const header = Buffer.from(question.subarray(0, 12));
  const error = known === undefined ? NO_SUCH_NAME : (known.error ?? 0);
  header.writeUInt16BE(0x8180 | error, 2);
  header.writeUInt16BE(address === undefined ? 0 : 1, 6);
  header.writeUInt32BE(0, 8);
  const parts = [header, question.subarray(12, at + 5)];
  if (address !== undefined) {
    const record = Buffer.alloc(12);
    record.writeUInt16BE(0xc00c, 0);
    record.writeUInt16BE(type, 2);
    record.writeUInt16BE(1, 4);
    record.writeUInt32BE(60, 6);
    record.writeUInt16BE(address.length, 10);
    parts.push(record, Buffer.from(address));
  }
  return Buffer.concat(parts);
}

beforeAll(async () => {
  server.on("message", (question, { address, port }) => {
    const answer = answerTo(question);
    if (answer !== null) server.send(answer, port, address);
  });
  await new Promise<void>((done) => server.bind(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  lookup = createNameLookup([`127.0.0.1:${port}`]);
});
afterAll(() => new Promise<void>((done) => server.close(() => done())));

const soon = () => AbortSignal.timeout(4000);

describe("the addresses of a name", () => {
  it("are all it has, of both kinds or of one", async () => {
    const four = { address: "93.184.215.14", family: 4 };
    const six = { address: "2606:4700::1", family: 6 };
    expect(await lookup("both.example.com", soon())).toEqual([four, six]);
    expect(await lookup("four.example.com", soon())).toEqual([four]);
    expect(await lookup("six.example.com", soon())).toEqual([six]);
  });

  it.each(["nobody.example.com", "broken.example.com"])(
    "are an error for %s",
    async (name) => {
      await expect(lookup(name, soon())).rejects.toThrow();
    },
  );

  it("aren't waited for once it is told to stop", async () => {
    const began = performance.now();
    await expect(
      lookup("silent.example.com", AbortSignal.timeout(100)),
    ).rejects.toMatchObject({ code: "ECANCELLED" });
    expect(performance.now() - began).toBeLessThan(900);
    await expect(
      lookup("four.example.com", AbortSignal.abort()),
    ).rejects.toThrow();
  });

  it("aren't waited for longer than a document has", async () => {
    const began = performance.now();
    await expect(
      lookup("silent.example.com", AbortSignal.timeout(10_000)),
    ).rejects.toMatchObject({ code: "ETIMEOUT" });
    expect(performance.now() - began).toBeLessThan(4500);
  }, 12_000);
});
