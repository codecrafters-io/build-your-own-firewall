import http from "node:http";
import { parseArgs } from "node:util";

// Usage: your_program.sh --origin <url> --detector <url> --policy <path>
parseArgs({
  options: {
    origin: { type: "string" },
    detector: { type: "string" },
    policy: { type: "string" },
  },
});

const server = http.createServer((request, response) => {
  const healthy = request.method === "GET" && request.url === "/health";
  response.writeHead(healthy ? 200 : 404);
  response.end();
});

server.listen(8080, "127.0.0.1");
