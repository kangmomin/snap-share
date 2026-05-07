import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { FolderView } from "./_components/FolderView";

type Props = {
  params: Promise<{ folderId: string }>;
};

export default async function FolderPage({ params }: Props) {
  const session = await auth();

  if (!session) {
    redirect("/");
  }

  if (session.error === "RefreshAccessTokenError") {
    redirect("/?error=token_expired");
  }

  const { folderId } = await params;

  return <FolderView folderId={folderId} />;
}
