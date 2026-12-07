import * as auth from "@/app/actions/auth";
import * as caregiver from "@/app/actions/caregiver";
import * as client from "@/app/actions/client";
import * as staff from "@/app/actions/staff";

type ActionFn = (formData: FormData) => Promise<void> | void;

const registry: Record<string, ActionFn> = {};
const names = new WeakMap<object, string>();

function register(prefix: string, mod: Record<string, unknown>) {
  for (const [key, value] of Object.entries(mod)) {
    if (typeof value !== "function") continue;
    const id = `${prefix}.${key}`;
    registry[id] = value as ActionFn;
    names.set(value as object, id);
  }
}

register("auth", auth as unknown as Record<string, unknown>);
register("caregiver", caregiver as unknown as Record<string, unknown>);
register("client", client as unknown as Record<string, unknown>);
register("staff", staff as unknown as Record<string, unknown>);

export function actionName(fn: unknown): string {
  if (!fn || typeof fn !== "function") return "";
  return names.get(fn as object) ?? "";
}

export function findAction(name: string): ActionFn | undefined {
  return registry[name];
}

export const actionNames = Object.keys(registry);
