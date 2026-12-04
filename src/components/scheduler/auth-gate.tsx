"use client";

// The sign-in screen. It borrows everything from the app itself: the warm
// paper background, white cards with the app's border and shadow, the
// Praper red, the display face of the calendar headings and the serif
// italic voice. Desktop: the brand on the left, the sign-in card on the
// right, and between them a faint slice of the week grid with a few
// booking boards, fading out before it reaches the card. Phones: logo,
// headline and the card, without the artwork.
//
// Handles email + password, Google sign-in / sign-up, "Forgot password",
// and the first-run admin setup.

import { useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import { ArrowLeft, Eye, EyeOff, Loader2, Lock, LogIn, Mail, ShieldCheck, User } from "lucide-react";
import { toast } from "sonner";
import { api } from "./api";
import { ThemeToggle } from "./theme-toggle";
import { BrandLogo } from "@/components/brand/brand-logo";

interface AuthGateProps {
  needsInit: boolean;
  signupDomains?: string[];
}

const GOOGLE_ERRORS: Record<string, string> = {
  NotRegistered: "That Google account doesn't have a Praper Studio account yet. Ask an admin to add you.",
  Domain: "That email isn't on the studio's allowed domains. Use your company account.",
  Unverified: "Google hasn't verified that email address yet. Verify it with Google and try again.",
  NoEmail: "Google didn't share an email address. Try again and allow email access.",
  AccessDenied: "That account can't sign in here. Ask an admin to add you.",
  OAuthCallback: "Google sign-in was interrupted. Please try again.",
  OAuthSignin: "Couldn't start Google sign-in. Please try again.",
  Callback: "Google sign-in was interrupted. Please try again.",
  SessionRequired: "Please sign in to continue.",
};

export function AuthGate({ needsInit, signupDomains = [] }: AuthGateProps) {
  return (
    <main className="auth-stage relative flex min-h-dvh flex-col overflow-x-hidden">
      <div className="absolute right-4 top-4 z-20 sm:right-6 sm:top-6">
        <ThemeToggle className="h-10 w-10 rounded-[10px] border bg-card" />
      </div>

      <div className="relative mx-auto grid w-full max-w-[1280px] flex-1 grid-cols-1 content-center gap-9 px-5 pb-10 pt-16 sm:px-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-10 lg:px-14 lg:py-12 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.42fr)_420px] xl:gap-0">
        {/* brand */}
        <section className="relative z-10 flex flex-col justify-center" aria-label="Praper Studio">
          <span className="hidden lg:block">
            <BrandLogo size={64} />
          </span>
          <span className="lg:hidden">
            <BrandLogo size={44} />
          </span>
          <h1 className="mt-9 font-display font-bold leading-[0.98] tracking-[-0.035em] text-foreground lg:mt-14">
            <span className="block whitespace-nowrap text-[clamp(34px,10vw,52px)] lg:text-[clamp(46px,4.6vw,74px)]">EVERY SHOOT.</span>
            <span className="block whitespace-nowrap text-[clamp(34px,10vw,52px)] lg:text-[clamp(46px,4.6vw,74px)]">EVERY STUDIO.</span>
            <span className="mt-1 block whitespace-nowrap text-[clamp(32px,9vw,46px)] tracking-[-0.03em] text-primary lg:mt-2 lg:text-[clamp(42px,4.2vw,66px)]">One Calendar.</span>
          </h1>
          <p className="serif-accent mt-5 max-w-[30ch] text-[21px] leading-snug text-muted-foreground lg:mt-7 lg:text-[25px]">
            Manage bookings, track inventory, and keep your studio in sync.
          </p>
        </section>

        {/* the artwork lives between the brand and the card (wide screens only) */}
        <section aria-hidden className="relative hidden xl:block">
          <WeekSlice />
        </section>

        {/* sign in */}
        <section className="relative z-10 w-full max-w-[440px] justify-self-center lg:self-center lg:justify-self-end">
          {needsInit ? <BootstrapForm /> : <SignInCard signupDomains={signupDomains} />}
        </section>
      </div>
    </main>
  );
}

/**
 * A slice of the week grid the app is built around: day columns, hour
 * rules, a few booking boards in the calendar's own style and the red
 * "now" line, in the app's grid-line colour. It fades out at every edge
 * and never sits under the card.
 */
function WeekSlice() {
  const boards: Array<{ col: number; top: number; h: number; color: string }> = [
    { col: 0, top: 12, h: 20, color: "var(--chart-1)" },
    { col: 1, top: 30, h: 28, color: "var(--primary)" },
    { col: 2, top: 8, h: 18, color: "var(--chart-3)" },
    { col: 2, top: 48, h: 22, color: "var(--chart-2)" },
    { col: 0, top: 56, h: 18, color: "var(--chart-4)" },
  ];
  return (
    <div className="auth-week absolute inset-y-[10%] left-[-4%] right-[8%]">
      <div className="absolute inset-0 grid grid-cols-3">
        {[0, 1, 2].map((c) => (
          <div key={c} className="border-l border-[var(--grid-line)] last:border-r" />
        ))}
      </div>
      {Array.from({ length: 9 }).map((_, i) => (
        <div key={i} className="absolute inset-x-0 border-t border-dashed border-[var(--grid-line)]" style={{ top: `${(i + 0.5) * 11}%` }} />
      ))}
      {boards.map((b, i) => (
        <div
          key={i}
          className="absolute rounded-[12px] border px-3 py-2.5"
          style={{
            left: `calc(${b.col * 33.333}% + 7px)`,
            width: "calc(33.333% - 14px)",
            top: `${b.top}%`,
            height: `${b.h}%`,
            background: `color-mix(in srgb, ${b.color} 14%, var(--card))`,
            borderColor: `color-mix(in srgb, ${b.color} 40%, transparent)`,
            borderLeftWidth: 3,
            borderLeftColor: b.color,
          }}
        >
          <span className="block h-2 w-4/5 rounded-full bg-foreground/15" />
          <span className="mt-2 block h-1.5 w-1/2 rounded-full bg-foreground/10" />
        </div>
      ))}
      <div className="absolute left-0 right-0 flex items-center" style={{ top: "41%" }}>
        <span className="h-2 w-2 -translate-x-1 rounded-full bg-primary" />
        <span className="h-px flex-1 bg-primary/55" />
      </div>
    </div>
  );
}

function Field({
  id,
  icon: Icon,
  type = "text",
  value,
  onChange,
  placeholder,
  autoComplete,
  trailing,
  required = true,
  minLength,
}: {
  id: string;
  icon: React.ComponentType<{ className?: string }>;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  autoComplete?: string;
  trailing?: React.ReactNode;
  required?: boolean;
  minLength?: number;
}) {
  return (
    <label
      htmlFor={id}
      className="flex h-12 items-center gap-3 rounded-[10px] border border-input bg-card px-3.5 transition-[border-color,box-shadow] focus-within:border-primary/60 focus-within:ring-[3px] focus-within:ring-primary/15"
    >
      <Icon className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden />
      <input
        id={id}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        required={required}
        minLength={minLength}
        aria-label={placeholder}
        className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-foreground outline-none placeholder:text-muted-foreground/80"
      />
      {trailing}
    </label>
  );
}

function PasswordField(props: Omit<Parameters<typeof Field>[0], "icon" | "type" | "trailing">) {
  const [show, setShow] = useState(false);
  return (
    <Field
      {...props}
      icon={Lock}
      type={show ? "text" : "password"}
      trailing={
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          className="-mr-1.5 flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          aria-label={show ? "Hide password" : "Show password"}
          title={show ? "Hide password" : "Show password"}
        >
          {show ? <EyeOff className="h-[18px] w-[18px]" aria-hidden /> : <Eye className="h-[18px] w-[18px]" aria-hidden />}
        </button>
      }
    />
  );
}

function SignInCard({ signupDomains }: { signupDomains: string[] }) {
  const [mode, setMode] = useState<"signin" | "forgot">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [showContact, setShowContact] = useState(false);

  useEffect(() => {
    fetch("/api/auth/providers")
      .then((res) => (res.ok ? res.json() : {}))
      .then((providers: Record<string, unknown>) => setGoogleReady(Boolean(providers && "google" in providers)))
      .catch(() => setGoogleReady(false));
    // Google sign-in errors come back as ?error=...
    const code = new URLSearchParams(window.location.search).get("error");
    if (code) {
      window.history.replaceState(null, "", window.location.pathname);
      queueMicrotask(() => setError(GOOGLE_ERRORS[code] ?? "Sign-in didn't work. Please try again."));
    }
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await signIn("credentials", { email, password, redirect: false });
      if (result?.error === "TooManyAttempts" || result?.status === 429) {
        setError("Too many sign-in attempts. Wait a few minutes and try again.");
      } else if (result?.error) {
        setError("That email and password don't match. Check them, or reset your password.");
      }
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function sendReset(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ message: string }>("/api/password/forgot", { method: "POST", body: JSON.stringify({ email }) });
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the link. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (mode === "forgot") {
    return (
      <div className="auth-card">
        <button
          type="button"
          onClick={() => {
            setMode("signin");
            setNotice(null);
            setError(null);
          }}
          className="mb-5 inline-flex min-h-9 items-center gap-1.5 text-[13.5px] font-semibold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back to sign in
        </button>
        <h2 className="font-display text-[28px] font-bold tracking-[-0.025em]">Forgot Password</h2>
        <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">Enter your email and we&apos;ll send you a link to set a new password.</p>
        {notice ? (
          <p className="mt-7 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-[14px] leading-relaxed text-foreground" role="status">
            {notice}
          </p>
        ) : (
          <form onSubmit={sendReset} className="mt-7 space-y-3.5">
            <Field id="forgot-email" icon={Mail} type="email" value={email} onChange={setEmail} placeholder="Email" autoComplete="email" />
            {error ? <p className="text-[13.5px] text-destructive" role="alert">{error}</p> : null}
            <button type="submit" disabled={busy} className="auth-primary">
              {busy ? <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden /> : <Mail className="h-[18px] w-[18px]" aria-hidden />}
              Send reset link
            </button>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="auth-card">
      <h2 className="font-display text-[30px] font-bold leading-tight tracking-[-0.025em]">Welcome Back</h2>
      <p className="mt-1 text-[15px] text-muted-foreground">Sign in to continue to Praper Studio.</p>
      <form onSubmit={submit} className="mt-7 space-y-3.5">
        <Field id="signin-email" icon={Mail} type="email" value={email} onChange={setEmail} placeholder="Email" autoComplete="email" />
        <PasswordField id="signin-password" value={password} onChange={setPassword} placeholder="Password" autoComplete="current-password" />
        <div className="-mt-0.5 flex justify-end">
          <button
            type="button"
            onClick={() => {
              setMode("forgot");
              setError(null);
            }}
            className="min-h-8 text-[13.5px] font-semibold text-primary hover:underline"
          >
            Forgot password?
          </button>
        </div>
        {error ? (
          <p className="text-[13.5px] leading-relaxed text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={busy} className="auth-primary">
          {busy ? <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden /> : <LogIn className="h-[18px] w-[18px]" aria-hidden />}
          Sign In
        </button>
      </form>

      {googleReady ? (
        <>
          <div className="my-5 flex items-center gap-3">
            <span className="h-px flex-1 bg-border" />
            <span className="text-[13px] font-medium text-muted-foreground">or continue with</span>
            <span className="h-px flex-1 bg-border" />
          </div>
          <button
            type="button"
            onClick={() => void signIn("google", { callbackUrl: "/" })}
            className="flex h-12 w-full items-center justify-center gap-3 rounded-[10px] border border-input bg-card text-[15px] font-semibold text-foreground transition-colors hover:bg-secondary"
          >
            <GoogleGlyph className="h-[18px] w-[18px]" />
            Sign in with Google
          </button>
          {signupDomains.length > 0 ? (
            <p className="mt-3 text-center text-[12.5px] leading-relaxed text-muted-foreground">
              New here? Sign in with Google using your {signupDomains.map((d) => `@${d}`).join(" or ")} account to create yours. Your bookings will sync to Google Calendar.
            </p>
          ) : null}
        </>
      ) : null}

      <p className="mt-6 border-t pt-5 text-center text-[14px] text-muted-foreground">
        Don&apos;t have an account?{" "}
        <button type="button" onClick={() => setShowContact((v) => !v)} className="font-semibold text-primary hover:underline">
          Contact Admin
        </button>
      </p>
      {showContact ? (
        <p className="mt-2 text-center text-[12.5px] leading-relaxed text-muted-foreground" role="status">
          Your studio admin or team lead can add you from the People page. You&apos;ll get an email to set your password.
        </p>
      ) : null}
    </div>
  );
}

function BootstrapForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/bootstrap", { method: "POST", body: JSON.stringify({ name, email, password }) });
      toast.success("Admin account created. Signing you in.");
      await signIn("credentials", { email, password, redirect: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the account.");
      setBusy(false);
    }
  }

  return (
    <div className="auth-card">
      <p className="flex items-center gap-2 text-[13px] font-semibold text-primary">
        <ShieldCheck className="h-4 w-4" aria-hidden /> First Run
      </p>
      <h2 className="mt-2 font-display text-[28px] font-bold tracking-[-0.025em]">Create The Admin</h2>
      <p className="mt-1.5 text-[15px] text-muted-foreground">One account to open the doors. It can then add people, teams and gear.</p>
      <form onSubmit={submit} className="mt-7 space-y-3.5">
        <Field id="boot-name" icon={User} value={name} onChange={setName} placeholder="Your name" autoComplete="name" />
        <Field id="boot-email" icon={Mail} type="email" value={email} onChange={setEmail} placeholder="Email" autoComplete="email" />
        <PasswordField id="boot-password" value={password} onChange={setPassword} placeholder="Password (8+ characters)" autoComplete="new-password" minLength={8} />
        {error ? <p className="text-[13.5px] text-destructive" role="alert">{error}</p> : null}
        <button type="submit" disabled={busy} className="auth-primary">
          {busy ? <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden /> : null}
          Create admin account
        </button>
      </form>
    </div>
  );
}

/** The official Google "G", drawn inline so no extra dependency is needed. */
export function GoogleGlyph({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden focusable="false">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09A11.99 11.99 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.27 14.29A7.2 7.2 0 0 1 4.89 12c0-.8.14-1.57.38-2.29V6.62H1.29a12 12 0 0 0 0 10.76l3.98-3.09Z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42A11.98 11.98 0 0 0 12 0 11.99 11.99 0 0 0 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75Z" />
    </svg>
  );
}
