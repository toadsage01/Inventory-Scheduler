#!/usr/bin/env bash
# Post-deploy smoke check. Usage: bash scripts/smoke-check.sh https://assets.prapermedia.in
# Read-only: it creates nothing and signs no one in.
set -u
BASE="${1:-https://assets.prapermedia.in}"; BASE="${BASE%/}"
pass=0; fail=0
ok()  { echo "  PASS  $1"; pass=$((pass+1)); }
bad() { echo "  FAIL  $1"; fail=$((fail+1)); }
echo "Smoke check: $BASE"

code=$(curl -s -o /tmp/sc_boot -w '%{http_code}' --max-time 15 "$BASE/api/bootstrap")
[ "$code" = 200 ] && ok "app + database answer (/api/bootstrap 200)" || bad "/api/bootstrap returned $code (app down or DB unreachable)"
grep -q '"needsInit":true' /tmp/sc_boot 2>/dev/null && echo "  NOTE  no admin yet: open $BASE and create the first admin NOW (first person to do it becomes admin)"

prov=$(curl -s --max-time 15 "$BASE/api/auth/providers")
echo "$prov" | grep -q '"credentials"' && ok "password sign-in enabled" || bad "auth providers endpoint broken (check NEXTAUTH_SECRET / logs)"
if echo "$prov" | grep -q '"google"'; then
  echo "$prov" | grep -q "\"callbackUrl\":\"$BASE/api/auth/callback/google\"" \
    && ok "Google redirect URI is $BASE/api/auth/callback/google (whitelist exactly this in Google Cloud)" \
    || bad "Google callback URL does not match $BASE — NEXTAUTH_URL is wrong: $(echo "$prov" | grep -o '"callbackUrl":"[^"]*google"')"
else
  echo "  NOTE  Google sign-in not configured (GOOGLE_CLIENT_ID/SECRET unset)"
fi

hdr=$(curl -s -D - -o /dev/null --max-time 15 "$BASE/api/auth/csrf")
echo "$hdr" | grep -qi 'set-cookie: __Host-next-auth.csrf-token' && ok "secure cookies (__Host-/__Secure-) — NEXTAUTH_URL is https" || bad "cookies are not __Host-/Secure — NEXTAUTH_URL is not https://"

if [[ "$BASE" == https://* ]]; then
  http="http://${BASE#https://}"
  loc=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 15 "$http/")
  [[ "$loc" == 30[178]\ https://* ]] && ok "http redirects to https" || echo "  NOTE  http:// did not redirect to https ($loc)"
fi

page=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$BASE/")
[ "$page" = 200 ] && ok "home page renders (200)" || bad "home page returned $page"

code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$BASE/api/users")
[ "$code" = 401 ] && ok "API refuses anonymous access (/api/users 401)" || bad "/api/users without sign-in returned $code (expected 401)"

echo "Result: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
