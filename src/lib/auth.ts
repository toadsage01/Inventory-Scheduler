import type { NextAuthOptions } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { db } from "@/lib/db";
import { randomBytes } from "crypto";
import { burnPasswordCheck, hashPassword, MAX_PASSWORD_LENGTH, passwordFingerprint, verifyPassword } from "@/lib/password";
import { emailAllowedByDomain, getSettings } from "@/lib/settings";
import { CALENDAR_SCOPE } from "@/lib/google";
import { syncUpcomingForUser } from "@/lib/gcal-sync";
import { logActivity } from "@/lib/activity";
import { ensureGroupTeam } from "@/lib/teams";

const SESSION_DAYS = Math.max(1, Math.min(90, Number(process.env.NEXTAUTH_SESSION_DAYS ?? 30) || 30));

// When the studio's Google OAuth client is configured, people can sign in
// with their company Google account and bookings mirror into their
// calendar. Without the env vars the app behaves exactly as before.
const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

// Never run production on a guessable signing key: anyone who knows it can
// mint a session cookie for any account.
const secret = process.env.NEXTAUTH_SECRET;
const weakSecret =
  !secret || secret.length < 32 || /generate-a-real-one|change-?me|dev-only-insecure/i.test(secret);
if (weakSecret && process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") {
  throw new Error("NEXTAUTH_SECRET is missing, a placeholder, or shorter than 32 characters. Generate one with: openssl rand -base64 32");
}

/** Where a refused Google sign-in lands: the sign-in page with a reason. Absolute, so proxies can't bend it. */
function errorUrl(code: string): string {
  const base = (process.env.NEXTAUTH_URL ?? "").replace(/\/$/, "");
  return `${base}/?error=${code}`;
}

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt", maxAge: SESSION_DAYS * 86400 },
  providers: [
    Credentials({
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email = credentials?.email?.toString().trim().toLowerCase();
        const password = credentials?.password?.toString() ?? "";
        if (!email || !password || password.length > MAX_PASSWORD_LENGTH) return null;
        const user = await db.user.findUnique({
          where: { email },
          include: { team: true },
        });
        if (!user) {
          // Same scrypt cost as a real check, so timing doesn't reveal accounts.
          burnPasswordCheck(password);
          return null;
        }
        if (!verifyPassword(password, user.passwordHash)) return null;
        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        };
      },
    }),
    ...(googleEnabled
      ? [
          Google({
            clientId: process.env.GOOGLE_CLIENT_ID ?? "",
            clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
            // Offline access so the server can keep the calendar in sync
            // without the person being online in the app.
            authorization: {
              params: {
                // The calendar permission is part of sign-in itself, so
                // signing in (or signing up) with Google turns sync on.
                scope: `openid email profile ${CALENDAR_SCOPE}`,
                access_type: "offline",
                prompt: "consent",
                include_granted_scopes: "true",
              },
            },
          }),
        ]
      : []),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "google") {
        const email = user.email?.toLowerCase();
        if (!email) return errorUrl("NoEmail");
        // Only trust addresses Google has verified.
        const googleProfile = profile as { email_verified?: boolean; name?: string } | undefined;
        if (googleProfile?.email_verified !== true) return errorUrl("Unverified");
        const settings = await getSettings();
        if (!emailAllowedByDomain(email, settings)) return errorUrl("Domain");
        const existing = await db.user.findUnique({ where: { email }, select: { id: true } });
        if (existing) return true;
        // Sign-up: anyone with a verified address on one of the studio's
        // allowed company domains gets a Guest account (view only, in the
        // Guest team) until an admin makes them a member of a team. With no domains configured,
        // only people an admin added can sign in.
        if (settings.allowedEmailDomains.length === 0 || !settings.googleSignup) return errorUrl("NotRegistered");
        const guest = await ensureGroupTeam("Guest");
        const created = await db.user
          .create({
            data: {
              email,
              name: (user.name || googleProfile?.name || email.split("@")[0]).slice(0, 80),
              // unusable random password; they can set one with "Forgot password"
              passwordHash: hashPassword(randomBytes(24).toString("base64url")),
              role: "GUEST",
              teamId: guest?.id ?? null,
            },
          })
          .catch(() => null);
        if (!created) return errorUrl("NotRegistered");
        await logActivity({ id: created.id, name: created.name }, "user.signup", "user", created.id, `${created.name} signed up with Google (${email})`);
        return true;
      }
      return true;
    },
    async jwt({ token, user, account }) {
      if (user?.id) {
        token.uid = user.id;
        if (account?.provider === "credentials") {
          const row = await db.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
          if (row) token.pwv = passwordFingerprint(row.passwordHash);
        }
      }
      // First Google sign-in: match the account by email and keep the
      // calendar tokens so the server can mirror bookings later.
      if (account?.provider === "google" && user?.email) {
        const email = user.email.toLowerCase();
        const existing = await db.user.findUnique({ where: { email } });
        if (existing) {
          token.uid = existing.id;
          token.pwv = passwordFingerprint(existing.passwordHash);
          await db.user
            .update({
              where: { id: existing.id },
              data: {
                googleId: account.providerAccountId,
                googleAccessToken:
                  typeof account.access_token === "string" ? account.access_token : existing.googleAccessToken,
                googleRefreshToken:
                  typeof account.refresh_token === "string" ? account.refresh_token : existing.googleRefreshToken,
                googleTokenExpires:
                  typeof account.expires_at === "number"
                    ? new Date(account.expires_at * 1000)
                    : existing.googleTokenExpires,
                googleScope: typeof account.scope === "string" ? account.scope : existing.googleScope,
              },
            })
            .catch(() => undefined);
          // Calendar sync is on from the moment they sign in with Google:
          // mirror their upcoming bookings in the background.
          void syncUpcomingForUser(existing.id).catch(() => undefined);
        }
      }
      // Later requests: a password change, admin reset or account removal
      // ends every session issued before it. Throwing here makes NextAuth
      // clear the cookie, so the browser lands back on the sign-in screen.
      if (!user && token.uid) {
        const row = await db.user.findUnique({ where: { id: token.uid as string }, select: { passwordHash: true } });
        if (!row || token.pwv !== passwordFingerprint(row.passwordHash)) {
          throw new Error("Session ended: password changed or account removed.");
        }
      }
      return token;
    },
    async session({ session, token }) {
      // Fresh read on every request: role and permission changes land
      // immediately, and a deleted account is signed out on the spot.
      const uid = (token.uid as string) ?? session.user?.id ?? "";
      if (session.user) {
        session.user.id = uid;
        if (uid) {
          const user = await db.user.findUnique({
            where: { id: uid },
            include: { team: true },
          });
          if (user) {
            session.user.name = user.name;
            session.user.email = user.email;
            session.user.role = user.role;
            session.user.teamId = user.teamId;
            session.user.teamName = user.team?.name ?? null;
            session.user.pfp = user.pfp ?? null;
            session.user.canManageAssets = user.canManageAssets;
            session.user.canManageBookings = user.canManageBookings;
            session.user.canManagePeople = user.canManagePeople;
            session.user.canManageSettings = user.canManageSettings;
            session.user.googleConnected = Boolean(user.googleRefreshToken || user.googleAccessToken);
          }
        }
      }
      return session;
    },
  },
  pages: {
    // Errors (e.g. a Google account that isn't registered) come back to
    // the sign-in screen, which explains them in plain words.
    signIn: "/",
    error: "/",
  },
  secret,
};
