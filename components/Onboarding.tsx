import { Link } from "@/lib/link";

type Slide = {
  title: string;
  body: string;
  icon?: string;
};

const CLIENT_SLIDES: Slide[] = [
  {
    icon: "🏠",
    title: "Care you can book. Shifts caregivers can count on.",
    body: "Zamu connects families, agents and vetted caregivers. Every shift is prepaid before it is confirmed, every visit is tracked, and every caregiver is paid automatically after approval.",
  },
  {
    icon: "📋",
    title: "How a shift works",
    body: "1. Post a shift — Pick a care recipient, date, skills and rate.\n2. Choose a caregiver — See verified applicants with ratings and distance.\n3. Pay to confirm — M-Pesa holds the money. The shift is only confirmed when it lands.\n4. Care happens — GPS clock-in, visit checklist, vitals and notes.\n5. Approve and pay out — Approve the visit; we pay the caregiver within 24 hours.",
  },
  {
    icon: "🛡",
    title: "Built-in safeguards",
    body: "• Verified roster — ID, good conduct, training and licences checked.\n• Prepaid, always — No caregiver works an unpaid shift.\n• GPS clock-in — Visits are timestamped and geofenced.\n• SOS and reporting — One tap shares live location.",
  },
  {
    icon: "👥",
    title: "Roles in your care team",
    body: "• Client / family — Book care, view caregivers, make payments\n• Caregiver — Apply for shifts, clock in/out, view earnings\n• Coordinator — Manage queue, view incidents, handle payouts\n• Agent — Book shifts on behalf of clients",
  },
  {
    icon: "✅",
    title: "Getting started",
    body: "1. Sign in with your Kenyan phone number\n2. Choose your role (client, caregiver, or agent)\n3. If caregiver: submit documents for review\n4. If client: post your first shift\n5. Track shifts and payments in real-time",
  },
];

const CAREGIVER_SLIDES: Slide[] = [
  {
    icon: "💰",
    title: "Get paid for care you provide",
    body: "Apply for shifts, clock in with GPS, and get paid automatically after client approval. Your wallet holds funds. After the client approves the visit, we pay you within 24 hours.",
  },
  {
    icon: "📋",
    title: "How it works",
    body: "1. Apply for shifts — Browse posted shifts and submit applications.\n2. Clock in at start — GPS verifies your location at the visit time.\n3. Complete the visit — Check off tasks, record vitals and notes.\n4. Get paid — Client approves; payment queued within 24 hours.",
  },
  {
    icon: "🛡",
    title: "Safeguards for caregivers",
    body: "• No unpaid work — Money is held before care starts.\n• GPS protected — Visits are timestamped and geofenced.\n• SOS button — One tap shares live location for safety.\n• Transparent ratings — Both sides rate each other after each shift.",
  },
  {
    icon: "📄",
    title: "Requirements to start",
    body: "• Active caregiver profile (documents reviewed by coordinator)\n• Valid national ID / good conduct certificate\n• Registered phone number (Kenyan format)\n• Available days/times specified in profile\n• Minimum hourly rate set in profile",
  },
  {
    icon: "✅",
    title: "Getting started",
    body: "1. Sign in with your Kenyan phone number\n2. Select role: Caregiver — I want shifts\n3. Fill out your profile: skills, availability, hourly rate\n4. Submit documents for review\n5. Once approved: browse shifts and apply!",
  },
];

export function Onboarding({
  role = "client",
  onClose,
  welcome = false,
}: {
  role?: "client" | "caregiver";
  onClose?: () => void;
  welcome?: boolean;
}) {
  const slides = role === "caregiver" ? CAREGIVER_SLIDES : CLIENT_SLIDES;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="card w-full max-w-md p-0">
        <div className="px-6 py-8 text-center">
          <div className="mb-4 text-5xl">{slides[0].icon}</div>
          <h2 className="text-xl font-semibold tracking-tight">{slides[0].title}</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted whitespace-pre-line">
            {slides[0].body}
          </p>
        </div>
        <div className="flex items-center justify-between border-t border-line px-6 py-3">
          <span className="text-xs text-muted">1 of {slides.length}</span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              if (onClose) onClose();
            }}
          >
            {welcome ? "Get started" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}