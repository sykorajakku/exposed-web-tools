variable "resource_group_name" {
  description = "Existing resource group for the application infrastructure, not Terraform state."
  type        = string
}

variable "web_app_name" {
  description = "Globally unique Azure App Service name."
  type        = string
}

variable "location" {
  description = "Azure region for the App Service resources."
  type        = string
  default     = "Austria East"
}
