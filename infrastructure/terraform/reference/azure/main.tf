# Teaching reference generated from a SIMULATED topology. It has not been applied to a real cloud account.
# Review every resource, pricing and region before use. CloudLab never applies cloud-provider Terraform automatically.

terraform {
  required_version = ">= 1.6.0"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }
}

provider "azurerm" {
  features {
  }
}

variable "resource_group_name" {
  type = string
}

variable "location" {
  type    = string
  default = "japaneast"
}

resource "azurerm_virtual_network" "vpc_azure" {
  name                = "azure-tokyo-vnet"
  address_space       = ["10.30.0.0/16"]
  location            = var.location
  resource_group_name = var.resource_group_name
}

resource "azurerm_subnet" "sn_azure_app" {
  name                 = "azure-app-subnet"
  resource_group_name  = var.resource_group_name
  virtual_network_name = azurerm_virtual_network.vpc_azure.name
  address_prefixes     = ["10.30.2.0/24"]
}

resource "azurerm_network_security_group" "nsg_azure_app" {
  name                = "azure-app-nsg"
  location            = var.location
  resource_group_name = var.resource_group_name

  security_rule {
    name                       = "in-0"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    destination_port_range     = "8080"
    source_address_prefix      = "10.0.0.0/8"
    destination_address_prefix = "*"
  }
  security_rule {
    name                       = "in-1"
    priority                   = 110
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Icmp"
    source_port_range          = "*"
    destination_port_range     = "*"
    source_address_prefix      = "10.0.0.0/8"
    destination_address_prefix = "*"
  }
}
