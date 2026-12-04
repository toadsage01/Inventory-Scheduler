"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { SessionProvider, signIn } from "next-auth/react";
import { ThemeProvider } from "next-themes";
import { Eye, EyeOff, Loader2, Lock } from "lucide-react";
import Link from "next/link";
import { BrandLogo } from "@/components/brand/brand-logo";

/** Set a password from an emailed link (forgot password, or a new-account invite). */
export default function ResetPage() {
  return (
    <SessionProvider>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} disableTransitionOnChange>
        <main className="auth-stage relative flex min-h-dvh flex-col overflow-hidden">
          <header className="relative z-10 px-6 pt-6 sm:px-10 sm:pt-8">
            <Link href="/" aria-label="Praper Studio home">
              <BrandLogo size={44} />
            </Link>
          </header>
          <div className="relative z-10 flex flex-1 items-center justify-center px-5 py-10">
            <Suspense fallback={<Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />}>
              <ResetCard />
            </Suspense>
          </div>
        </main>
      </ThemeProvider>
    </SessionProvider>
  );
}

function ResetCard() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const invite = params.get("invite") === "1";
  const [state, setState] = useState<"checking" | "ready" | "invalid" | "done">("checking");
  const [who, setWho] = useState<{ name: string; email: string } | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/password/reset?token=${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((d: { valid: boolean; name?: string; email?: string }) => {
        if (d.valid && d.email) {
          setWho({ name: d.name ?? "", email: d.email });
          setState("ready");
        } else setState("invalid");
      })
      .catch(() => setState("invalid"));
  }, [token]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== confirm) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      const res = await fetch("/api/password/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = (await res.json()) as { ok?: boolean; email?: string; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "That didn't work. Ask for a new link.");
        setBusy(false);
        return;
      }
      setState("done");
      await signIn("credentials", { email: data.email ?? who?.email ?? "", password, redirect: false });
      // full load so the new session is picked up everywhere
      window.location.assign(new URL("/", window.location.origin).toString());
    } catch {
      setError("Couldn't reach the server. Try again.");
      setBusy(false);
    }
  }

  return (
    <div className="auth-card w-full max-w-[460px]">
      {state === "checking" ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
        </div>
      ) : state === "invalid" ? (
        <>
          <h1 className="text-[28px] font-extrabold tracking-[-0.025em]">Link Expired</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
            This link has expired or was already used. Go back to sign in and choose &quot;Forgot password?&quot; to get a new one.
          </p>
          <Link href="/" className="auth-primary mt-7">
            Back to sign in
          </Link>
        </>
      ) : state === "done" ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden />
          <p className="text-[15px] text-muted-foreground">Password saved. Signing you in.</p>
        </div>
      ) : (
        <>
          <h1 className="text-[28px] font-extrabold tracking-[-0.025em]">{invite ? "Set Your Password" : "Choose A New Password"}</h1>
          <p className="mt-2 text-[15px] text-muted-foreground">
            {who?.name ? `${who.name}, ` : ""}for {who?.email}
          </p>
          <form onSubmit={submit} className="mt-7 space-y-4">
            {[
              { id: "pw1", value: password, set: setPassword, ph: "New password (8+ characters)" },
              { id: "pw2", value: confirm, set: setConfirm, ph: "Type it again" },
            ].map((f) => (
              <label key={f.id} htmlFor={f.id} className="flex h-[56px] items-center gap-3.5 rounded-2xl border bg-secondary/60 px-4 focus-within:border-primary/50 focus-within:ring-4 focus-within:ring-primary/10">
                <Lock className="h-5 w-5 text-muted-foreground" aria-hidden />
                <input
                  id={f.id}
                  type={show ? "text" : "password"}
                  value={f.value}
                  onChange={(e) => f.set(e.target.value)}
                  placeholder={f.ph}
                  aria-label={f.ph}
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={256}
                  className="h-full min-w-0 flex-1 bg-transparent text-[15.5px] outline-none placeholder:text-muted-foreground/80"
                />
                {f.id === "pw1" ? (
                  <button type="button" onClick={() => setShow((v) => !v)} className="p-1 text-muted-foreground" aria-label={show ? "Hide password" : "Show password"}>
                    {show ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
                  </button>
                ) : null}
              </label>
            ))}
            {error ? <p className="text-[13.5px] text-destructive" role="alert">{error}</p> : null}
            <button type="submit" disabled={busy} className="auth-primary">
              {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}
              Save password and sign in
            </button>
          </form>
        </>
      )}
    </div>
  );
}
