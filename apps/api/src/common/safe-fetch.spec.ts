import http from "node:http";
import type { AddressInfo } from "node:net";
import { isPublicAddress, safeFetch } from "./safe-fetch.js";

it.each([
  ["8.8.8.8", true], ["2606:4700::1111", true],
  ["127.0.0.1", false], ["10.0.0.1", false], ["169.254.169.254", false], ["192.168.1.1", false], ["100.64.0.1", false],
  ["0.0.0.0", false], ["::1", false], ["::ffff:127.0.0.1", false], ["fd00::1", false], ["fe80::1", false], ["nonsense", false],
])("%s public: %s", (ip, expected) => expect(isPublicAddress(ip)).toBe(expected));

describe("safeFetch", () => {
  let server: http.Server;
  let port: number;
  let hits = 0;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      hits++;
      if (req.url === "/big") res.end("x".repeat(5000));
      else if (req.url === "/slow") return;
      else res.writeHead(302, { location: "http://169.254.169.254/latest" }).end();
    });
    await new Promise<void>((r) => server.listen(0, r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => {
    delete process.env.ALLOW_PRIVATE_NETWORK;
    server.closeAllConnections();
    server.close();
  });

  it("refuses private hosts by address and by name, and other protocols", async () => {
    for (const url of [`http://127.0.0.1:${port}`, `http://localhost:${port}`, `http://[::1]:${port}`, `http://2130706433:${port}`, "file:///etc/passwd"]) {
      await expect(safeFetch(url)).rejects.toMatchObject({ sent: false });
    }
    expect(hits).toBe(0);
  });
  it("limits size and time, and does not follow redirects unless asked", async () => {
    process.env.ALLOW_PRIVATE_NETWORK = "true";
    await expect(safeFetch(`http://127.0.0.1:${port}/big`, { maxBytes: 1000 })).rejects.toMatchObject({ sent: true });
    await expect(safeFetch(`http://127.0.0.1:${port}/slow`, { timeoutMs: 50 })).rejects.toMatchObject({ sent: true });
    expect((await safeFetch(`http://127.0.0.1:${port}/go`)).status).toBe(302);
  });
});
