import { Button } from "./Button";
import { Logo } from "./Logo";
import { IconButton, PhoneShell, TopBar } from "./PhoneShell";
import { Rook } from "./Rook";
import type { ReactNode } from "react";

export function Flow({
  back,
  board,
  heading,
  children,
}: {
  back?: string;
  board?: ReactNode;
  heading?: ReactNode;
  children: ReactNode;
}) {
  return (
    <PhoneShell className={board ? "wide" : ""}>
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
      {board ? (
        <BoardLayout board={board} heading={heading}>
          {children}
        </BoardLayout>
      ) : (
        <main className="flow">{children}</main>
      )}
    </PhoneShell>
  );
}
// On phones the heading comes before the board. On desktop it heads the controls.
export function BoardLayout({
  board,
  heading,
  children,
}: {
  board: ReactNode;
  heading: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="flow board-layout">
      <div className="board-stage">{board}</div>
      <div className="board-controls">
        <div className="board-heading">{heading}</div>
        {children}
      </div>
    </main>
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
