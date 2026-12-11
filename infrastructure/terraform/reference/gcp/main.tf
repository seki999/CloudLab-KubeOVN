# Teaching reference generated from a SIMULATED topology. It has not been applied to a real cloud account.
# Review every resource, pricing and region before use. CloudLab never applies cloud-provider Terraform automatically.

terraform {
  required_version = ">= 1.6.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
}

variable "project_id" {
  type = string
}

variable "region" {
  type    = string
  default = "asia-northeast2"
}

resource "google_compute_network" "vpc_gcp" {
  project                 = var.project_id
  name                    = "gcp-osaka-vpc"
  auto_create_subnetworks = false
}

# GCP VPC networks have no network-level CIDR; 10.40.0.0/16 is the planning range for its subnets.

resource "google_compute_subnetwork" "sn_gcp_app" {
  project       = var.project_id
  name          = "gcp-app-subnet"
  region        = var.region
  network       = google_compute_network.vpc_gcp.id
  ip_cidr_range = "10.40.2.0/24"
}

resource "google_compute_firewall" "fw_gcp_app_0" {
  project       = var.project_id
  name          = "gcp-allow-internal-0"
  network       = google_compute_network.vpc_gcp.id
  direction     = "INGRESS"
  source_ranges = ["10.0.0.0/8"]

  allow {
    protocol = "tcp"
    ports    = ["8080"]
  }
}

resource "google_compute_firewall" "fw_gcp_app_1" {
  project       = var.project_id
  name          = "gcp-allow-internal-1"
  network       = google_compute_network.vpc_gcp.id
  direction     = "INGRESS"
  source_ranges = ["10.0.0.0/8"]

  allow {
    protocol = "icmp"
  }
}
