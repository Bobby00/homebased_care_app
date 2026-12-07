import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Request context for the tiny SSR server. Provides the `cookies()` and
 * `headers()` surface the pages and actions expect, without Next's runtime.
 */
export type CookieOptions = {
  httpOnly?: boolean;
  sameSite?: "lax" | "strict" | "none";
  path?: string;
  maxAge?: number;
  secure?: boolean;
};

export type RequestContext = {
  pathname: string;
  headers: Headers;
  incoming: Map<string, string>;
  outgoing: { name: string; value: string; options: CookieOptions }[];
};

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithContext<T>(ctx: RequestContext, fn: () => Promise<T>): Promise<T> {
  return storage.run(ctx, fn);
}

export function context(): RequestContext {
  const ctx = storage.getStore();
  if (!ctx) {
    return {
      pathname: "/",
      headers: new Headers(),
      incoming: new Map(),
      outgoing: [],
    };
  }
  return ctx;
}

export function getPathname(): string {
  return context().pathname;
}

export async function cookies() {
  const ctx = context();
  return {
    get(name: string) {
      const value = ctx.incoming.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set(name: string, value: string, options: CookieOptions = {}) {
      ctx.incoming.set(name, value);
      ctx.outgoing.push({ name, value, options });
    },
    delete(name: string) {
      ctx.incoming.delete(name);
      ctx.outgoing.push({ name, value: "", options: { path: "/", maxAge: 0 } });
    },
  };
}

export async function headers() {
  return context().headers;
}

export function serializeCookies(ctx: RequestContext): string[] {
  return ctx.outgoing.map(({ name, value, options }) => {
    const parts = [`${name}=${encodeURIComponent(value)}`];
    parts.push(`Path=${options.path ?? "/"}`);
    if (options.httpOnly) parts.push("HttpOnly");
    if (options.sameSite) parts.push(`SameSite=${options.sameSite}`);
    if (options.maxAge !== undefined) parts.push(`Max-Age=${options.maxAge}`);
    if (options.secure) parts.push("Secure");
    return parts.join("; ");
  });
}
