import { readFileSync } from "node:fs";
import http from "node:http";
import { buffer } from "node:stream/consumers";
import { parseArgs } from "node:util";

// Usage: your_program.sh --origin <url> --detector <url> --policy <path>
const { values: flags } = parseArgs({
  options: {
    origin: { type: "string" },
    detector: { type: "string" },
    policy: { type: "string" },
  },
});
const origin = new URL(flags.origin);
const policy = JSON.parse(readFileSync(flags.policy, "utf8"));

const HOP_HEADERS = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "content-length",
];

// Raw headers keep repeated headers and their original spelling.
function headerPairs(rawHeaders) {
  const pairs = [];
  for (let i = 0; i < rawHeaders.length; i += 2) {
    pairs.push([rawHeaders[i], rawHeaders[i + 1]]);
  }
  return pairs;
}

// Drop headers that belong to one connection or are reserved for the firewall.
function copyHeaders(rawHeaders) {
  const pairs = headerPairs(rawHeaders).map(([name, value]) => ({
    key: name.toLowerCase(),
    name,
    value,
  }));
  const excluded = new Set(HOP_HEADERS);
  for (const { key, value } of pairs) {
    if (key === "connection") {
      for (const name of value.split(",")) {
        excluded.add(name.trim().toLowerCase());
      }
    }
  }
  return pairs
    .filter(({ key }) => !excluded.has(key) && !key.startsWith("x-waf-"))
    .map(({ name, value }) => [name, value]);
}

function reject(response, status, rule) {
  const payload = JSON.stringify({ error: { rule } });
  response
    .writeHead(status, {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(payload),
      "X-WAF-Match": rule,
      Connection: "close",
    })
    .end(payload);
}

function literalMatch(inputs) {
  const rule = (policy.denylist ?? []).find(({ term }) =>
    inputs.some((input) => input.includes(term)),
  );
  return rule?.id;
}

function forward(request, body) {
  const headers = copyHeaders(request.rawHeaders).filter(
    ([name]) => name.toLowerCase() !== "host",
  );
  headers.push(
    ["Host", origin.host],
    ["Via", `${request.httpVersion} course-waf`],
    ["Content-Length", String(body.length)],
  );
  return new Promise((resolve, reject) => {
    http
      .request(
        {
          hostname: origin.hostname,
          port: origin.port,
          method: request.method,
          path: request.url,
          headers: headers.flat(),
          agent: false,
          signal: AbortSignal.timeout(3000),
        },
        resolve,
      )
      .on("error", reject)
      .end(body);
  });
}

async function handle(request, response) {
  if (request.method === "GET" && request.url === "/health") {
    response.writeHead(200).end();
    return;
  }
  const body = await buffer(request);
  const match = literalMatch([request.url, body.toString("utf8")]);
  if (match && policy.mode !== "log") {
    reject(response, 403, match);
    return;
  }
  let originResponse, content;
  try {
    originResponse = await forward(request, body);
    content = await buffer(originResponse);
  } catch {
    reject(response, 502, "origin_unavailable");
    return;
  }
  const headers = copyHeaders(originResponse.rawHeaders);
  if (![204, 304].includes(originResponse.statusCode)) {
    headers.push(["Content-Length", String(content.length)]);
  }
  if (match) {
    headers.push(["X-WAF-Match", match]);
  }
  response.writeHead(originResponse.statusCode, headers.flat()).end(content);
}

const server = http.createServer((request, response) => {
  handle(request, response).catch((error) => {
    console.error(error);
    response.destroy();
  });
});

server.listen(8080, "127.0.0.1");
