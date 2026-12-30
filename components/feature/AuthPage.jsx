"use client";
import { useState, useEffect, useRef, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import authStore from "@/store/authStore";
import BrandLogo from "@/components/global/BrandLogo";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Mail, Lock, User, Loader2 } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const getSafeNextPath = (nextPath) => {
  if (!nextPath || !nextPath.startsWith("/") || nextPath.startsWith("//")) {
    return "/";
  }
  // Resolve backslashes and dot segments before checking for external redirects
  // and paths that would send the user straight back to sign-in.
  const destination = new URL(nextPath, "https://funbx.invalid");
  if (destination.origin !== "https://funbx.invalid" ||
      destination.pathname === "/auth" || destination.pathname.startsWith("/auth/")) {
    return "/";
  }
  return nextPath;
};

export default function Auth() {
  const [formData, setFormData] = useState({
    email: "",
    password: "",
    confirmPassword: "",
    username: "",
  });
  const [isSignUp, setIsSignUp] = useState(false);
  const [submitLoader, setSubmitLoader] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const {
    loginWithEmail,
    signUpWithEmail,
    loginWithGoogle,
    error,
    isAuthenticated,
    sessionSynced,
    refreshSession,
    clearError: clearStoreError,
  } = authStore();
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = getSafeNextPath(searchParams.get("next"));
  const needsRepair = searchParams.get("session") === "invalid";
  const [isNavigating, startNavigation] = useTransition();
  const [completedAttempt, setCompletedAttempt] = useState(null);
  const redirectStarted = useRef(null);
  const retriedDestination = useRef(null);
  const signedInHere = useRef(false);

  useEffect(() => {
    if (!isAuthenticated) {
      redirectStarted.current = null;
      retriedDestination.current = null;
      signedInHere.current = false;
      return;
    }
    if (submitLoader || errorMessage || isNavigating) return;
    const attempt = needsRepair ? `invalid:${nextPath}` : nextPath;
    // A rejected cookie can redirect back to the same mounted sign-in page.
    // Check the completed transition as well as the marker across remounts.
    const returnedToSignIn = completedAttempt === attempt;
    if (redirectStarted.current === attempt && !returnedToSignIn) return;
    redirectStarted.current = attempt;

    const finishAuthenticatedRedirect = async () => {
      const triedRepair = needsRepair &&
        sessionStorage.getItem("funbx-session-repair") === nextPath;
      if (returnedToSignIn || (triedRepair && !signedInHere.current)) {
        // A completed transition alone cannot tell us whether the server accepted
        // the cookie. Check it only when navigation appears to have failed.
        const { user } = authStore.getState();
        const response = await fetch("/api/session", { cache: "no-store" });
        if (authStore.getState().user !== user || window.location.pathname !== "/auth") return;
        if (response.status === 401) {
          sessionStorage.removeItem("funbx-session-repair");
          await authStore.getState().logout();
          setErrorMessage("Please sign in again. Make sure your browser allows cookies.");
          return;
        }
        if (!response.ok || (await response.json()).uid !== user?.uid) {
          throw new Error("Unable to verify your session.");
        }
        if (retriedDestination.current === nextPath) {
          setErrorMessage("You’re signed in, but we couldn’t open your page. Please try again.");
          return;
        }
        retriedDestination.current = nextPath;
        router.refresh();
      } else {
        if (needsRepair) sessionStorage.setItem("funbx-session-repair", nextPath);
        const repair = needsRepair && !signedInHere.current;
        if (navigator.onLine && (repair || !sessionSynced)) {
          const synced = await refreshSession(undefined, repair);
          if (!synced) return;
        }
      }
      startNavigation(() => {
        router.replace(nextPath);
        setCompletedAttempt(attempt);
      });
    };

    finishAuthenticatedRedirect().catch(() => {
      setErrorMessage("Unable to renew your session. Please sign in again.");
    });
  }, [
    isAuthenticated,
    nextPath,
    refreshSession,
    router,
    sessionSynced,
    needsRepair,
    submitLoader,
    errorMessage,
    isNavigating,
    completedAttempt,
  ]);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    redirectStarted.current = null;
    retriedDestination.current = null;
    setCompletedAttempt(null);
    clearStoreError();
    setSubmitLoader(true);
    setErrorMessage("");

    if (isSignUp && formData.password !== formData.confirmPassword) {
      setErrorMessage("Passwords do not match");
      toast.error("Passwords do not match");
      setSubmitLoader(false);
      return;
    }

    try {
      if (isSignUp) {
        await signUpWithEmail(formData);
        toast.success("Account created. Sign in to continue.");
        setIsSignUp(false);
        setFormData((current) => ({
          email: current.email,
          password: "",
          confirmPassword: "",
          username: "",
        }));
        return;
      } else {
        await loginWithEmail(formData.email, formData.password);
        signedInHere.current = true;
        toast.success("Signed in successfully.");
      }
    } catch (err) {
      setErrorMessage(err.message || "Authentication failed");
      toast.error(err.message || "Authentication failed");
    } finally {
      setSubmitLoader(false);
    }
  };

  const handleGoogleLogin = async () => {
    redirectStarted.current = null;
    retriedDestination.current = null;
    setCompletedAttempt(null);
    clearStoreError();
    setSubmitLoader(true);
    setErrorMessage("");
    try {
      const didLogin = await loginWithGoogle();
      if (didLogin === false) {
        throw new Error(error || "Authentication failed");
      }
      signedInHere.current = true;
      toast.success("Signed in with Google.");
    } catch (err) {
      setErrorMessage(err.message || "Authentication failed");
      toast.error(err.message || "Authentication failed");
    } finally {
      setSubmitLoader(false);
    }
  };

  if (isAuthenticated && !errorMessage) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center bg-background">
        <div className="text-center">
          <Loader2 className="mx-auto mb-3 h-6 w-6 animate-spin text-customRed" />
          <p className="text-sm text-muted-foreground">
            {sessionSynced || !navigator.onLine
              ? "Taking you back to your page..."
              : "Finishing sign in..."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[70vh] items-center justify-center bg-background">
      <div className="w-full max-w-md">
        <div className="flex justify-center py-4">
          <BrandLogo size="md" />
        </div>

        <Card>
          <CardHeader className="space-y-1">
            <CardTitle className="text-2xl font-bold tracking-tight text-center">
              {isSignUp ? "Create an account" : "Sign in to your account"}
            </CardTitle>
            <CardDescription className="text-center">
              {isSignUp
                ? "Enter your details below to create your account"
                : "Enter your email below to login to your account"}
            </CardDescription>
          </CardHeader>

          <form onSubmit={handleSubmit}>
            <CardContent className="grid gap-4">
              {errorMessage && (
                <p role="alert" className="text-sm text-destructive">{errorMessage}</p>
              )}
              {isSignUp && (
                <div className="space-y-2">
                  <Label htmlFor="username">Username</Label>
                  <div className="relative">
                    <User className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="username"
                      name="username"
                      type="text"
                      required={isSignUp}
                      value={formData.username}
                      onChange={handleChange}
                      className="pl-10"
                      placeholder="JohnDoe"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="email">Email Address</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    required
                    value={formData.email}
                    onChange={handleChange}
                    className="pl-10"
                    placeholder="john@example.com"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Password</Label>
                  {!isSignUp && (
                    <Link
                      href="/auth/reset-password"
                      className="text-sm text-muted-foreground hover:text-primary"
                    >
                      Forgot password?
                    </Link>
                  )}
                </div>
                <div className="relative">
                  <Lock className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="password"
                    name="password"
                    type="password"
                    required
                    value={formData.password}
                    onChange={handleChange}
                    className="pl-10"
                    placeholder="••••••••"
                  />
                </div>
              </div>

              {isSignUp && (
                <div className="space-y-2">
                  <Label htmlFor="confirmPassword">Confirm Password</Label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="confirmPassword"
                      name="confirmPassword"
                      type="password"
                      required={isSignUp}
                      value={formData.confirmPassword}
                      onChange={handleChange}
                      className="pl-10"
                      placeholder="••••••••"
                    />
                  </div>
                </div>
              )}

              <Button
                type="submit"
                className="w-full bg-customRed hover:bg-customRed/90"
                disabled={submitLoader}
              >
                {submitLoader ? (
                  <span className="flex items-center justify-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {isSignUp ? "Creating account..." : "Signing in..."}
                  </span>
                ) : isSignUp ? (
                  "Create Account"
                ) : (
                  "Sign In"
                )}
              </Button>

              <div className="relative">
                <div className="absolute inset-0 flex items-center">
                  <Separator className="w-full" />
                </div>
                <div className="relative flex justify-center text-xs uppercase">
                  <span className="bg-card px-2 text-muted-foreground">
                    Or continue with
                  </span>
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={handleGoogleLogin}
                disabled={submitLoader}
              >
                Continue with Google
              </Button>
            </CardContent>
          </form>

          <CardFooter>
            <Button
              type="button"
              variant="link"
              className="w-full"
              onClick={() => {
                setIsSignUp(!isSignUp);
                setFormData({
                  email: "",
                  password: "",
                  confirmPassword: "",
                  username: "",
                });
                setErrorMessage("");
              }}
            >
              {isSignUp
                ? "Already have an account? Sign In"
                : "Don't have an account? Sign Up"}
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
