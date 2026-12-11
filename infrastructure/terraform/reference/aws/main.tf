# Teaching reference generated from a SIMULATED topology. It has not been applied to a real cloud account.
# Review every resource, pricing and region before use. CloudLab never applies cloud-provider Terraform automatically.

terraform {
  required_version = ">= 1.6.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.region
}

variable "region" {
  type    = string
  default = "ap-northeast-1"
}

resource "aws_vpc" "vpc_aws" {
  cidr_block           = "10.10.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags = {
    Name    = "aws-tokyo-vpc"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_subnet" "sn_aws_public" {
  vpc_id                  = aws_vpc.vpc_aws.id
  cidr_block              = "10.10.1.0/24"
  availability_zone       = "ap-northeast-1a"
  map_public_ip_on_launch = true
  tags = {
    Name    = "aws-public-1a"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_subnet" "sn_aws_private" {
  vpc_id                  = aws_vpc.vpc_aws.id
  cidr_block              = "10.10.2.0/24"
  availability_zone       = "ap-northeast-1a"
  map_public_ip_on_launch = false
  tags = {
    Name    = "aws-private-1a"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_subnet" "sn_aws_db" {
  vpc_id                  = aws_vpc.vpc_aws.id
  cidr_block              = "10.10.3.0/24"
  availability_zone       = "ap-northeast-1a"
  map_public_ip_on_launch = false
  tags = {
    Name    = "aws-database-1a"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_subnet" "sn_aws_mgmt" {
  vpc_id                  = aws_vpc.vpc_aws.id
  cidr_block              = "10.10.4.0/24"
  availability_zone       = "ap-northeast-1a"
  map_public_ip_on_launch = false
  tags = {
    Name    = "aws-management-1a"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_internet_gateway" "igw_aws" {
  vpc_id = aws_vpc.vpc_aws.id
  tags = {
    Name    = "aws-igw"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_eip" "nat_aws_eip" {
  domain = "vpc"
  tags = {
    Name    = "aws-natgw-1a-eip"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_nat_gateway" "nat_aws" {
  allocation_id = aws_eip.nat_aws_eip.id
  subnet_id     = aws_subnet.sn_aws_public.id
  tags = {
    Name    = "aws-natgw-1a"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_ec2_transit_gateway" "tgw_aws" {
  amazon_side_asn = 64512
  description     = "aws-tgw"
  tags = {
    Name    = "aws-tgw"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_ec2_transit_gateway_vpc_attachment" "tgw_aws_vpc_aws" {
  transit_gateway_id = aws_ec2_transit_gateway.tgw_aws.id
  vpc_id             = aws_vpc.vpc_aws.id
  subnet_ids         = [aws_subnet.sn_aws_private.id]
}

# dx-tokyo-primary (dxgw) is a teaching model of a private line / remote gateway. Real equivalents
# (aws_dx_gateway, aws_dx_private_virtual_interface, aws_vpn_connection) need a physical
# connection or a customer gateway and are intentionally not generated.

# dx-osaka-backup (dxgw) is a teaching model of a private line / remote gateway. Real equivalents
# (aws_dx_gateway, aws_dx_private_virtual_interface, aws_vpn_connection) need a physical
# connection or a customer gateway and are intentionally not generated.

# oci-drg (drg) is a teaching model of a private line / remote gateway. Real equivalents
# (aws_dx_gateway, aws_dx_private_virtual_interface, aws_vpn_connection) need a physical
# connection or a customer gateway and are intentionally not generated.

# azure-vpn-gw (vpn) is a teaching model of a private line / remote gateway. Real equivalents
# (aws_dx_gateway, aws_dx_private_virtual_interface, aws_vpn_connection) need a physical
# connection or a customer gateway and are intentionally not generated.

# gcp-ha-vpn (vpn) is a teaching model of a private line / remote gateway. Real equivalents
# (aws_dx_gateway, aws_dx_private_virtual_interface, aws_vpn_connection) need a physical
# connection or a customer gateway and are intentionally not generated.

resource "aws_route_table" "rt_aws_public" {
  vpc_id = aws_vpc.vpc_aws.id
  tags = {
    Name    = "aws-public-rt"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_route" "rt_aws_public_0" {
  route_table_id         = aws_route_table.rt_aws_public.id
  destination_cidr_block = "0.0.0.0/0"
  gateway_id             = aws_internet_gateway.igw_aws.id
}

resource "aws_route" "rt_aws_public_1" {
  route_table_id         = aws_route_table.rt_aws_public.id
  destination_cidr_block = "10.0.0.0/8"
  transit_gateway_id     = aws_ec2_transit_gateway.tgw_aws.id
}

resource "aws_route_table" "rt_aws_private" {
  vpc_id = aws_vpc.vpc_aws.id
  tags = {
    Name    = "aws-private-rt"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_route" "rt_aws_private_0" {
  route_table_id         = aws_route_table.rt_aws_private.id
  destination_cidr_block = "0.0.0.0/0"
  nat_gateway_id         = aws_nat_gateway.nat_aws.id
}

resource "aws_route" "rt_aws_private_1" {
  route_table_id         = aws_route_table.rt_aws_private.id
  destination_cidr_block = "10.0.0.0/8"
  transit_gateway_id     = aws_ec2_transit_gateway.tgw_aws.id
}

resource "aws_route_table" "rt_aws_db" {
  vpc_id = aws_vpc.vpc_aws.id
  tags = {
    Name    = "aws-database-rt"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_route" "rt_aws_db_0" {
  route_table_id         = aws_route_table.rt_aws_db.id
  destination_cidr_block = "10.20.0.0/16"
  transit_gateway_id     = aws_ec2_transit_gateway.tgw_aws.id
}

resource "aws_route_table" "rt_aws_mgmt" {
  vpc_id = aws_vpc.vpc_aws.id
  tags = {
    Name    = "aws-management-rt"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_route" "rt_aws_mgmt_0" {
  route_table_id         = aws_route_table.rt_aws_mgmt.id
  destination_cidr_block = "0.0.0.0/0"
  gateway_id             = aws_internet_gateway.igw_aws.id
}

resource "aws_route" "rt_aws_mgmt_1" {
  route_table_id         = aws_route_table.rt_aws_mgmt.id
  destination_cidr_block = "10.0.0.0/8"
  transit_gateway_id     = aws_ec2_transit_gateway.tgw_aws.id
}

resource "aws_route_table_association" "sn_aws_public" {
  subnet_id      = aws_subnet.sn_aws_public.id
  route_table_id = aws_route_table.rt_aws_public.id
}

resource "aws_route_table_association" "sn_aws_private" {
  subnet_id      = aws_subnet.sn_aws_private.id
  route_table_id = aws_route_table.rt_aws_private.id
}

resource "aws_route_table_association" "sn_aws_db" {
  subnet_id      = aws_subnet.sn_aws_db.id
  route_table_id = aws_route_table.rt_aws_db.id
}

resource "aws_route_table_association" "sn_aws_mgmt" {
  subnet_id      = aws_subnet.sn_aws_mgmt.id
  route_table_id = aws_route_table.rt_aws_mgmt.id
}

resource "aws_network_acl" "acl_aws_db" {
  vpc_id     = aws_vpc.vpc_aws.id
  subnet_ids = [aws_subnet.sn_aws_db.id]
  tags = {
    Name    = "aws-database-nacl"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_network_acl_rule" "acl_aws_db_ingress_100" {
  network_acl_id = aws_network_acl.acl_aws_db.id
  rule_number    = 100
  egress         = false
  protocol       = "tcp"
  rule_action    = "allow"
  cidr_block     = "10.10.2.0/24"
  from_port      = 5432
  to_port        = 5432
}

resource "aws_network_acl_rule" "acl_aws_db_ingress_110" {
  network_acl_id = aws_network_acl.acl_aws_db.id
  rule_number    = 110
  egress         = false
  protocol       = "tcp"
  rule_action    = "allow"
  cidr_block     = "10.20.0.0/16"
  from_port      = 5432
  to_port        = 5432
}

resource "aws_network_acl_rule" "acl_aws_db_ingress_120" {
  network_acl_id = aws_network_acl.acl_aws_db.id
  rule_number    = 120
  egress         = false
  protocol       = "icmp"
  rule_action    = "allow"
  cidr_block     = "10.0.0.0/8"
  icmp_type      = -1
  icmp_code      = -1
}

resource "aws_network_acl_rule" "acl_aws_db_egress_100" {
  network_acl_id = aws_network_acl.acl_aws_db.id
  rule_number    = 100
  egress         = true
  protocol       = "tcp"
  rule_action    = "allow"
  cidr_block     = "10.10.2.0/24"
  from_port      = 1024
  to_port        = 65535
}

resource "aws_network_acl_rule" "acl_aws_db_egress_110" {
  network_acl_id = aws_network_acl.acl_aws_db.id
  rule_number    = 110
  egress         = true
  protocol       = "tcp"
  rule_action    = "allow"
  cidr_block     = "10.20.0.0/16"
  from_port      = 1024
  to_port        = 65535
}

resource "aws_network_acl_rule" "acl_aws_db_egress_120" {
  network_acl_id = aws_network_acl.acl_aws_db.id
  rule_number    = 120
  egress         = true
  protocol       = "icmp"
  rule_action    = "allow"
  cidr_block     = "10.0.0.0/8"
  icmp_type      = -1
  icmp_code      = -1
}

resource "aws_security_group" "sg_aws_web" {
  name        = "aws-web-sg"
  description = "CloudLab aws-web-sg"
  vpc_id      = aws_vpc.vpc_aws.id
  tags = {
    Name    = "aws-web-sg"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_vpc_security_group_ingress_rule" "sg_aws_web_ingress_0" {
  security_group_id = aws_security_group.sg_aws_web.id
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
  cidr_ipv4         = "0.0.0.0/0"
  description       = "HTTP from anywhere"
}

resource "aws_vpc_security_group_ingress_rule" "sg_aws_web_ingress_1" {
  security_group_id = aws_security_group.sg_aws_web.id
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
  cidr_ipv4         = "0.0.0.0/0"
  description       = "HTTPS from anywhere"
}

resource "aws_vpc_security_group_ingress_rule" "sg_aws_web_ingress_2" {
  security_group_id = aws_security_group.sg_aws_web.id
  ip_protocol       = "icmp"
  from_port         = -1
  to_port           = -1
  cidr_ipv4         = "10.0.0.0/8"
}

resource "aws_vpc_security_group_egress_rule" "sg_aws_web_egress_0" {
  security_group_id = aws_security_group.sg_aws_web.id
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_security_group" "sg_aws_app" {
  name        = "aws-app-sg"
  description = "CloudLab aws-app-sg"
  vpc_id      = aws_vpc.vpc_aws.id
  tags = {
    Name    = "aws-app-sg"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_vpc_security_group_ingress_rule" "sg_aws_app_ingress_0" {
  security_group_id            = aws_security_group.sg_aws_app.id
  ip_protocol                  = "tcp"
  from_port                    = 8080
  to_port                      = 8080
  referenced_security_group_id = aws_security_group.sg_aws_web.id
  description                  = "from web tier"
}

resource "aws_vpc_security_group_ingress_rule" "sg_aws_app_ingress_1" {
  security_group_id = aws_security_group.sg_aws_app.id
  ip_protocol       = "tcp"
  from_port         = 8080
  to_port           = 8080
  cidr_ipv4         = "10.20.0.0/16"
  description       = "from OCI"
}

resource "aws_vpc_security_group_ingress_rule" "sg_aws_app_ingress_2" {
  security_group_id = aws_security_group.sg_aws_app.id
  ip_protocol       = "icmp"
  from_port         = -1
  to_port           = -1
  cidr_ipv4         = "10.0.0.0/8"
}

resource "aws_vpc_security_group_egress_rule" "sg_aws_app_egress_0" {
  security_group_id = aws_security_group.sg_aws_app.id
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_security_group" "sg_aws_db" {
  name        = "aws-db-sg"
  description = "CloudLab aws-db-sg"
  vpc_id      = aws_vpc.vpc_aws.id
  tags = {
    Name    = "aws-db-sg"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_vpc_security_group_ingress_rule" "sg_aws_db_ingress_0" {
  security_group_id            = aws_security_group.sg_aws_db.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
  referenced_security_group_id = aws_security_group.sg_aws_app.id
  description                  = "PostgreSQL from app tier"
}

resource "aws_vpc_security_group_ingress_rule" "sg_aws_db_ingress_1" {
  security_group_id = aws_security_group.sg_aws_db.id
  ip_protocol       = "icmp"
  from_port         = -1
  to_port           = -1
  cidr_ipv4         = "10.0.0.0/8"
}

resource "aws_vpc_security_group_egress_rule" "sg_aws_db_egress_0" {
  security_group_id = aws_security_group.sg_aws_db.id
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_security_group" "sg_aws_mgmt" {
  name        = "aws-mgmt-sg"
  description = "CloudLab aws-mgmt-sg"
  vpc_id      = aws_vpc.vpc_aws.id
  tags = {
    Name    = "aws-mgmt-sg"
    Project = "cloudlab-kubeovn"
    Lab     = "multi-cloud-lab"
  }
}

resource "aws_vpc_security_group_ingress_rule" "sg_aws_mgmt_ingress_0" {
  security_group_id = aws_security_group.sg_aws_mgmt.id
  ip_protocol       = "tcp"
  from_port         = 22
  to_port           = 22
  cidr_ipv4         = "192.0.2.0/24"
  description       = "SSH from admin network"
}

resource "aws_vpc_security_group_ingress_rule" "sg_aws_mgmt_ingress_1" {
  security_group_id = aws_security_group.sg_aws_mgmt.id
  ip_protocol       = "icmp"
  from_port         = -1
  to_port           = -1
  cidr_ipv4         = "10.0.0.0/8"
}

resource "aws_vpc_security_group_ingress_rule" "sg_aws_mgmt_ingress_2" {
  security_group_id = aws_security_group.sg_aws_mgmt.id
  ip_protocol       = "udp"
  from_port         = 162
  to_port           = 162
  cidr_ipv4         = "10.0.0.0/8"
  description       = "SNMP trap"
}

resource "aws_vpc_security_group_ingress_rule" "sg_aws_mgmt_ingress_3" {
  security_group_id = aws_security_group.sg_aws_mgmt.id
  ip_protocol       = "udp"
  from_port         = 514
  to_port           = 514
  cidr_ipv4         = "10.0.0.0/8"
  description       = "syslog"
}

resource "aws_vpc_security_group_egress_rule" "sg_aws_mgmt_egress_0" {
  security_group_id = aws_security_group.sg_aws_mgmt.id
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}
