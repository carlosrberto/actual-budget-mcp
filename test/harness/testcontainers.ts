// Testcontainers, with its reaper pinned by digest too. Testcontainers
// 11.14.0 reads RYUK_CONTAINER_IMAGE when its module loads
// (build/reaper/reaper.js), so it is set before the import.

const RYUK_IMAGE =
  "testcontainers/ryuk:0.14.0@sha256:7c1a8a9a47c780ed0f983770a662f80deb115d95cce3e2daa3d12115b8cd28f0";

export async function testcontainers() {
  process.env.RYUK_CONTAINER_IMAGE ??= RYUK_IMAGE;
  return import("testcontainers");
}
