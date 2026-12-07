/**
 * M-Pesa rail.
 *
 * `MPESA_PROVIDER=simulator` (default) issues a fake STK prompt that the UI can
 * settle from the device, so the whole prepay → hold → payout path is testable
 * without Safaricom credentials.
 *
 * `MPESA_PROVIDER=daraja` calls the real endpoints. It needs consumer key,
 * consumer secret, passkey and shortcode, and a public HTTPS callback URL.
 * Request/response shapes below mirror Daraja so switching is config only.
 */

export type StkInitiation = {
  merchantRequestId: string;
  checkoutRequestId: string;
  customerMessage: string;
};

export type ParsedCallback = {
  checkoutRequestId: string;
  merchantRequestId: string | null;
  resultCode: string;
  resultDesc: string;
  receipt: string | null;
  amountCents: number | null;
  phone: string | null;
};

export function providerName(): "simulator" | "daraja" {
  return process.env.MPESA_PROVIDER === "daraja" ? "daraja" : "simulator";
}

function fakeId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

export async function initiateStk(input: {
  amountCents: number;
  phone: string;
  reference: string;
  description: string;
  callbackUrl: string;
}): Promise<StkInitiation> {
  if (providerName() === "simulator") {
    return {
      merchantRequestId: fakeId("MR"),
      checkoutRequestId: fakeId("ws_CO"),
      customerMessage:
        "Success. Request accepted for processing (simulated M-Pesa prompt).",
    };
  }

  const key = process.env.DARAJA_CONSUMER_KEY;
  const secret = process.env.DARAJA_CONSUMER_SECRET;
  const passkey = process.env.DARAJA_PASSKEY;
  const shortcode = process.env.DARAJA_SHORTCODE;
  if (!key || !secret || !passkey || !shortcode) {
    throw new Error(
      "Daraja credentials are missing. Set DARAJA_CONSUMER_KEY, DARAJA_CONSUMER_SECRET, DARAJA_PASSKEY and DARAJA_SHORTCODE, or use MPESA_PROVIDER=simulator.",
    );
  }

  const base =
    process.env.DARAJA_ENV === "production"
      ? "https://api.safaricom.co.ke"
      : "https://sandbox.safaricom.co.ke";

  const tokenRes = await fetch(`${base}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${btoa(`${key}:${secret}`)}` },
    cache: "no-store",
  });
  if (!tokenRes.ok) throw new Error(`Daraja auth failed (${tokenRes.status})`);
  const { access_token } = (await tokenRes.json()) as { access_token: string };

  const timestamp = new Date()
    .toISOString()
    .replace(/[-:TZ.]/g, "")
    .slice(0, 14);
  const password = btoa(`${shortcode}${passkey}${timestamp}`);

  const res = await fetch(`${base}/mpesa/stkpush/v1/processrequest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: "CustomerPayBillOnline",
      Amount: Math.max(1, Math.round(input.amountCents / 100)),
      PartyA: input.phone,
      PartyB: shortcode,
      PhoneNumber: input.phone,
      CallBackURL: input.callbackUrl,
      AccountReference: input.reference.slice(0, 12),
      TransactionDesc: input.description.slice(0, 60),
    }),
    cache: "no-store",
  });
  const data = (await res.json()) as {
    MerchantRequestID?: string;
    CheckoutRequestID?: string;
    CustomerMessage?: string;
    errorMessage?: string;
  };
  if (!data.CheckoutRequestID) {
    throw new Error(data.errorMessage ?? `STK push failed (${res.status})`);
  }
  return {
    merchantRequestId: data.MerchantRequestID ?? "",
    checkoutRequestId: data.CheckoutRequestID,
    customerMessage: data.CustomerMessage ?? "",
  };
}

/** Daraja's callback envelope, as sent to the callback URL. */
export function simulatedCallback(input: {
  checkoutRequestId: string;
  resultCode: string;
  resultDesc: string;
  receipt?: string | null;
  amountCents?: number | null;
  phone?: string | null;
}) {
  const success = input.resultCode === "0";
  return {
    Body: {
      stkCallback: {
        MerchantRequestID: `MR-${input.checkoutRequestId}`,
        CheckoutRequestID: input.checkoutRequestId,
        ResultCode: Number(input.resultCode),
        ResultDesc: input.resultDesc,
        ...(success
          ? {
              CallbackMetadata: {
                Item: [
                  { Name: "Amount", Value: (input.amountCents ?? 0) / 100 },
                  { Name: "MpesaReceiptNumber", Value: input.receipt ?? "" },
                  { Name: "TransactionDate", Value: Number(Date.now().toString().slice(0, 14)) },
                  { Name: "PhoneNumber", Value: Number(input.phone ?? "254700000000") },
                ],
              },
            }
          : {}),
      },
    },
  };
}

export function parseStkCallback(body: unknown): ParsedCallback | null {
  const cb = (body as { Body?: { stkCallback?: Record<string, unknown> } })?.Body?.stkCallback;
  if (!cb || typeof cb.CheckoutRequestID !== "string") return null;
  const items =
    ((cb.CallbackMetadata as { Item?: { Name: string; Value: unknown }[] } | undefined)?.Item) ?? [];
  const pick = (name: string) => items.find((i) => i.Name === name)?.Value;
  const amount = pick("Amount");
  return {
    checkoutRequestId: cb.CheckoutRequestID,
    merchantRequestId: typeof cb.MerchantRequestID === "string" ? cb.MerchantRequestID : null,
    resultCode: String(cb.ResultCode ?? ""),
    resultDesc: String(cb.ResultDesc ?? ""),
    receipt: pick("MpesaReceiptNumber") ? String(pick("MpesaReceiptNumber")) : null,
    amountCents: typeof amount === "number" ? Math.round(amount * 100) : null,
    phone: pick("PhoneNumber") ? String(pick("PhoneNumber")) : null,
  };
}

export function fakeReceipt(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let out = "S";
  for (let i = 0; i < 9; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}
