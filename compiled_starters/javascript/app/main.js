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

// You can use print statements as follows for debugging, they'll be visible when running tests.
console.error("Logs from your program will appear here!");

// TODO: Uncomment the code below to pass the first stage!
//
// const server = http.createServer((request, response) => {
//   const healthy = request.method === "GET" && request.url === "/health";
//   response.writeHead(healthy ? 200 : 404);
//   response.end();
// });
//
// server.listen(8080, "127.0.0.1");
