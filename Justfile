set positional-arguments

image := "ghcr.io/kehrwasser/kehrwasser-core"
platform := "linux/amd64"
deploy_dir := "/opt/kehrwasser-core"
compose := "env -u CORE_VERSION docker compose --env-file .env --env-file .core-version.env"

default:
    @just --list

ci:
    npm ci
    npm run typecheck
    npm test

build version: (_validate-version version)
    docker build --platform "{{platform}}" -t "{{image}}:$1" .

push version: (_validate-version version)
    docker push "{{image}}:$1"

release version: ci (build version) (push version)

deploy host version: (_validate-version version)
    ssh -- "$1" "cd {{deploy_dir}} && umask 077 && printf 'CORE_VERSION=%s\n' '$2' > .core-version.env.tmp && mv .core-version.env.tmp .core-version.env && {{compose}} pull core && {{compose}} up -d --no-deps --wait core"

# Synchronize application configuration without modifying infrastructure or .env.
sync-config host:
    ssh -t -- "$1" 'docker info >/dev/null && docker network inspect nats-access >/dev/null && (test -d {{deploy_dir}} || sudo install -d -m 0750 -o "$(id -u)" -g "$(id -g)" {{deploy_dir}}) && test -w {{deploy_dir}}'
    scp -- compose.yaml loki-config.yaml .env.example "$1:{{deploy_dir}}/"

bootstrap host version: (_validate-version version) (sync-config host)
    #!/bin/sh
    set -eu
    ssh -- "$1" sh -s -- "$2" <<'REMOTE'
    set -eu
    cd {{deploy_dir}}
    umask 077
    if [ ! -e .env ]; then
        gateway=$(docker network inspect nats-access --format '{''{(index .IPAM.Config 0).Gateway}}')
        case "$gateway" in ''|*[!0-9.]*) echo "Cannot determine IPv4 gateway for nats-access" >&2; exit 1;; esac
        sed "s/REPLACE_WITH_NATS_ACCESS_GATEWAY/$gateway/g" .env.example > .env.tmp
        mv .env.tmp .env
    fi
    printf 'CORE_VERSION=%s\n' "$1" > .core-version.env.tmp
    mv .core-version.env.tmp .core-version.env
    {{compose}} up -d --pull missing --wait
    REMOTE

status host:
    ssh -- "$1" "cd {{deploy_dir}} && {{compose}} ps"

logs host:
    ssh -t -- "$1" "cd {{deploy_dir}} && {{compose}} logs -f core"

_validate-version version:
    @case "$1" in ''|[!a-zA-Z0-9]*|*[!a-zA-Z0-9._-]*) echo "Invalid image tag" >&2; exit 1;; esac; test "${#1}" -le 128
