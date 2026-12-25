"use client";
import { Button } from "./Button";
import { Logo } from "./Logo";
import { IconButton, PhoneShell, TopBar } from "./PhoneShell";
import { Rook } from "./Rook";
import type { ReactNode } from "react";
import { errorAction } from "@/lib/errors";
import { signInHref } from "@/lib/navigation";

export function Flow({
  back,
  board,
  heading,
  wide,
  className = "",
  children,
}: {
  back?: string;
  board?: ReactNode;
  heading?: ReactNode;
  wide?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <PhoneShell className={((board || wide ? "wide " : "") + className).trim()}>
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
  if (!error) return null;
  const action = errorAction(error);
  return (
    <div className="feedback" role="alert">
      <p>{error}</p>
      {action === "signIn" && (
        <a className="feedback-action" href={signInHref("/sign-in", location.pathname)}>
          Sign in
        </a>
      )}
      {action === "pgn" && (
        <a className="feedback-action" href="/create/import?source=pgn">
          Paste PGN instead
        </a>
      )}
      {action === "retry" && (
        <button type="button" className="feedback-action" onClick={() => location.reload()}>
          Refresh
        </button>
      )}
    </div>
  );
}
