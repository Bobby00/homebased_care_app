/** Navigation primitives that replace next/navigation. */

export class RedirectSignal extends Error {
  to: string;
  constructor(to: string) {
    super(`redirect:${to}`);
    this.to = to;
  }
}

export class NotFoundSignal extends Error {
  constructor() {
    super("not-found");
  }
}

export function redirect(to: string): never {
  throw new RedirectSignal(to);
}

export function notFound(): never {
  throw new NotFoundSignal();
}

/** Rendering is per-request, so revalidation is a no-op. */
export function revalidatePath(_path?: string) {
  return;
}

export function revalidateTag(_tag?: string) {
  return;
}
