#!/usr/bin/env bash
# CloudLab-KubeOVN guest provisioning (runs inside the dedicated Ubuntu VM as root).
# Idempotent: each step writes a marker in /var/lib/cloudlab/steps and is skipped on
# re-runs; steps that must always reconcile (web console) are marked as such.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/linux/lib.sh
. "$here/lib.sh"

profile="standard"
while [ $# -gt 0 ]; do
  case "$1" in
    --profile) profile="$2"; shift 2 ;;
    *) cl_die "unknown argument: $1" ;;
  esac
done
case "$profile" in lite|standard|full) ;; *) cl_die "invalid profile: $profile" ;; esac
[ "$(id -u)" = "0" ] || cl_die "run as root (sudo)"

cl_load_versions
mkdir -p "$CL_STATE_DIR/steps" "$CL_LOG_DIR"
# Audit log: the lab user (group cloudlab) may append, nobody may rewrite or truncate it.
if getent group cloudlab >/dev/null; then
  chgrp cloudlab "$CL_LOG_DIR" && chmod 0775 "$CL_LOG_DIR"
  touch "$CL_LOG_DIR/audit.log"
  chgrp cloudlab "$CL_LOG_DIR/audit.log" && chmod 0664 "$CL_LOG_DIR/audit.log"
  chattr +a "$CL_LOG_DIR/audit.log" 2>/dev/null || cl_warn "could not make audit.log append-only (chattr +a)"
fi
exec > >(tee -a "$CL_LOG_DIR/provision.log") 2>&1
export DEBIAN_FRONTEND=noninteractive
export KUBECONFIG=/etc/kubernetes/admin.conf

step() { # name title [always]
  local name="$1" title="$2" always="${3:-}"
  if [ -z "$always" ] && [ -f "$CL_STATE_DIR/steps/$name.done" ]; then
    cl_ok "[$name] $title - already done"
    return 1
  fi
  cl_log "[$name] $title" STEP
  return 0
}
done_step() { touch "$CL_STATE_DIR/steps/$1.done"; cl_ok "[$1] done"; }

# ------------------------------------------------------------------ base OS
if step base "Base packages, kernel modules, sysctl, swap off"; then
  apt-get update -q
  apt-get install -yq curl ca-certificates gnupg jq conntrack socat ethtool ipset openssl tar ebtables
  apt-get install -yq "linux-cloud-tools-$(uname -r)" linux-cloud-tools-common || cl_warn "Hyper-V KVP tools not installed; Windows falls back to <hostname>.mshome.net"
  swapoff -a
  sed -i.bak '/\sswap\s/ s/^/#/' /etc/fstab
  printf 'overlay\nbr_netfilter\n' > /etc/modules-load.d/cloudlab-k8s.conf
  modprobe overlay; modprobe br_netfilter
  cat > /etc/sysctl.d/90-cloudlab-k8s.conf <<'SYSCTL'
net.bridge.bridge-nf-call-iptables  = 1
net.bridge.bridge-nf-call-ip6tables = 1
net.ipv4.ip_forward                 = 1
SYSCTL
  sysctl --system >/dev/null
  ip -4 addr show cl0 | grep -q "$CL_NODE_IP" || cl_die "stable node address $CL_NODE_IP missing on cl0 (cloud-init network config)"
  done_step base
fi

# ------------------------------------------------------------------ containerd
if step containerd "containerd from the Ubuntu archive (held)"; then
  apt-get install -yq "$CONTAINERD_PACKAGE"
  mkdir -p /etc/containerd
  containerd config default > /etc/containerd/config.toml
  sed -i 's/SystemdCgroup = false/SystemdCgroup = true/' /etc/containerd/config.toml
  systemctl restart containerd
  systemctl enable containerd
  apt-mark hold "$CONTAINERD_PACKAGE"
  done_step containerd
fi

# ------------------------------------------------------------------ kubernetes packages
if step k8s-packages "kubeadm/kubelet/kubectl ${KUBERNETES_MINOR} (held)"; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://pkgs.k8s.io/core:/stable:/${KUBERNETES_MINOR}/deb/Release.key" | gpg --dearmor --yes -o /etc/apt/keyrings/kubernetes-apt-keyring.gpg
  echo "deb [signed-by=/etc/apt/keyrings/kubernetes-apt-keyring.gpg] https://pkgs.k8s.io/core:/stable:/${KUBERNETES_MINOR}/deb/ /" > /etc/apt/sources.list.d/kubernetes.list
  apt-get update -q
  apt-get install -yq kubelet kubeadm kubectl
  apt-mark hold kubelet kubeadm kubectl
  echo "KUBELET_EXTRA_ARGS=--node-ip=${CL_NODE_IP}" > /etc/default/kubelet
  systemctl enable kubelet
  done_step k8s-packages
fi

# ------------------------------------------------------------------ kubeadm init
if step kubeadm "Initialise the single-node lab cluster"; then
  if [ ! -f /etc/kubernetes/admin.conf ]; then
    cat > /etc/cloudlab-kubeadm.yaml <<KUBEADM
apiVersion: kubeadm.k8s.io/v1beta4
kind: InitConfiguration
localAPIEndpoint:
  advertiseAddress: ${CL_NODE_IP}
  bindPort: 6443
nodeRegistration:
  name: cloudlab
  criSocket: unix:///run/containerd/containerd.sock
  kubeletExtraArgs:
    - name: node-ip
      value: ${CL_NODE_IP}
---
apiVersion: kubeadm.k8s.io/v1beta4
kind: ClusterConfiguration
clusterName: cloudlab
networking:
  podSubnet: ${KUBEOVN_POD_CIDR}
  serviceSubnet: ${KUBEOVN_SVC_CIDR}
apiServer:
  certSANs: [${CL_NODE_IP}, 127.0.0.1, localhost]
---
apiVersion: kubelet.config.k8s.io/v1beta1
kind: KubeletConfiguration
cgroupDriver: systemd
maxPods: 110
---
apiVersion: kubeproxy.config.k8s.io/v1alpha1
kind: KubeProxyConfiguration
# NodePorts only on the stable internal address (not on the Default Switch NIC).
nodePortAddresses: ["${CL_NODE_IP}/32"]
KUBEADM
    kubeadm init --config /etc/cloudlab-kubeadm.yaml
  fi
  for home in /root /home/cloudlab; do
    mkdir -p "$home/.kube"
    cp /etc/kubernetes/admin.conf "$home/.kube/config"
    KUBECONFIG="$home/.kube/config" kubectl config rename-context "$(KUBECONFIG="$home/.kube/config" kubectl config current-context)" cloudlab >/dev/null 2>&1 || true
  done
  chown -R cloudlab: /home/cloudlab/.kube
  chmod 600 /home/cloudlab/.kube/config /root/.kube/config
  kubectl taint nodes --all node-role.kubernetes.io/control-plane- >/dev/null 2>&1 || true
  done_step kubeadm
fi
export KUBECONFIG=/root/.kube/config
cl_assert_lab_context

# ------------------------------------------------------------------ helm
if step helm "Helm ${HELM_VERSION} (checksum verified)"; then
  tmp="$(mktemp -d)"
  file="helm-${HELM_VERSION}-linux-amd64.tar.gz"
  curl -fsSL -o "$tmp/$file" "https://get.helm.sh/$file"
  curl -fsSL -o "$tmp/$file.sha256sum" "https://get.helm.sh/$file.sha256sum"
  (cd "$tmp" && sha256sum -c "$file.sha256sum")
  tar -xzf "$tmp/$file" -C "$tmp"
  install -m 0755 "$tmp/linux-amd64/helm" /usr/local/bin/helm
  rm -rf "$tmp"
  done_step helm
fi

# ------------------------------------------------------------------ kube-ovn
if step kube-ovn "Kube-OVN ${KUBEOVN_VERSION} as the only CNI"; then
  others="$(find /etc/cni/net.d -maxdepth 1 -type f \( -name '*.conf' -o -name '*.conflist' -o -name '*.json' \) ! -name '*kube-ovn*' 2>/dev/null || true)"
  [ -z "$others" ] || cl_die "another CNI configuration exists ($others). CloudLab installs Kube-OVN only on a fresh dedicated cluster."
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/install.sh" "https://raw.githubusercontent.com/kubeovn/kube-ovn/${KUBEOVN_VERSION}/dist/images/install.sh"
  sha256sum "$tmp/install.sh" | tee "$CL_STATE_DIR/kube-ovn-install.sh.sha256"
  (cd "$tmp" && POD_CIDR="$KUBEOVN_POD_CIDR" POD_GATEWAY="$KUBEOVN_POD_GATEWAY" SVC_CIDR="$KUBEOVN_SVC_CIDR" \
    JOIN_CIDR="$KUBEOVN_JOIN_CIDR" bash install.sh)
  rm -rf "$tmp"
  kubectl -n kube-system rollout status deploy/kube-ovn-controller --timeout=600s
  done_step kube-ovn
fi

# ------------------------------------------------------------------ storage
if step storage "local-path-provisioner ${LOCAL_PATH_PROVISIONER_VERSION}"; then
  kubectl apply -f "https://raw.githubusercontent.com/rancher/local-path-provisioner/${LOCAL_PATH_PROVISIONER_VERSION}/deploy/local-path-storage.yaml"
  kubectl patch storageclass local-path -p '{"metadata":{"annotations":{"storageclass.kubernetes.io/is-default-class":"true"}}}'
  done_step storage
fi

# ------------------------------------------------------------------ web console (always reconciled)
step web "CloudLab web console (build + serve)" always || true
kubectl apply -f "$CL_SRC/infrastructure/cloudlab-system/namespace.yaml"
mkdir -p /opt/cloudlab/web
chown -R 1000:1000 /opt/cloudlab/src /opt/cloudlab/web
kubectl -n cloudlab-system delete job cloudlab-web-build --ignore-not-found
sed "s#__NODE_BUILD_IMAGE__#${NODE_BUILD_IMAGE}#" "$CL_SRC/infrastructure/cloudlab-system/web-build-job.yaml" | kubectl apply -f -
cl_log "Building the frontend inside the cluster (npm ci + vite build); this can take several minutes"
if ! kubectl -n cloudlab-system wait --for=condition=complete job/cloudlab-web-build --timeout=1200s; then
  kubectl -n cloudlab-system logs job/cloudlab-web-build --tail=80 || true
  cl_die "frontend build failed"
fi
# ------------------------------------------------------------------ LIVE LAB API (always reconciled)
step api "CloudLab LIVE LAB API (build + run)" always || true
install -d -o 1000 -g 1000 -m 0755 /opt/cloudlab/api /var/cache/cloudlab/go
install -d -o 65532 -g 65532 -m 0750 /var/lib/cloudlab/api /var/log/cloudlab/api
touch /var/log/cloudlab/api/audit.log && chown 65532:65532 /var/log/cloudlab/api/audit.log && chmod 0640 /var/log/cloudlab/api/audit.log
chattr +a /var/log/cloudlab/api/audit.log 2>/dev/null || cl_warn "could not make api audit.log append-only (chattr +a)"
api_version="src-$(cd "$CL_SRC/services/api" && find . -type f \( -name '*.go' -o -name 'go.*' \) | LC_ALL=C sort | xargs cat | sha256sum | cut -c1-12)"
kubectl apply -f "$CL_SRC/infrastructure/cloudlab-system/api-rbac.yaml"
kubectl -n cloudlab-system delete job cloudlab-api-build --ignore-not-found
sed -e "s#__GO_BUILD_IMAGE__#${GO_BUILD_IMAGE}#" -e "s#__API_VERSION__#${api_version}#" \
  "$CL_SRC/infrastructure/cloudlab-system/api-build-job.yaml" | kubectl apply -f -
cl_log "Building the LIVE LAB API inside the cluster (go build, modules verified against go.sum)"
if ! kubectl -n cloudlab-system wait --for=condition=complete job/cloudlab-api-build --timeout=900s; then
  kubectl -n cloudlab-system logs job/cloudlab-api-build --tail=80 || true
  cl_die "API build failed"
fi
sed -e "s#__API_RUN_IMAGE__#${API_RUN_IMAGE}#" -e "s#__KUBEOVN_JOIN_CIDR__#${KUBEOVN_JOIN_CIDR}#" -e "s#__PROBE_IMAGE__#${PROBE_IMAGE}#" \
  "$CL_SRC/infrastructure/cloudlab-system/api.yaml" | kubectl apply -f -
kubectl -n cloudlab-system rollout restart deploy/cloudlab-api
kubectl -n cloudlab-system rollout status deploy/cloudlab-api --timeout=300s

sed "s#__WEB_SERVE_IMAGE__#${WEB_SERVE_IMAGE}#" "$CL_SRC/infrastructure/cloudlab-system/web.yaml" | kubectl apply -f -
kubectl -n cloudlab-system rollout restart deploy/cloudlab-web
kubectl -n cloudlab-system rollout status deploy/cloudlab-web --timeout=300s
cl_audit "provision profile=$profile kubeovn=$KUBEOVN_VERSION k8s=$KUBERNETES_MINOR"

cat > /etc/cloudlab-installed.env <<INSTALLED
PROFILE=$profile
KUBERNETES=$(kubectl version -o json | jq -r .serverVersion.gitVersion)
KUBEOVN=$KUBEOVN_VERSION
INSTALLED_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
INSTALLED
cl_ok "Provisioning complete. Console and LIVE LAB API are running (reach them through Start-CloudLab on Windows)."
