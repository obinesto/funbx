import HomeFeedClient from "@/components/feature/HomePage";
import { getHomeFeed } from "@/lib/server/youtube";

export const revalidate = 300;

export default async function Home() {
  try {
    const feed = await getHomeFeed(revalidate);
    return <HomeFeedClient {...feed} />;
  } catch (error) {
    console.error("Failed to fetch initial feed videos:", error);
    return <HomeFeedClient />;
  }
}
