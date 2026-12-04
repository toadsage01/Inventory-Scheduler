// Boot-time config check, run by the container before anything else.
// Exits non-zero with a plain message when a setting would make the live
// site insecure or break sign-in, so a bad .env fails loudly at deploy
// instead of quietly at the first sign-in.
const problems = [];
const warn = [];
const env = process.env;

const secret = env.NEXTAUTH_SECRET ?? "";
if (!secret) problems.push("NEXTAUTH_SECRET is not set. Generate one: openssl rand -base64 32");
else if (secret.length < 32 || /generate-a-real-one|change-?me|dev-only-insecure/i.test(secret))
  problems.push("NEXTAUTH_SECRET is a placeholder or shorter than 32 characters. Generate one: openssl rand -base64 32");

const url = env.NEXTAUTH_URL ?? "";
let parsed = null;
try { parsed = new URL(url); } catch { /* handled below */ }
if (!parsed) problems.push(`NEXTAUTH_URL is missing or not a URL (got "${url}"). Set it to the public address, e.g. https://assets.prapermedia.in`);
else {
  if (parsed.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(parsed.hostname))
    problems.push(`NEXTAUTH_URL must be https:// for a public host (got ${url}); Google sign-in and secure cookies need it`);
  if (parsed.pathname !== "/" && parsed.pathname !== "")
    problems.push(`NEXTAUTH_URL should be just the origin, no path (got ${url})`);
}

if (!env.DATABASE_URL) problems.push("DATABASE_URL is not set");

const gid = Boolean(env.GOOGLE_CLIENT_ID), gsec = Boolean(env.GOOGLE_CLIENT_SECRET);
if (gid !== gsec) problems.push("Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither");
if (gid && gsec && parsed) console.log(`preflight: Google redirect URI to whitelist: ${parsed.origin}/api/auth/callback/google`);
if (!gid) warn.push("Google sign-in is off (GOOGLE_CLIENT_ID/SECRET not set), password sign-in only");

if (/^(1|true|yes)$/i.test(env.SEED_DEMO ?? "")) warn.push("SEED_DEMO=true: demo crew and sample bookings holding real gear will be created. Do not use on the live site.");

for (const w of warn) console.warn("preflight WARNING: " + w);
if (problems.length) {
  for (const p of problems) console.error("preflight ERROR: " + p);
  console.error("preflight: refusing to start. Fix .env and run: docker compose up -d");
  process.exit(1);
}
console.log(`preflight: ok (${parsed.origin})`);
