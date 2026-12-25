variable "resource_group_name" {
  description = "Existing resource group for the application infrastructure, not Terraform state."
  type        = string

  validation {
    condition     = length(trimspace(var.resource_group_name)) > 0
    error_message = "The resource group name must not be empty."
  }
}

variable "web_app_name" {
  description = "Globally unique Azure App Service name."
  type        = string

  validation {
    condition     = length(trimspace(var.web_app_name)) > 0
    error_message = "The web app name must not be empty."
  }
}

variable "location" {
  description = "Azure region for the App Service resources."
  type        = string
  default     = "Austria East"
}

variable "key_vault_name" {
  description = "Globally unique Azure Key Vault name (3-24 characters)."
  type        = string

  validation {
    condition     = length(trimspace(var.key_vault_name)) > 0
    error_message = "The Key Vault name must not be empty."
  }
}

variable "blizzard_client_id" {
  description = "Battle.net OAuth client ID."
  type        = string

  validation {
    condition     = length(trimspace(var.blizzard_client_id)) > 0
    error_message = "The Blizzard client ID must not be empty."
  }
}

variable "postgres_admin_password" {
  description = "Password for the privately networked roster database administrator."
  type        = string
  sensitive   = true

  validation {
    condition     = length(var.postgres_admin_password) >= 16
    error_message = "The PostgreSQL administrator password must contain at least 16 characters."
  }
}
