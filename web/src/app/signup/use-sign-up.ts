"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuthPreconnect } from "@/hooks/use-auth-preconnect";
import { useAuthCallback } from "@/hooks/use-auth-callback";
import {
  createUserWithEmailAndPassword,
  updateProfile,
  getAdditionalUserInfo,
} from "firebase/auth";
import { trackSignupComplete, type SignupMethod } from "@/lib/signup-analytics";
import { auth as firebaseAuth } from "@/lib/firebase-client";
import { signInWithGoogle } from "@/lib/firebase-sign-in";
import { rememberLogin } from "@/lib/remembered-login";
import {
  assertSiteAnswers,
  signInOnThisPage,
  SiteUnreachableError,
} from "@/lib/credentials-sign-in";

function getFirebaseErrorMessage(code: string): string {
  switch (code) {
    case "auth/email-already-in-use":
      return "An account with this email already exists.";
    case "auth/invalid-email":
      return "Invalid email address.";
    case "auth/weak-password":
      return "Password should be at least 6 characters.";
    case "auth/operation-not-allowed":
      return "Email/password sign up is not enabled.";
    case "auth/too-many-requests":
      return "Too many attempts. Please try again later.";
    case "auth/popup-closed-by-user":
      return "Sign-up was cancelled. Please try again.";
    case "auth/popup-blocked":
      return "Pop-up was blocked by your browser. Please allow pop-ups for this site.";
    default:
      return "Failed to create account. Please try again.";
  }
}

/** Everything /signup does, for both looks: the drawing is all that differs. */
export function useSignUp() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { callbackUrl } = useAuthCallback(searchParams.get("callbackUrl"));
  const initialEmail = (searchParams.get("email") ?? "").trim();
  const [name, setName] = useState("");
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [subscribeDigest, setSubscribeDigest] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useAuthPreconnect();

  const optInWeeklyDigest = (userEmail: string | null | undefined) => {
    if (!subscribeDigest || !userEmail || typeof fetch !== "function") return;
    const cleaned = userEmail.trim().toLowerCase();
    if (!cleaned) return;
    void fetch("/register.v1.RegisterService/RegisterEmail", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Connect-Protocol-Version": "1",
      },
      body: JSON.stringify({ email: cleaned }),
    }).catch(() => undefined);
  };

  // signIn({ redirect: false }) already confirms the session and refreshes
  // SessionProvider. Count only new accounts after that sign-in succeeds.
  const completeSignIn = (
    method: SignupMethod,
    isNewUser: boolean,
    userEmail?: string | null,
  ) => {
    if (isNewUser) {
      trackSignupComplete(method, { surface: "/signup", callbackUrl });
      optInWeeklyDigest(userEmail);
    }
    const destination =
      isNewUser && callbackUrl === "/" ? "/welcome" : callbackUrl;
    router.replace(destination);
    router.refresh();
  };

  const handleGoogleSignUp = async () => {
    if (!firebaseAuth) {
      setError("Firebase not initialized");
      return;
    }
    setIsGoogleLoading(true);
    setError(null);

    try {
      const userCredential = await signInWithGoogle();
      const idToken = await userCredential.user.getIdToken();

      const result = await signInOnThisPage({
        idToken,
        email: userCredential.user.email,
        callbackUrl,
      });

      if (result?.ok && !result.error) {
        if (userCredential.user.email) {
          rememberLogin({
            email: userCredential.user.email,
            name: userCredential.user.displayName,
            image: userCredential.user.photoURL,
            method: "google",
          });
        }
        completeSignIn(
          "google",
          getAdditionalUserInfo(userCredential)?.isNewUser === true,
          userCredential.user.email,
        );
      } else {
        setError("Authentication failed. Please try again.");
      }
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
        setError("Failed to sign up with Google. Please try again.");
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // Chrome and password managers can fill inputs without firing onChange.
    const fields = new FormData(e.currentTarget);
    const submittedName = String(fields.get("name") ?? "").trim();
    const submittedEmail = String(fields.get("email") ?? "").trim();
    const submittedPassword = String(fields.get("password") ?? "");
    const submittedConfirmation = String(fields.get("confirmPassword") ?? "");
    setName(submittedName);
    setEmail(submittedEmail);
    setPassword(submittedPassword);
    setConfirmPassword(submittedConfirmation);
    setIsLoading(true);
    setError(null);

    if (!submittedEmail || !submittedPassword) {
      setError("Please fill in all required fields");
      setIsLoading(false);
      return;
    }

    if (submittedPassword !== submittedConfirmation) {
      setError("Passwords do not match");
      setIsLoading(false);
      return;
    }

    if (submittedPassword.length < 6) {
      setError("Password must be at least 6 characters");
      setIsLoading(false);
      return;
    }

    if (!firebaseAuth) {
      setError(
        "Authentication service is not available. Please try again later.",
      );
      setIsLoading(false);
      return;
    }

    let created = false;
    try {
      // Before the account is made: one that could not sign in would refuse the next try.
      await assertSiteAnswers();
      const userCredential = await createUserWithEmailAndPassword(
        firebaseAuth,
        submittedEmail,
        submittedPassword,
      );
      created = true;

      if (submittedName) {
        await updateProfile(userCredential.user, {
          displayName: submittedName,
        });
      }

      const idToken = await userCredential.user.getIdToken();

      const result = await signInOnThisPage({
        idToken,
        email: userCredential.user.email ?? submittedEmail,
        callbackUrl,
      });

      if (result?.ok && !result.error) {
        rememberLogin({
          email: userCredential.user.email ?? submittedEmail,
          name: userCredential.user.displayName,
          image: userCredential.user.photoURL,
          method: "password",
        });
        completeSignIn(
          "email",
          true,
          userCredential.user.email ?? submittedEmail,
        );
      } else {
        setError("Account created but sign-in failed. Please try signing in.");
      }
    } catch (err: unknown) {
      const firebaseError = err as { code?: string };
      if (err instanceof SiteUnreachableError) {
        setError(
          created
            ? "Your account is made, but we could not reach Shorted to sign you in. Try signing in."
            : err.message,
        );
      } else if (firebaseError.code) {
        setError(getFirebaseErrorMessage(firebaseError.code));
      } else {
        setError("Failed to create account. Please try again.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  return {
    callbackUrl,
    name,
    setName,
    email,
    setEmail,
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    subscribeDigest,
    setSubscribeDigest,
    isLoading,
    isGoogleLoading,
    error,
    handleGoogleSignUp,
    handleSignUp,
  };
}
