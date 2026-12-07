import { AppShell } from "@/components/AppShell";
import { requireRole } from "@/lib/auth";
import { sweep } from "@/lib/shifts";

export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole("client", "agent");
  await sweep();
  return await AppShell({ user, children });
}
