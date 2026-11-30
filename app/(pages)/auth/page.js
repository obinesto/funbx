import AuthPageClient from "@/components/feature/AuthPage";
import { Suspense } from "react";

export default function Auth() {
  return (
    <Suspense fallback={null}>
      <AuthPageClient />
    </Suspense>
  );
}
