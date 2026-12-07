#!/usr/bin/env bash
# Smoke test of a built pragmatic-ledger image (default pragmatic-ledger:local): it refuses to start without its
# settings and secrets (exit 78, naming the variables) or with a partial SMTP settings group, starts read-only as a
# non-root user against a throwaway Postgres (approval email off), answers /healthz on both listeners, serves the
# staff UI, keeps the webhook on its own listener, and carries a component descriptor whose digest is its label.
set -euo pipefail
export MSYS_NO_PATHCONV=1
image="${1:-pragmatic-ledger:local}"
run="ledger-smoke-$$"
net="$run-net"
work="$(mktemp -d)"
cleanup()
{
    docker rm -f "$run-app" "$run-pg" >/dev/null 2>&1 || true
    docker network rm "$net" >/dev/null 2>&1 || true
    rm -rf "$work"
}
trap cleanup EXIT
fail() { echo "smoke: FAIL: $*" >&2; docker logs "$run-app" 2>&1 | tail -20 >&2 || true; exit 1; }
hardening=(--read-only --cap-drop ALL --security-opt no-new-privileges)

echo "smoke: user, label and descriptor"
user="$(docker inspect --format '{{.Config.User}}' "$image")"
case "$user" in ""|root|0|0:*) fail "image runs as root ($user)";; esac
label="$(docker inspect --format '{{index .Config.Labels "ai.pragmatic-tech.component.digest"}}' "$image")"
file="sha256:$(docker run --rm --entrypoint sha256sum "$image" /pragmatic/component.json | cut -d' ' -f1)"
[ "$label" = "$file" ] || fail "label $label does not match /pragmatic/component.json $file"
case "$label" in sha256:????????????????????????????????????????????????????????????????) ;; *) fail "label is not a sha256 digest: $label";; esac

echo "smoke: refuses to start without its settings"
set +e
out="$(docker run --rm "${hardening[@]}" "$image" 2>&1)"; code=$?
set -e
[ "$code" = 78 ] || fail "expected exit 78 without settings, got $code"
echo "$out" | grep -q 'missing PRAGMATIC_LEDGER_DATABASE_URL_FILE' || fail "no missing-setting message: $out"
echo "$out" | grep -q 'missing PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE' || fail "no missing-secret message: $out"

echo "smoke: throwaway Postgres"
docker network create "$net" >/dev/null
docker run -d --name "$run-pg" --network "$net" -e POSTGRES_PASSWORD=smoke -e POSTGRES_DB=ledger postgres:17-alpine >/dev/null
for _ in $(seq 1 60); do docker exec "$run-pg" pg_isready -U postgres -d ledger >/dev/null 2>&1 && break; sleep 1; done
docker exec "$run-pg" pg_isready -U postgres -d ledger >/dev/null || fail "postgres did not start"

secrets="$work/secrets"
mkdir -p "$secrets"
printf 'postgres://postgres:smoke@%s:5432/ledger\n' "$run-pg" > "$secrets/database-url"
head -c 48 /dev/urandom | base64 > "$secrets/ledger-api"
head -c 48 /dev/urandom | base64 > "$secrets/entitlements"
echo 'pdl_sdbx_apikey_smoke' > "$secrets/paddle-api-key"
echo 'pdl_ntfset_smoke_secret' > "$secrets/paddle-webhook"
echo 'realm-client-secret' > "$secrets/realm-client"
head -c 48 /dev/urandom | base64 > "$secrets/session-token-key"
chmod 0755 "$secrets"; chmod 0644 "$secrets"/*
host_secrets="$(cd "$secrets" && (pwd -W 2>/dev/null || pwd))"
envs=(
    -e PRAGMATIC_LEDGER_PUBLIC_URL=http://localhost:8080
    -e PRAGMATIC_LEDGER_DATABASE_URL_FILE=/run/secrets/ledger/database-url
    -e PRAGMATIC_LEDGER_REALM_ISSUER=https://login.pragmatic-tech.ai/realms/pragmatic
    -e PRAGMATIC_LEDGER_REALM_CLIENT_ID=pragmatic-ledger
    -e PRAGMATIC_LEDGER_REALM_CLIENT_SECRET_FILE=/run/secrets/ledger/realm-client
    -e PRAGMATIC_LEDGER_SESSION_TOKEN_KEY_FILE=/run/secrets/ledger/session-token-key
    -e PRAGMATIC_LEDGER_API_SECRET_FILE=/run/secrets/ledger/ledger-api
    -e PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE=/run/secrets/ledger/paddle-api-key
    -e PRAGMATIC_LEDGER_PADDLE_WEBHOOK_SECRET_FILE=/run/secrets/ledger/paddle-webhook
    -e PRAGMATIC_LEDGER_PLATFORM_ADMIN_URL=http://platform-admin.invalid:7300
    -e PRAGMATIC_LEDGER_ENTITLEMENTS_SECRET_FILE=/run/secrets/ledger/entitlements
)

echo "smoke: refuses to start when a secret file is missing"
set +e
out="$(docker run --rm "${hardening[@]}" --network "$net" -v "$host_secrets:/run/secrets/ledger:ro" "${envs[@]}" -e PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE=/run/secrets/ledger/absent "$image" 2>&1)"; code=$?
set -e
[ "$code" = 78 ] || fail "expected exit 78 with a missing secret file, got $code"
echo "$out" | grep -q 'unreadable secret file PRAGMATIC_LEDGER_PADDLE_API_KEY_FILE' || fail "no unreadable-secret message: $out"

echo "smoke: refuses to start with a partial SMTP settings group"
set +e
out="$(docker run --rm "${hardening[@]}" --network "$net" -v "$host_secrets:/run/secrets/ledger:ro" "${envs[@]}" -e PRAGMATIC_LEDGER_SMTP_HOST=smtp.example.com "$image" 2>&1)"; code=$?
set -e
[ "$code" = 78 ] || fail "expected exit 78 with a partial SMTP group, got $code"
echo "$out" | grep -q 'missing PRAGMATIC_LEDGER_SMTP_PASSWORD_FILE' || fail "no missing-SMTP-setting message: $out"

echo "smoke: starts read-only and answers"
docker run -d --name "$run-app" "${hardening[@]}" --network "$net" -v "$host_secrets:/run/secrets/ledger:ro" "${envs[@]}" -p 127.0.0.1::8080 -p 127.0.0.1::8081 "$image" >/dev/null
app_port="$(docker port "$run-app" 8080/tcp | head -1 | sed 's/.*://')"
hook_port="$(docker port "$run-app" 8081/tcp | head -1 | sed 's/.*://')"
for _ in $(seq 1 60); do curl -fsS "http://127.0.0.1:$app_port/healthz" >/dev/null 2>&1 && break; sleep 1; done
curl -fsS "http://127.0.0.1:$app_port/healthz" >/dev/null || fail "app /healthz"
curl -fsS "http://127.0.0.1:$hook_port/healthz" >/dev/null || fail "webhook /healthz"
curl -fsS "http://127.0.0.1:$app_port/" | grep -qi '<html' || fail "staff UI not served"
status="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$app_port/api/ledger/clients" || true)"
[ "$status" = 401 ] || fail "staff API without a session answered $status"
status="$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' "http://127.0.0.1:$hook_port/webhooks/paddle" || true)"
[ "$status" = 401 ] || fail "unsigned webhook answered $status"
status="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$hook_port/api/ledger/clients" || true)"
[ "$status" = 404 ] || fail "webhook listener served the staff API ($status)"
[ "$(docker inspect --format '{{.State.Running}}' "$run-app")" = true ] || fail "container stopped"
docker logs "$run-app" 2>&1 | grep -q 'approval email: off (no SMTP settings)' || fail "no approval-email startup line"
docker exec "$run-pg" psql -U postgres -d ledger -tAc "SELECT client_id FROM ledger_clients" | grep -qx pragmatic || fail "seed missing"
echo "smoke: OK ($image)"
