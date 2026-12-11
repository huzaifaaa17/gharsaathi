import { redirect } from "next/navigation";

/** Reports moved to the shared safety page (customers and providers). */
export default function ReportsPage() {
  redirect("/account/safety");
}
