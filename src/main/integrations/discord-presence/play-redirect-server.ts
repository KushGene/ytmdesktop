import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import log from "electron-log";

const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
// Fixed port so buttons work across machines (the clicking client resolves 127.0.0.1 to its own YTMDesktop instance).
export const PLAY_REDIRECT_PORT = 47823;

export default class PlayRedirectServer {
  private server: Server | null = null;
  private url: string | null = null;

  constructor(private readonly port: number = PLAY_REDIRECT_PORT) {}

  public get baseUrl(): string | null {
    return this.url;
  }

  public async start(): Promise<void> {
    if (this.server) return;

    await new Promise<void>(resolve => {
      const server = createServer((req, res) => this.handleRequest(req, res));
      server.once("error", error => {
        log.error("Discord play redirect server failed to start", error);
        resolve();
      });
      server.listen(this.port, "127.0.0.1", () => {
        const address = server.address();
        if (address && typeof address === "object") {
          this.server = server;
          this.url = `http://127.0.0.1:${address.port}`;
          log.info(`Discord play redirect server listening on ${this.url}`);
        }
        resolve();
      });
    });
  }

  public stop(): void {
    if (!this.server) return;
    this.server.close();
    this.server.closeAllConnections?.();
    this.server = null;
    this.url = null;
  }

  private handleRequest(req: IncomingMessage, res: ServerResponse) {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      res.end();
      return;
    }

    let pathname: string;
    try {
      pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    } catch {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bad request");
      return;
    }

    const match = /^\/play\/([^/]+)\/?$/.exec(pathname);
    const videoId = match?.[1];
    if (!videoId || !VIDEO_ID_PATTERN.test(videoId)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    const protocolUrl = `ytmd://play/${videoId}`;
    if (req.method === "HEAD") {
      res.writeHead(200, { "Cache-Control": "no-store" });
      res.end();
      return;
    }

    const body = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Open in YTMDesktop</title>
<style>
body { background: #111; color: #eee; font-family: sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; }
a { color: #fff; background: #f44336; padding: 12px 20px; border-radius: 6px; text-decoration: none; }
p { color: #aaa; max-width: 32rem; text-align: center; }
</style>
</head>
<body>
<div>
<p>Opening in YTMDesktop…</p>
<p><a href="${protocolUrl}">Open in YTMDesktop</a></p>
<p>If nothing happens, make sure YTMDesktop is installed and running.</p>
</div>
<script>window.location.href = ${JSON.stringify(protocolUrl)};</script>
</body>
</html>`;

    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"
    });
    res.end(body);
  }
}
