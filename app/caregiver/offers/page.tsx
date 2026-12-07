import { Form } from "@/lib/link";
import { acceptOfferAction, declineOfferAction } from "@/app/actions/caregiver";
import { Banner, Card, Empty, SectionTitle } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { openOffers } from "@/lib/shifts";
import { fmtDateTime, hoursBetween, ksh } from "@/lib/utils";

export default async function OffersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const user = await requireRole("caregiver");
  const offers = await openOffers(user.id);
  const db = getDb();

  return (
    <div className="space-y-4">
      <SectionTitle sub="Accept and the client is asked to pay. Unpaid reservations reopen automatically.">
        Shift offers
      </SectionTitle>
      {sp.error ? <Banner tone="danger">{sp.error}</Banner> : null}

      {offers.length === 0 ? (
        <Empty>No offers waiting for you right now.</Empty>
      ) : (
        offers.map((offer) => {
          return (
            <Card key={offer.id} className="border-brand/30">
              <div className="text-sm font-semibold">{fmtDateTime(offer.start_at)}</div>
              <div className="text-xs text-muted">
                {offer.recipient_name} · {offer.address}
              </div>
              <div className="mt-2 text-sm">
                {hoursBetween(offer.start_at, offer.end_at).toFixed(1)}h ·{" "}
                <span className="font-semibold">{ksh(offer.pay_cents)}</span>
              </div>
              <div className="mt-3 flex gap-2">
                <Form action={acceptOfferAction} className="flex-1">
                  <input type="hidden" name="applicationId" value={offer.id} />
                  <button className="btn btn-primary w-full">Accept</button>
                </Form>
                <Form action={declineOfferAction}>
                  <input type="hidden" name="applicationId" value={offer.id} />
                  <button className="btn btn-ghost">Decline</button>
                </Form>
              </div>
            </Card>
          );
        })
      )}
      <p className="text-xs text-muted">
        {db ? "Offers expire two hours after they are sent." : null}
      </p>
    </div>
  );
}
