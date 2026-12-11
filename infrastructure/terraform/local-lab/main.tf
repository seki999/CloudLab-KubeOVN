# CloudLab-KubeOVN local lab — applies Kube-OVN manifests to the dedicated lab cluster.
# Usage: terraform init && terraform plan -out tfplan && terraform apply tfplan
# Requires the Kube-OVN CRDs to be installed (kubernetes_manifest reads the CRD schema at plan time).

terraform {
  required_version = ">= 1.6.0"

  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 2.36"
    }
  }
}

variable "kubeconfig_path" {
  description = "Kubeconfig of the dedicated CloudLab cluster (never a production cluster)."
  type        = string
  default     = "~/.kube/cloudlab-config"
}

variable "kube_context" {
  description = "Context name inside the kubeconfig."
  type        = string
  default     = "cloudlab"

  validation {
    condition     = can(regex("^cloudlab", var.kube_context))
    error_message = "Refusing to run: the context name must start with \"cloudlab\" (dedicated lab cluster only)."
  }
}

provider "kubernetes" {
  config_path    = pathexpand(var.kubeconfig_path)
  config_context = var.kube_context
}

locals {
  documents = [for d in split("\n---\n", file("${path.module}/cloudlab-kubeovn.yaml")) : yamldecode(d) if trimspace(replace(d, "/(?m)^#.*$/", "")) != ""]
  manifests = { for m in local.documents : "${m.kind}/${try(m.metadata.namespace, "_")}/${m.metadata.name}" => m }
}

resource "kubernetes_manifest" "cloudlab" {
  for_each = local.manifests
  manifest = each.value
}

output "managed_objects" {
  description = "Objects managed by this root module."
  value       = keys(local.manifests)
}
