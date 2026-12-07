import { redirect } from "@/lib/nav";
import { getSessionUser, hasRole, homePath, type Role, type SessionUser } from "./session";

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/signin");
  return user;
}

export async function requireRole(...roles: Role[]): Promise<SessionUser> {
  const user = await requireUser();
  if (!roles.some((r) => user.roles.includes(r))) redirect(homePath(user));
  return user;
}

export async function requireStaff(): Promise<SessionUser> {
  const user = await requireUser();
  if (!hasRole(user, "coordinator", "admin")) redirect(homePath(user));
  return user;
}

export function backWithError(path: string, message: string) {
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}
