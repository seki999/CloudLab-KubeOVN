#!/usr/bin/env bash
# Shared helpers for CloudLab Linux scripts. Sourced, not executed.
# shellcheck disable=SC2034
CL_SRC="${CL_SRC:-/opt/cloudlab/src}"
CL_STATE_DIR="${CL_STATE_DIR:-/var/lib/cloudlab}"
CL_LOG_DIR="${CL_LOG_DIR:-/var/log/cloudlab}"
CL_NODE_IP="192.168.254.10"
CL_CONTEXT_PREFIX="cloudlab"

cl_log()  { printf '%s [%s] %s\n' "$(date +%H:%M:%S)" "${2:-INFO}" "$1"; }
cl_ok()   { cl_log "$1" OK; }
cl_warn() { cl_log "$1" WARN >&2; }
cl_die()  { cl_log "$1" ERROR >&2; exit 1; }

cl_load_versions() {
  local f="$CL_SRC/infrastructure/versions.env"
  [ -f "$f" ] || cl_die "versions file not found: $f"
  set -a
  # shellcheck disable=SC1090
  . "$f"
  set +a
}

# Refuse to act on any cluster that is not the dedicated CloudLab lab cluster.
cl_assert_lab_context() {
  local ctx
  ctx="$(kubectl config current-context 2>/dev/null || true)"
  case "$ctx" in
    "$CL_CONTEXT_PREFIX"*) ;;
    *) cl_die "current kube context '$ctx' is not a CloudLab lab context (must start with '$CL_CONTEXT_PREFIX'). Refusing to continue." ;;
  esac
}

# Append-only audit log for every change made to real resources.
cl_audit() {
  mkdir -p "$CL_LOG_DIR" 2>/dev/null || true
  printf '%s user=%s action=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${SUDO_USER:-$USER}" "$*" >> "$CL_LOG_DIR/audit.log" 2>/dev/null \
    || printf '%s user=%s action=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$USER" "$*" >> "$HOME/.cloudlab-audit.log"
}

cl_confirm() {
  local msg="$1"
  if [ "${CL_ASSUME_YES:-0}" = "1" ]; then return 0; fi
  printf '%s [y/N] ' "$msg"
  local ans; read -r ans
  [ "$ans" = "y" ] || [ "$ans" = "yes" ]
}
