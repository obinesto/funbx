import { dehydrate, HydrationBoundary, QueryClient } from "@tanstack/react-query";
import SavedVideosPageClient from "@/components/feature/SavedVideosPage";
import { getCurrentUser } from "@/lib/authConfig";
import { getServerSavedVideos } from "@/lib/server/protectedData";
import { redirect } from "next/navigation";

export default async function SavedVideosPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth?next=/saved-videos&session=invalid");
  }

  try {
    const queryClient = new QueryClient();
    const videos = await getServerSavedVideos(queryClient);
    return (
      <HydrationBoundary state={dehydrate(queryClient)}>
        <SavedVideosPageClient initialVideos={videos} />
      </HydrationBoundary>
    );
  } catch (error) {
    console.error("Failed to preload saved videos:", error);
    return (
      <SavedVideosPageClient
        serverLoadError={
          error?.message || "Unable to preload saved videos from the server."
        }
      />
    );
  }
}
