import { type ReactNode } from "react";
import { actionName } from "./actions-registry";

type AnyProps = Record<string, unknown> & {
  href: string;
  children?: ReactNode;
  className?: string;
  target?: string;
  rel?: string;
};

export function Link({ href, children, ...rest }: AnyProps) {
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}

export default Link;

type FormProps = Record<string, unknown> & {
  action: (...args: never[]) => unknown;
  encType?: string;
  children?: ReactNode;
  className?: string;
  id?: string;
};

/**
 * Forms post back to the current URL with a hidden action id; the server
 * dispatches to the matching server function. Mirrors `<form action={fn}>`.
 */
export function Form({ action, children, encType, ...rest }: FormProps) {
  const name = actionName(action as unknown as (...args: never[]) => unknown);
  return (
    <form method="post" action="" encType={(encType as string | undefined) ?? "application/x-www-form-urlencoded"} {...rest}>
      <input type="hidden" name="__action" value={name} />
      {children}
    </form>
  );
}
