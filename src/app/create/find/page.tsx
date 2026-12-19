import { redirect } from "next/navigation";
export default function Page() {
  redirect("/create/import?source=chesscom");
}
