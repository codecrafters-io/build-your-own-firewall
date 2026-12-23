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

// Raw headers keep repeated headers and their original spelling.
function headerPairs(rawHeaders) {
  const pairs = [];
  for (let i = 0; i < rawHeaders.length; i += 2) {
    pairs.push([rawHeaders[i], rawHeaders[i + 1]]);
  }
  return pairs;
}

// Bodies are buffered, so each connection gets its own message framing.
function copyHeaders(rawHeaders) {
  const excluded = new Set(["content-length", "transfer-encoding"]);
  return headerPairs(rawHeaders).filter(
    ([name]) => !excluded.has(name.toLowerCase()),
  );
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
  const originResponse = await forward(request, body);
  const content = await buffer(originResponse);
  const headers = copyHeaders(originResponse.rawHeaders);
  if (![204, 304].includes(originResponse.statusCode)) {
    headers.push(["Content-Length", String(content.length)]);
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
