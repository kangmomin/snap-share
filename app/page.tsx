import { auth } from "@/lib/auth";
import { HomeClient } from "./_components/HomeClient";

export default async function HomePage() {
  const session = await auth();
  return <HomeClient session={session} />;
}
