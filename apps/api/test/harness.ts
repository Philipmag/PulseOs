import http from "node:http";
import type { AddressInfo } from "node:net";

export type Reply = { status?: number; body?: unknown; hang?: boolean };
type Handler = (req: { method: string; url: string; headers: http.IncomingHttpHeaders; body: string }) => Reply;
export interface Prompt { role: string; content: string }

/** One server playing the model, a company website, Mastodon and a webhook. */
export class FakeInternet {
  readonly prompts: Prompt[][] = [];
  readonly calls: Array<{ method: string; url: string; headers: http.IncomingHttpHeaders; body: string }> = [];
  model: (messages: Prompt[]) => unknown = () => ({});
  handler: Handler = () => ({ status: 404 });
  private server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const call = { method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks).toString() };
      let reply: Reply;
      if (call.url === "/v1/chat/completions") {
        const { messages } = JSON.parse(call.body) as { messages: Prompt[] };
        this.prompts.push(messages);
        const answer = this.model(messages);
        const content = typeof answer === "string" ? answer : JSON.stringify(answer);
        reply = { body: { choices: [{ message: { content } }] } };
      } else {
        this.calls.push(call);
        reply = this.handler(call);
      }
      if (reply.hang) return void req.socket.destroy();
      const text = typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body ?? {});
      res.writeHead(reply.status ?? 200, { "content-type": typeof reply.body === "string" ? "text/html" : "application/json" });
      res.end(text);
    });
  });

  async start(): Promise<string> {
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", r));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  stop(): void {
    this.server.closeAllConnections();
    this.server.close();
  }
}

export const SITE = `<html><head><title>Tallybird</title></head><body>
<nav>Menu junk</nav><h1>Invoicing for freelance designers</h1>
<p>Tallybird chases late invoices for you. 1,200 designers use it. Plans start at $19 a month.</p>
<p>The average customer gets paid 9 days sooner after switching from spreadsheets to Tallybird.</p>
<a href="/pricing">Pricing</a><a href="https://elsewhere.example/about">Other</a></body></html>`;
