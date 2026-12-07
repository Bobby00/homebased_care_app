import { type ReactNode } from "react";

export function ConfirmSubmit({
  message,
  children,
  className = "btn btn-ghost",
}: {
  message: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button type="submit" className={className} data-confirm={message}>
      {children}
    </button>
  );
}
