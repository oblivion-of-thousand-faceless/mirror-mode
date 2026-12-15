// Worker entry: /agents/* goes to the user's Home agent, /media/* to the photo and voice store; the rest is the web app.
import { routeAgentRequest } from "agents";

export { Home } from "./home.ts";

async function media(request: Request, env: Env, key: string): Promise<Response> {
  if (request.method === "PUT") {
    // Uploads from the one-time laptop import; the app itself uploads through the agent.
    if (!env.IMPORT_TOKEN || request.headers.get("authorization") !== `Bearer ${env.IMPORT_TOKEN}`) return new Response("unauthorized", { status: 401 });
    await env.MEDIA.put(key, request.body, { httpMetadata: { contentType: request.headers.get("content-type") ?? "application/octet-stream" } });
    return new Response("ok");
  }
  const obj = await env.MEDIA.get(key);
  if (!obj) return new Response("Not found", { status: 404 });
  return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream", "cache-control": "private, max-age=86400" } });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/media/")) return media(request, env, decodeURIComponent(url.pathname.slice(1)));
    return (await routeAgentRequest(request, env)) ?? new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
