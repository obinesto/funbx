import SubscriptionsPageClient from "@/components/feature/SubscriptionsPage";
import { getCurrentUser } from "@/lib/authConfig";
import {
  getServerChannelInfo,
  getServerSubscriptions,
} from "@/lib/server/protectedData";
import { redirect } from "next/navigation";

export default async function SubscriptionsPage() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth?next=/subscriptions&session=invalid");
  }

  try {
    const subscriptions = await getServerSubscriptions();
    const channelData = await getServerChannelInfo(subscriptions);
    return (
      <SubscriptionsPageClient
        initialSubscriptions={subscriptions}
        initialChannelData={channelData}
      />
    );
  } catch (error) {
    console.error("Failed to preload subscriptions:", error);
    return (
      <SubscriptionsPageClient
        serverLoadError={
          error?.message || "Unable to preload subscriptions from the server."
        }
      />
    );
  }
}
