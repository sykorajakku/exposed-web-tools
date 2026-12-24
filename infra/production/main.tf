resource "azurerm_service_plan" "web" {
  name                = "${var.web_app_name}-plan"
  resource_group_name = var.resource_group_name
  location            = var.location
  os_type             = "Linux"
  sku_name            = "B1"
}

data "azurerm_client_config" "current" {}

resource "azurerm_key_vault" "web" {
  name                       = var.key_vault_name
  resource_group_name        = var.resource_group_name
  location                   = var.location
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true
  purge_protection_enabled   = true
}

resource "azurerm_linux_web_app" "web" {
  name                = var.web_app_name
  resource_group_name = var.resource_group_name
  location            = var.location
  service_plan_id     = azurerm_service_plan.web.id
  https_only          = true

  ftp_publish_basic_authentication_enabled       = false
  webdeploy_publish_basic_authentication_enabled = false

  identity {
    type = "SystemAssigned"
  }

  app_settings = {
    HOSTNAME                       = "0.0.0.0"
    SCM_DO_BUILD_DURING_DEPLOYMENT = "false"
    APP_ORIGIN                     = "https://${var.web_app_name}.azurewebsites.net"
    BLIZZARD_CLIENT_ID             = var.blizzard_client_id
    BLIZZARD_CLIENT_SECRET         = "@Microsoft.KeyVault(VaultName=${azurerm_key_vault.web.name};SecretName=blizzard-client-secret)" 
    SESSION_SECRET                 = "@Microsoft.KeyVault(VaultName=${azurerm_key_vault.web.name};SecretName=session-secret)"
  }

  site_config {
    always_on        = true
    app_command_line = "node server.js"
    ftps_state       = "Disabled"

    application_stack {
      node_version = "24-lts"
    }
  }
}

resource "azurerm_role_assignment" "web_key_vault_secrets" {
  scope                = azurerm_key_vault.web.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_linux_web_app.web.identity[0].principal_id
}

output "web_app_name" {
  value = azurerm_linux_web_app.web.name
}

output "resource_group_name" {
  value = azurerm_linux_web_app.web.resource_group_name
}

output "web_app_url" {
  value = "https://${azurerm_linux_web_app.web.default_hostname}"
}

output "key_vault_name" {
  value = azurerm_key_vault.web.name
}
