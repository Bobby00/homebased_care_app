import { AppShell } from "@/components/AppShell";
import { requireStaff } from "@/lib/auth";
import { sweep } from "@/lib/shifts";

export default async function CoordinatorLayout({ children }: { children: React.ReactNode }) {
  const user = await requireStaff();
  await sweep();
  return await AppShell({ user, children });
}
