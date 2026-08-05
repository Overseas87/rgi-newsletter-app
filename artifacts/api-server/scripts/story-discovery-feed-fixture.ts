import { createServer } from "node:http";
import { calculateOpportunityWindowBounds } from "../src/lib/story-opportunities";

const host = "127.0.0.1";
const port = Number(process.env.RGI_E2E_FEED_PORT ?? 3913);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error(`RGI_E2E_FEED_PORT is invalid: ${String(port)}.`);
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function feedXml(): string {
  const { windowEnd } = calculateOpportunityWindowBounds(new Date());
  const publishedAt = new Date(windowEnd.getTime() - 15 * 60_000).toUTCString();
  const title =
    "Leadership culture and organizational resilience face an urgent institutional test";
  const description =
    "Leadership, workforce culture, talent, and management systems face an urgent institutional trust and resilience test with cascading long-term consequences for decision makers.";
  const links = [
    "https://example.test/manual-story-discovery?utm_source=fixture",
    "https://example.test/manual-story-discovery?utm_source=duplicate",
  ];
  const items = links
    .map(
      (link, index) => `
      <item>
        <title>${xmlEscape(title)}</title>
        <link>${xmlEscape(link)}</link>
        <guid>story-discovery-${index + 1}</guid>
        <pubDate>${publishedAt}</pubDate>
        <description>${xmlEscape(description)}</description>
      </item>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0">
    <channel>
      <title>RGI Story Discovery Fixture</title>
      <link>http://${host}:${port}/</link>
      <description>Loopback-only network-boundary fixture.</description>
      ${items}
    </channel>
  </rss>`;
}

const server = createServer((request, response) => {
  if (request.url === "/healthz") {
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("ok");
    return;
  }
  if (request.url === "/feed.xml") {
    response.writeHead(200, {
      "cache-control": "no-store",
      "content-type": "application/rss+xml; charset=utf-8",
    });
    response.end(feedXml());
    return;
  }
  response.writeHead(404, { "content-type": "text/plain" });
  response.end("not found");
});

server.listen(port, host, () => {
  process.stdout.write(`Story discovery feed fixture listening on ${host}:${port}.\n`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
