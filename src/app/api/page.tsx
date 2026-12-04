import { redirect } from "next/navigation";

export default function ApiRootRedirectPage() {
  redirect("/docs/api");
}
