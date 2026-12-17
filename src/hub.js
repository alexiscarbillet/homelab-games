// Live updates over Server-Sent Events: the open pages of each person, by user id.
const HEARTBEAT_MS = 25000;

export function createHub() {
  const clients = new Map();   // user id -> Set of responses
  const timer = setInterval(() => {
    for (const set of clients.values()) for (const response of set) response.write(": ping\n\n");
  }, HEARTBEAT_MS);
  timer.unref();
  return {
    subscribe(request, response, userId) {
      response.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Accel-Buffering": "no"
      });
      response.write("retry: 3000\n\n");
      if (!clients.has(userId)) clients.set(userId, new Set());
      clients.get(userId).add(response);
      request.on("close", () => {
        clients.get(userId)?.delete(response);
        if (clients.get(userId)?.size === 0) clients.delete(userId);
      });
    },
    send(userId, event, value) {
      const data = `event: ${event}\ndata: ${JSON.stringify(value)}\n\n`;
      for (const response of clients.get(userId) ?? []) response.write(data);
    },
    count() {
      let n = 0;
      for (const set of clients.values()) n += set.size;
      return n;
    },
    close() {
      clearInterval(timer);
      for (const set of clients.values()) for (const response of set) response.end();
      clients.clear();
    }
  };
}
