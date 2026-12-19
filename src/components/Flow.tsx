import { Button } from "./Button";
import { Logo } from "./Logo";
import { IconButton, PhoneShell, TopBar } from "./PhoneShell";
import { Rook } from "./Rook";
import type { ReactNode } from "react";

export function Flow({
  back,
  children,
}: {
  back?: string;
  children: ReactNode;
}) {
  return (
    <PhoneShell>
      <TopBar
        center={<Logo />}
        left={
          back && (
            <IconButton label="Back" href={back}>
              ←
            </IconButton>
          )
        }
      />
      <main className="flow">{children}</main>
    </PhoneShell>
  );
}
export function Notice({
  title,
  children,
  href = "/",
  action = "Go home",
}: {
  title: string;
  children?: ReactNode;
  href?: string;
  action?: string;
}) {
  return (
    <Flow>
      <div className="my-auto space-y-5 text-center">
        <Rook size={112} color="violet" eyes="wow" className="mx-auto" />
        <h1 className="title">
          <em>{title}</em>
        </h1>
        <div className="sub">{children}</div>
        <Button href={href}>{action}</Button>
      </div>
    </Flow>
  );
}
export function Feedback({ error }: { error: string }) {
  return error ? (
    <p className="feedback" role="alert">
      {error}
    </p>
  ) : null;
}
export function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Try again.";
}
