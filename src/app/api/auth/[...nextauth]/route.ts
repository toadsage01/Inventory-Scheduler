import NextAuth from "next-auth";
import { authOptions } from "@/lib/auth";
import { clearLimit, clientIp, isLimited, rateLimit } from "@/lib/ratelimit";

const EMAIL_MAX_FAILURES = 10;
const EMAIL_WINDOW_MS = 15 * 60_000;

const handler = NextAuth(authOptions);

// Brute-force brake for the sign-in form. NextAuth's credentials callback is
// the one POST that carries an email and password, so it gets a strict
// per-IP budget; every other NextAuth POST (signout, csrf) passes through
// untouched. A shared office IP still gets 15 attempts per five minutes,
// which is plenty for real people and useless for guessing passwords.
// The wrapper must forward Next.js's route context (params.nextauth) —
// NextAuth's catch-all handler destructures it, and dropping it 500s.
const asRouteHandler = handler as unknown as (request: Request, context?: unknown) => Promise<Response>;

async function POST(request: Request, context?: unknown) {
  const path = new URL(request.url).pathname;
  if (path.endsWith("/callback/credentials") || path.endsWith("/signin/credentials")) {
    const form = await request.clone().formData().catch(() => null);
    const email = form?.get("email")?.toString().trim().toLowerCase() ?? "";
    // Per-IP budget plus a per-account budget, so rotating IPs (or a spoofed
    // X-Forwarded-For) can't be used to guess one person's password.
    // The per-account budget counts failures only and resets on success.
    const emailKey = `login-email:${email}`;
    const byIp = rateLimit(`login:${clientIp(request)}`, 15, 5 * 60_000);
    const emailState = email ? isLimited(emailKey, EMAIL_MAX_FAILURES) : { limited: false, retryAfterSec: 0 };
    const limiter = !byIp.ok ? byIp : { ok: !emailState.limited, retryAfterSec: emailState.retryAfterSec };
    if (!limiter.ok) {
      // NextAuth's client reads `url` and its ?error=; without it signIn() throws.
      const base = (process.env.NEXTAUTH_URL ?? new URL(request.url).origin).replace(/\/$/, "");
      return Response.json(
        {
          url: `${base}/api/auth/error?error=TooManyAttempts`,
          error: `Too many sign-in attempts. Try again in ${Math.max(1, Math.ceil(limiter.retryAfterSec / 60))} minute(s).`,
        },
        { status: 429, headers: { "Retry-After": String(limiter.retryAfterSec) } },
      );
    }
    const response = await asRouteHandler(request, context);
    if (email) {
      if (response.status === 401) rateLimit(emailKey, Number.MAX_SAFE_INTEGER, EMAIL_WINDOW_MS);
      else if (response.status === 200) clearLimit(emailKey);
    }
    return response;
  }
  return asRouteHandler(request, context);
}

export { handler as GET, POST };
