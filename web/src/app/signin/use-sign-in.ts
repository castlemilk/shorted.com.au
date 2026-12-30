"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuthPreconnect } from "@/hooks/use-auth-preconnect";
import { useAuthCallback } from "@/hooks/use-auth-callback";
import {
  getAdditionalUserInfo,
  signInWithEmailAndPassword,
  type User,
} from "firebase/auth";
import { trackSignupComplete } from "@/lib/signup-analytics";
import { auth as firebaseAuth } from "@/lib/firebase-client";
import { restoreFirebaseUser, signInWithGoogle } from "@/lib/firebase-sign-in";
import { clearFirebaseSession } from "@/lib/auth-session";
import { signInOnThisPage, SiteUnreachableError } from "@/lib/credentials-sign-in";
import {
  forgetRememberedLogin,
  getRememberedLogin,
  rememberLogin,
  type RememberedLogin,
} from "@/lib/remembered-login";
import { isOAuthCallback } from "./oauth-callback";

function getFirebaseErrorMessage(code: string): string {
  switch (code) {
    case "auth/invalid-email":
      return "Invalid email address.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/user-not-found":
      return "No account found with this email.";
    case "auth/wrong-password":
      return "Incorrect password.";
    case "auth/invalid-credential":
      return "Invalid email or password.";
    case "auth/too-many-requests":
      return "Too many attempts. Please try again later.";
    case "auth/popup-closed-by-user":
      return "Sign-in was cancelled. Please try again.";
    case "auth/popup-blocked":
      return "Pop-up was blocked by your browser. Please allow pop-ups for this site.";
    default:
      return "Failed to sign in. Please try again.";
  }
}

/** Everything /signin does, for both looks: the drawing is all that differs. */
export function useSignIn() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { callbackUrl, ready: callbackReady } = useAuthCallback(
    searchParams.get("callbackUrl"),
  );
  const { status } = useSession();

  const isOAuthFlow = isOAuthCallback(callbackUrl);
  // In the address, so that Back returns to the sign-in form with what was typed.
  const isResetting = searchParams.get("reset") === "1";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState<
    "google" | "password" | "resume" | "forget" | null
  >(null);
  const [remembered, setRemembered] = useState<RememberedLogin | null>(null);
  const [restoredUser, setRestoredUser] = useState<User | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const restoreGeneration = useRef(0);
  const isBusy = pending !== null;
  useAuthPreconnect();

  useEffect(() => {
    let active = true;
    const generation = restoreGeneration.current;
    const lastLogin = getRememberedLogin();
    if (lastLogin) {
      setRemembered(lastLogin);
      setEmail(lastLogin.email);
    }
    // Restore through Firebase's persistence API while the form is idle.
    // Nothing is authenticated with Shorted until the user chooses Continue.
    void restoreFirebaseUser()
      .then((user) => {
        if (!active || generation !== restoreGeneration.current) return;
        if (user) setRestoredUser(user);
        if (!lastLogin && user?.email) {
          setRemembered({
            email: user.email,
            name: user.displayName,
            image: user.photoURL,
            method: user.providerData.some(
              (provider) => provider.providerId === "google.com",
            )
              ? "google"
              : "password",
          });
          setEmail((current) => (current ? current : (user.email ?? "")));
        }
      })
      .catch(() => {
        /* A failed restore leaves the normal login available. */
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    // Someone signed in may still want a new password.
    if (
      callbackReady &&
      status === "authenticated" &&
      !busy.current &&
      !isResetting
    )
      router.replace(callbackUrl);
  }, [status, callbackUrl, callbackReady, router, isResetting]);

  // Back from the reset form: its own field is gone, and a keyboard would be left nowhere.
  const wasResetting = useRef(isResetting);
  useEffect(() => {
    if (wasResetting.current && !isResetting) {
      document.querySelector<HTMLInputElement>("#email")?.focus();
    }
    wasResetting.current = isResetting;
  }, [isResetting]);

  const completeSignIn = () => {
    // signIn(redirect:false) already refreshes the shared NextAuth session.
    router.replace(callbackUrl);
    router.refresh();
  };

  const signInFirebaseUser = async (
    user: User,
    method: RememberedLogin["method"],
    isNewUser = false,
  ) => {
    const idToken = await user.getIdToken();
    const result = await signInOnThisPage({
      idToken,
      email: user.email,
      callbackUrl,
    });
    if (!result?.ok || result.error) {
      throw new Error("Authentication failed. Please try again.");
    }
    if (user.email)
      rememberLogin({
        email: user.email,
        name: user.displayName,
        image: user.photoURL,
        method,
      });
    if (isNewUser && method === "google") {
      trackSignupComplete("google", { surface: "/signin", callbackUrl });
    }
    completeSignIn();
  };

  const handleGoogleSignIn = async (
    emailHint?: string,
    chooseAccount = false,
  ) => {
    if (busy.current) return;
    busy.current = true;
    setPending("google");
    setError(null);

    try {
      // Open immediately in this click, preserving the browser's popup permission.
      const credential = await signInWithGoogle({ emailHint, chooseAccount });
      const isNewUser = getAdditionalUserInfo(credential)?.isNewUser === true;
      await signInFirebaseUser(credential.user, "google", isNewUser);
    } catch (err: unknown) {
      const code = (err as { code?: string }).code;
      if (err instanceof SiteUnreachableError) {
        setError(err.message);
      } else if (code === "auth/account-exists-with-different-credential") {
        setError(
          "An account already exists with this email using a different sign-in method.",
        );
      } else if (code) {
        setError(getFirebaseErrorMessage(code));
      } else {
        setError("Failed to sign in with Google. Please try again.");
      }
    } finally {
      busy.current = false;
      setPending(null);
    }
  };

  const handleContinue = async () => {
    if (!remembered || busy.current) return;
    // A different tab may have ended or switched the restored Firebase session.
    const currentUser = firebaseAuth?.currentUser;
    if (
      !currentUser ||
      currentUser.uid !== restoredUser?.uid ||
      currentUser.email?.toLowerCase() !== remembered.email.toLowerCase()
    ) {
      if (remembered.method === "google") {
        // No await before the popup. The idle restore is already complete or
        // the standard Google flow remains available while it settles.
        void handleGoogleSignIn(remembered.email);
      } else {
        setEmail(remembered.email);
        setError(null);
        passwordInput.current?.focus();
      }
      return;
    }
    busy.current = true;
    setPending("resume");
    setError(null);
    try {
      await signInFirebaseUser(currentUser, remembered.method);
    } catch (err: unknown) {
      // Neither says anything about the session, which is still there for the next try.
      if (
        err instanceof SiteUnreachableError ||
        (err as { code?: string }).code === "auth/network-request-failed"
      ) {
        setError(new SiteUnreachableError().message);
        return;
      }
      setRestoredUser(null);
      setError(
        "Your saved session has expired. Continue with Google or enter your password.",
      );
    } finally {
      busy.current = false;
      setPending(null);
    }
  };

  const handleForget = async () => {
    if (busy.current) return;
    busy.current = true;
    setPending("forget");
    restoreGeneration.current += 1;
    forgetRememberedLogin();
    setRemembered(null);
    setRestoredUser(null);
    setEmail("");
    setPassword("");
    setError(null);
    try {
      await clearFirebaseSession();
    } catch {
      setError(
        "The account shortcut was removed, but the saved session could not be cleared. Clear this site's browser data to remove it.",
      );
    } finally {
      busy.current = false;
      setPending(null);
    }
  };

  const handleCredentialsSignIn = async (
    e: React.FormEvent<HTMLFormElement>,
  ) => {
    e.preventDefault();
    if (busy.current) return;
    // Read the DOM so Chrome/password managers that fill without a React
    // change event still submit the credentials the visitor can see.
    const fields = new FormData(e.currentTarget);
    const submittedEmail = String(fields.get("email") ?? "").trim();
    const submittedPassword = String(fields.get("password") ?? "");
    busy.current = true;
    setPending("password");
    setError(null);
    let firebaseErrorCode: string | undefined;
    try {
      if (!submittedEmail || !submittedPassword) {
        setError("Please enter both email and password.");
        return;
      }
      if (firebaseAuth) {
        try {
          const credential = await signInWithEmailAndPassword(
            firebaseAuth,
            submittedEmail,
            submittedPassword,
          );
          await signInFirebaseUser(credential.user, "password");
          return;
        } catch (err: unknown) {
          firebaseErrorCode = (err as { code?: string }).code;
          if (!firebaseErrorCode) throw err;
        }
      }
      // Preserve the server-gated E2E path on local and preview deployments.
      const result = await signInOnThisPage({
        email: submittedEmail,
        password: submittedPassword,
        callbackUrl,
      });
      if (!result?.ok || result.error) {
        setError(
          firebaseErrorCode
            ? getFirebaseErrorMessage(firebaseErrorCode)
            : "Invalid email or password.",
        );
      } else {
        rememberLogin({ email: submittedEmail, method: "password" });
        completeSignIn();
      }
    } catch (err: unknown) {
      setError(
        err instanceof SiteUnreachableError
          ? err.message
          : "Failed to sign in. Please try again.",
      );
    } finally {
      busy.current = false;
      setPending(null);
    }
  };

  return {
    callbackUrl,
    isOAuthFlow,
    isResetting,
    email,
    setEmail,
    password,
    setPassword,
    pending,
    remembered,
    showPassword,
    setShowPassword,
    error,
    passwordInput,
    isBusy,
    handleGoogleSignIn,
    handleContinue,
    handleForget,
    handleCredentialsSignIn,
  };
}
