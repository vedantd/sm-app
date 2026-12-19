import type { ReactNode } from "react";

export const CONTACT_EMAIL = "vedantdalvi20@gmail.com";

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel space-y-2 text-left [&_li]:ml-5 [&_li]:list-disc [&_li]:mt-1">
      <h2 className="text-lg font-extrabold">{title}</h2>
      <div className="font-medium leading-relaxed">{children}</div>
    </section>
  );
}
