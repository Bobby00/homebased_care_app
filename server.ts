/**
 * Zamu SSR server.
 *
 * Plain Node `http` + React's server renderer. No framework runtime: routes are
 * matched here, forms post back with a hidden action id, and the matching server
 * function runs before redirecting.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { renderToString } from "react-dom/server";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

import { runWithContext, serializeCookies, type RequestContext } from "@/lib/ctx";
import { findAction } from "@/lib/actions-registry";
import { NotFoundSignal, RedirectSignal } from "@/lib/nav";
import { getDb } from "@/lib/db";
import { hasRole } from "@/lib/session";
import { handleStkCallback } from "@/lib/payments";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Route = {
  pattern: string;
  page: () => Promise<{ default: (props: any) => any }>;
  layout?: () => Promise<{ default: (props: any) => any }>;
};

const routes: Route[] = [
  { pattern: "/", page: () => import("@/app/page") },
  { pattern: "/signin", page: () => import("@/app/signin/page") },

  { pattern: "/caregiver", page: () => import("@/app/caregiver/page"), layout: () => import("@/app/caregiver/layout") },
  { pattern: "/caregiver/shifts", page: () => import("@/app/caregiver/shifts/page"), layout: () => import("@/app/caregiver/layout") },
  { pattern: "/caregiver/shifts/:id", page: () => import("@/app/caregiver/shifts/[id]/page"), layout: () => import("@/app/caregiver/layout") },
  { pattern: "/caregiver/offers", page: () => import("@/app/caregiver/offers/page"), layout: () => import("@/app/caregiver/layout") },
  { pattern: "/caregiver/visit/:id", page: () => import("@/app/caregiver/visit/[id]/page"), layout: () => import("@/app/caregiver/layout") },
  { pattern: "/caregiver/earnings", page: () => import("@/app/caregiver/earnings/page"), layout: () => import("@/app/caregiver/layout") },
  { pattern: "/caregiver/profile", page: () => import("@/app/caregiver/profile/page"), layout: () => import("@/app/caregiver/layout") },

  { pattern: "/client", page: () => import("@/app/client/page"), layout: () => import("@/app/client/layout") },
  { pattern: "/client/new-shift", page: () => import("@/app/client/new-shift/page"), layout: () => import("@/app/client/layout") },
  { pattern: "/client/recipients", page: () => import("@/app/client/recipients/page"), layout: () => import("@/app/client/layout") },
  { pattern: "/client/shifts/:id", page: () => import("@/app/client/shifts/[id]/page"), layout: () => import("@/app/client/layout") },

  { pattern: "/coordinator", page: () => import("@/app/coordinator/page"), layout: () => import("@/app/coordinator/layout") },
  { pattern: "/coordinator/queue", page: () => import("@/app/coordinator/queue/page"), layout: () => import("@/app/coordinator/layout") },
  { pattern: "/coordinator/shifts/:id", page: () => import("@/app/coordinator/shifts/[id]/page"), layout: () => import("@/app/coordinator/layout") },
  { pattern: "/coordinator/incidents", page: () => import("@/app/coordinator/incidents/page"), layout: () => import("@/app/coordinator/layout") },
  { pattern: "/coordinator/money", page: () => import("@/app/coordinator/money/page"), layout: () => import("@/app/coordinator/layout") },
  { pattern: "/coordinator/settings", page: () => import("@/app/coordinator/settings/page"), layout: () => import("@/app/coordinator/layout") },
  { pattern: "/coordinator/audit", page: () => import("@/app/coordinator/audit/page"), layout: () => import("@/app/coordinator/layout") },
];

const CLIENT_SCRIPT = `
document.addEventListener("click", function (event) {
  var btn = event.target.closest("button[type=submit]");
  if (!btn || !btn.form) return;
  var form = btn.form;
  var message = btn.getAttribute("data-confirm") || form.getAttribute("data-confirm");
  if (message && !window.confirm(message)) { event.preventDefault(); return; }
  if (form.getAttribute("data-clockin") && !form.dataset.locating) {
    event.preventDefault();
    form.dataset.locating = "1";
    var go = function () { form.requestSubmit(btn); };
    if (!navigator.geolocation) { go(); return; }
    btn.textContent = "Checking location...";
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lat = form.querySelector("[name=lat]");
      var lng = form.querySelector("[name=lng]");
      if (lat) lat.value = pos.coords.latitude;
      if (lng) lng.value = pos.coords.longitude;
      go();
    }, function () {
      btn.textContent = "Clock in at this address";
      go();
    }, { enableHighAccuracy: true, timeout: 5000 });
  }
});
`;

function shell(body: string, title = "Zamu Care"): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>${title}</title><link rel="stylesheet" href="/styles.css"/></head><body>${body}<script>${CLIENT_SCRIPT}</script></body></html>`;
}

function parseCookies(header: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (!header) return map;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    map.set(part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim()));
  }
  return map;
}

function makeContext(url: URL, headers: Headers): RequestContext {
  return {
    pathname: url.pathname,
    headers,
    incoming: parseCookies(headers.get("cookie") ?? undefined),
    outgoing: [],
  };
}

function cookiesHeader(ctx: RequestContext): string[] {
  return serializeCookies(ctx);
}

function matchRoute(pathname: string) {
  for (const route of routes) {
    const a = route.pattern.split("/").filter(Boolean);
    const b = pathname.split("/").filter(Boolean);
    if (a.length !== b.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i].startsWith(":")) params[a[i].slice(1)] = decodeURIComponent(b[i]);
      else if (a[i] !== b[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { route, params };
  }
  return null;
}

async function render(route: Route, params: Record<string, string>, search: Record<string, string>) {
  const mod = await route.page();
  let element = await mod.default({
    params: Promise.resolve(params),
    searchParams: Promise.resolve(search),
  });
  if (route.layout) {
    const layoutMod = await route.layout();
    element = await layoutMod.default({ children: element });
  }
  return renderToString(element);
}

async function serveDocument(id: string): Promise<Response> {
  const { getSessionUser } = await import("@/lib/session");
  const user = await getSessionUser();
  if (!user) return new Response("Sign in required", { status: 401 });

  const db = getDb();
  const doc = await db.first<{
    owner_id: string;
    content: string | null;
    mime: string | null;
    file_name: string | null;
  }>("SELECT owner_id, content, mime, file_name FROM documents WHERE id = ?", [id]);

  if (!doc) return new Response("Not found", { status: 404 });
  if (doc.owner_id !== user.id && !hasRole(user, "coordinator", "admin")) {
    return new Response("Not allowed", { status: 403 });
  }
  if (!doc.content?.startsWith("data:")) return new Response("No file stored", { status: 404 });

  const [meta, base64] = doc.content.split(",");
  const mime = meta.slice(5, meta.indexOf(";")) || doc.mime || "application/octet-stream";
  return new Response(new Uint8Array(Buffer.from(base64, "base64")), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `inline; filename="${(doc.file_name ?? "document").replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const html = (body: string, status = 200) =>
  new Response(shell(body), { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

export async function handleRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const ctx = makeContext(url, request.headers);

  if (url.pathname === "/styles.css") {
    const file = path.join(process.cwd(), "public", "styles.css");
    if (!existsSync(file)) return new Response("/* styles not built */", { headers: { "Content-Type": "text/css" } });
    return new Response(readFileSync(file), { headers: { "Content-Type": "text/css" } });
  }
  if (url.pathname === "/favicon.ico") return new Response(null, { status: 204 });

  if (url.pathname === "/api/mpesa/callback/stk" && request.method === "POST") {
    try {
      const body = await request.json();
      await runWithContext(ctx, async () => {
        await handleStkCallback(body);
      });
    } catch (error) {
      console.error("stk callback failed", error);
    }
    return Response.json({ ResultCode: 0, ResultDesc: "Accepted" });
  }

  if (url.pathname.startsWith("/api/documents/")) {
    const id = url.pathname.split("/").pop() ?? "";
    return runWithContext(ctx, async () => {
      const res = await serveDocument(id);
      const headers = new Headers(res.headers);
      for (const cookie of cookiesHeader(ctx)) headers.append("Set-Cookie", cookie);
      return new Response(res.body, { status: res.status, headers });
    });
  }

  if (request.method === "POST") {
    const contentType = request.headers.get("content-type") ?? "";
    let formData: FormData;
    if (contentType.includes("multipart/form-data")) {
      formData = await request.formData();
    } else {
      formData = new FormData();
      const body = await request.text();
      for (const [key, value] of new URLSearchParams(body)) formData.append(key, value);
    }

    const actionId = String(formData.get("__action") ?? "");
    const action = findAction(actionId);
    if (!action) return new Response(`Unknown action "${actionId}"`, { status: 400 });

    try {
      await runWithContext(ctx, async () => {
        await action(formData);
      });
      const headers = new Headers();
      for (const cookie of cookiesHeader(ctx)) headers.append("Set-Cookie", cookie);
      headers.set("Location", url.pathname + url.search);
      return new Response(null, { status: 303, headers });
    } catch (error) {
      if (error instanceof RedirectSignal) {
        const headers = new Headers();
        for (const cookie of cookiesHeader(ctx)) headers.append("Set-Cookie", cookie);
        headers.set("Location", error.to);
        return new Response(null, { status: 303, headers });
      }
      if (error instanceof NotFoundSignal) {
        return html("<p style='padding:2rem;font-family:sans-serif'>Not found</p>", 404);
      }
      console.error(`action ${actionId} failed`, error);
      const message = error instanceof Error ? error.message : "Something went wrong";
      return html(
        `<div style="font-family:sans-serif;padding:2rem;max-width:40rem"><h1 style="font-size:1.1rem">Could not complete that action</h1><pre style="white-space:pre-wrap;background:#fee4e2;padding:1rem;border-radius:12px">${message.replace(/</g, "&lt;")}</pre><a href="${url.pathname}">Back</a></div>`,
        500,
      );
    }
  }

  const hit = matchRoute(url.pathname);
  if (!hit) return html("<p style='padding:2rem;font-family:sans-serif'>Page not found</p>", 404);

  const search: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    search[key] = value;
  });

  try {
    const markup = await runWithContext(ctx, async () => render(hit.route, hit.params, search));
    const headers = new Headers({ "Content-Type": "text/html; charset=utf-8" });
    for (const cookie of cookiesHeader(ctx)) headers.append("Set-Cookie", cookie);
    return new Response(shell(markup), { headers });
  } catch (error) {
    if (error instanceof RedirectSignal) {
      const headers = new Headers();
      for (const cookie of cookiesHeader(ctx)) headers.append("Set-Cookie", cookie);
      headers.set("Location", error.to);
      return new Response(null, { status: 303, headers });
    }
    if (error instanceof NotFoundSignal) return html("<p style='padding:2rem;font-family:sans-serif'>Not found</p>", 404);

    console.error(`render ${url.pathname} failed`, error);
    const message = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
    return html(
      `<div style="font-family:ui-monospace,monospace;padding:2rem"><h1 style="font-size:1.1rem">Render error</h1><pre style="white-space:pre-wrap;background:#fee4e2;padding:1rem;border-radius:12px">${message.replace(/</g, "&lt;")}</pre></div>`,
      500,
    );
  }
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

function toHeaders(req: IncomingMessage): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) value.forEach((v) => headers.append(key, v));
    else headers.append(key, value);
  }
  return headers;
}

// NOTE: PORT is reserved by the host environment, so use ZAMU_PORT.
const port = Number(process.env.ZAMU_PORT ?? 3100);

/**
 * Node (req, res) adapter. The same function backs `node dist/server.js` locally
 * and the Vercel function in `api/index.js`, so routing behaves identically.
 */
export async function nodeHandler(req: IncomingMessage, res: ServerResponse) {
  try {
    const host = req.headers.host ?? `127.0.0.1:${port}`;
    const url = new URL(req.url ?? "/", `http://${host}`);
    const method = req.method ?? "GET";
    const body = method === "POST" || method === "PUT" ? await readBody(req) : undefined;
    const request = new Request(url, {
      method,
      headers: toHeaders(req),
      body: body && body.length > 0 ? new Uint8Array(body) : undefined,
    });

    const response = await handleRequest(request);
    const headers: Record<string, string | string[]> = {};
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() === "set-cookie") return;
      headers[key] = value;
    });
    const setCookies = response.headers.getSetCookie?.() ?? [];
    if (setCookies.length > 0) headers["set-cookie"] = setCookies;

    res.writeHead(response.status, headers);
    if (response.status === 204 || response.status === 303) {
      res.end();
      return;
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    res.end(buffer);
  } catch (error) {
    console.error("request failed", error);
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("Server error");
  }
}

// Only listen when run directly; the Vercel function imports this module.
if (require.main === module) {
  getDb();
  createServer(nodeHandler).listen(port, "127.0.0.1", () => {
    console.log(`Zamu running at http://127.0.0.1:${port}`);
  });
}
