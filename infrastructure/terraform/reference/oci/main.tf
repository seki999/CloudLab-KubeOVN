# Teaching reference generated from a SIMULATED topology. It has not been applied to a real cloud account.
# Review every resource, pricing and region before use. CloudLab never applies cloud-provider Terraform automatically.

terraform {
  required_version = ">= 1.6.0"

  required_providers {
    oci = {
      source  = "oracle/oci"
      version = "~> 7.0"
    }
  }
}

variable "compartment_ocid" {
  type        = string
  description = "Target compartment OCID."
}

resource "oci_core_vcn" "vpc_oci" {
  compartment_id = var.compartment_ocid
  cidr_blocks    = ["10.20.0.0/16"]
  display_name   = "oci-osaka-vcn"
  dns_label      = "ociosakavcn"
}

resource "oci_core_internet_gateway" "igw_oci" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.vpc_oci.id
  display_name   = "oci-internet-gw"
}

resource "oci_core_nat_gateway" "nat_oci" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.vpc_oci.id
  display_name   = "oci-nat-gw"
}

resource "oci_core_drg" "drg_oci" {
  compartment_id = var.compartment_ocid
  display_name   = "oci-drg"
}

resource "oci_core_drg_attachment" "drg_oci_attachment" {
  drg_id = oci_core_drg.drg_oci.id
  vcn_id = oci_core_vcn.vpc_oci.id
}

resource "oci_core_route_table" "rt_oci_public" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.vpc_oci.id
  display_name   = "oci-public-rt"

  route_rules {
    destination       = "0.0.0.0/0"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_internet_gateway.igw_oci.id
  }
  route_rules {
    destination       = "10.0.0.0/8"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_drg.drg_oci.id
  }
}

resource "oci_core_route_table" "rt_oci_private" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.vpc_oci.id
  display_name   = "oci-private-rt"

  route_rules {
    destination       = "0.0.0.0/0"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_nat_gateway.nat_oci.id
  }
  route_rules {
    destination       = "10.0.0.0/8"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_drg.drg_oci.id
  }
}

resource "oci_core_route_table" "rt_oci_db" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.vpc_oci.id
  display_name   = "oci-database-rt"

  route_rules {
    destination       = "10.10.0.0/16"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_drg.drg_oci.id
  }
}

resource "oci_core_route_table" "rt_oci_mgmt" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.vpc_oci.id
  display_name   = "oci-management-rt"

  route_rules {
    destination       = "10.0.0.0/8"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_drg.drg_oci.id
  }
}

resource "oci_core_subnet" "sn_oci_public" {
  compartment_id             = var.compartment_ocid
  vcn_id                     = oci_core_vcn.vpc_oci.id
  cidr_block                 = "10.20.1.0/24"
  display_name               = "oci-public"
  prohibit_public_ip_on_vnic = false
  route_table_id             = oci_core_route_table.rt_oci_public.id
}

resource "oci_core_subnet" "sn_oci_private" {
  compartment_id             = var.compartment_ocid
  vcn_id                     = oci_core_vcn.vpc_oci.id
  cidr_block                 = "10.20.2.0/24"
  display_name               = "oci-private"
  prohibit_public_ip_on_vnic = true
  route_table_id             = oci_core_route_table.rt_oci_private.id
}

resource "oci_core_subnet" "sn_oci_db" {
  compartment_id             = var.compartment_ocid
  vcn_id                     = oci_core_vcn.vpc_oci.id
  cidr_block                 = "10.20.3.0/24"
  display_name               = "oci-database"
  prohibit_public_ip_on_vnic = true
  route_table_id             = oci_core_route_table.rt_oci_db.id
}

resource "oci_core_subnet" "sn_oci_mgmt" {
  compartment_id             = var.compartment_ocid
  vcn_id                     = oci_core_vcn.vpc_oci.id
  cidr_block                 = "10.20.4.0/24"
  display_name               = "oci-management"
  prohibit_public_ip_on_vnic = true
  route_table_id             = oci_core_route_table.rt_oci_mgmt.id
}

resource "oci_core_network_security_group" "nsg_oci_web" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.vpc_oci.id
  display_name   = "oci-web-nsg"
}

resource "oci_core_network_security_group_security_rule" "nsg_oci_web_ingress_0" {
  network_security_group_id = oci_core_network_security_group.nsg_oci_web.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = "0.0.0.0/0"
  source_type               = "CIDR_BLOCK"

  tcp_options {
    destination_port_range {
      min = 80
      max = 80
    }
  }
}

resource "oci_core_network_security_group_security_rule" "nsg_oci_web_ingress_1" {
  network_security_group_id = oci_core_network_security_group.nsg_oci_web.id
  direction                 = "INGRESS"
  protocol                  = "1"
  source                    = "10.0.0.0/8"
  source_type               = "CIDR_BLOCK"
}

resource "oci_core_network_security_group" "nsg_oci_app" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.vpc_oci.id
  display_name   = "oci-app-nsg"
}

resource "oci_core_network_security_group_security_rule" "nsg_oci_app_ingress_0" {
  network_security_group_id = oci_core_network_security_group.nsg_oci_app.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = "10.0.0.0/8"
  source_type               = "CIDR_BLOCK"

  tcp_options {
    destination_port_range {
      min = 8080
      max = 8080
    }
  }
}

resource "oci_core_network_security_group_security_rule" "nsg_oci_app_ingress_1" {
  network_security_group_id = oci_core_network_security_group.nsg_oci_app.id
  direction                 = "INGRESS"
  protocol                  = "1"
  source                    = "10.0.0.0/8"
  source_type               = "CIDR_BLOCK"
}

resource "oci_core_network_security_group" "nsg_oci_db" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.vpc_oci.id
  display_name   = "oci-db-nsg"
}

resource "oci_core_network_security_group_security_rule" "nsg_oci_db_ingress_0" {
  network_security_group_id = oci_core_network_security_group.nsg_oci_db.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = "10.20.2.0/24"
  source_type               = "CIDR_BLOCK"

  tcp_options {
    destination_port_range {
      min = 5432
      max = 5432
    }
  }
}

resource "oci_core_network_security_group_security_rule" "nsg_oci_db_ingress_1" {
  network_security_group_id = oci_core_network_security_group.nsg_oci_db.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = "10.20.2.0/24"
  source_type               = "CIDR_BLOCK"

  tcp_options {
    destination_port_range {
      min = 1521
      max = 1521
    }
  }
}

resource "oci_core_network_security_group_security_rule" "nsg_oci_db_ingress_2" {
  network_security_group_id = oci_core_network_security_group.nsg_oci_db.id
  direction                 = "INGRESS"
  protocol                  = "1"
  source                    = "10.0.0.0/8"
  source_type               = "CIDR_BLOCK"
}

resource "oci_core_network_security_group" "nsg_oci_mon" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.vpc_oci.id
  display_name   = "oci-monitor-nsg"
}

resource "oci_core_network_security_group_security_rule" "nsg_oci_mon_ingress_0" {
  network_security_group_id = oci_core_network_security_group.nsg_oci_mon.id
  direction                 = "INGRESS"
  protocol                  = "17"
  source                    = "10.0.0.0/8"
  source_type               = "CIDR_BLOCK"

  udp_options {
    destination_port_range {
      min = 161
      max = 162
    }
  }
}

resource "oci_core_network_security_group_security_rule" "nsg_oci_mon_ingress_1" {
  network_security_group_id = oci_core_network_security_group.nsg_oci_mon.id
  direction                 = "INGRESS"
  protocol                  = "17"
  source                    = "10.0.0.0/8"
  source_type               = "CIDR_BLOCK"

  udp_options {
    destination_port_range {
      min = 514
      max = 514
    }
  }
}

resource "oci_core_network_security_group_security_rule" "nsg_oci_mon_ingress_2" {
  network_security_group_id = oci_core_network_security_group.nsg_oci_mon.id
  direction                 = "INGRESS"
  protocol                  = "6"
  source                    = "10.0.0.0/8"
  source_type               = "CIDR_BLOCK"

  tcp_options {
    destination_port_range {
      min = 9090
      max = 9090
    }
  }
}

resource "oci_core_network_security_group_security_rule" "nsg_oci_mon_ingress_3" {
  network_security_group_id = oci_core_network_security_group.nsg_oci_mon.id
  direction                 = "INGRESS"
  protocol                  = "1"
  source                    = "10.0.0.0/8"
  source_type               = "CIDR_BLOCK"
}
