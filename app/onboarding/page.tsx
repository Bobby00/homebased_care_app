import Link from "@/lib/link";
import { redirect } from "@/lib/nav";
import { getSessionUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { Onboarding } from "@/components/Onboarding";

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; welcome?: string }>;
}) {
  const sp = await searchParams;
  const user = await getSessionUser();
  if (!user) redirect("/signin");

  const role = sp.role ?? (user.roles.includes("caregiver") ? "caregiver" : "client");

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <Onboarding role={role as "client" | "caregiver"} welcome={true} />
      <div className="mt-6 text-center">
        <Link
          href={role === "caregiver" ? "/caregiver" : "/client"}
          className="text-xs text-muted underline"
        >
          Skip to dashboard
        </Link>
      </div>
    </div>
  );
}