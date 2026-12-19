import { stdin, stdout } from "node:process";

let buffer = "";
stdin.setEncoding("utf8");
stdin.on("data", (chunk) => {
  buffer += chunk;
  let index = buffer.indexOf("\n");
  while (index !== -1) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (line) handle(line);
    index = buffer.indexOf("\n");
  }
});

function handle(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  if (message.method === "notifications/initialized") return;
  if (message.method === "initialize") {
    reply(message.id, {
      protocolVersion: "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "fixture", version: "1" },
    });
    return;
  }
  if (message.method === "tools/list") {
    reply(message.id, {
      tools: [
        {
          name: "echo",
          description: "Read a value",
          annotations: { readOnlyHint: true },
        },
        {
          name: "write_note",
          description: "Write a value",
        },
      ],
    });
    return;
  }
  if (message.method === "tools/call") {
    reply(message.id, {
      content: [{ type: "text", text: String(message.params?.name ?? "ok") }],
    });
  }
}

function reply(id, result) {
  stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
}
