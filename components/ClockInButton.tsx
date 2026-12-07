import { Form } from "@/lib/link";

/**
 * The button submits device coordinates with the form. The page script fills
 * `lat`/`lng` from the Geolocation API before submitting (see server shell).
 */
export function ClockInButton({
  action,
  shiftId,
}: {
  action: (formData: FormData) => void | Promise<void>;
  shiftId: string;
}) {
  return (
    <Form action={action} className="space-y-2" data-clockin="1">
      <input type="hidden" name="shiftId" value={shiftId} />
      <input type="hidden" name="lat" />
      <input type="hidden" name="lng" />
      <button type="submit" className="btn btn-primary w-full">
        Clock in at this address
      </button>
      <p className="text-center text-xs text-muted">
        Your location is recorded with the time to confirm you are on site.
      </p>
    </Form>
  );
}
