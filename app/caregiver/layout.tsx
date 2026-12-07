import { AppShell } from "@/components/AppShell";
import { requireRole } from "@/lib/auth";
import { sweep } from "@/lib/shifts";

export default async function CaregiverLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRole("caregiver");
  await sweep();
  return await AppShell({ user, children });
}
