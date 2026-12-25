resource "azurerm_service_plan" "web" {
  name                = "${var.web_app_name}-plan"
  resource_group_name = var.resource_group_name
  location            = var.location
  os_type             = "Linux"
  sku_name            = "B1"
}

data "azurerm_client_config" "current" {}

resource "azurerm_virtual_network" "web" {
  name                = "${var.web_app_name}-vnet"
  resource_group_name = var.resource_group_name
  location            = var.location
  address_space       = ["10.40.0.0/16"]
}

resource "azurerm_subnet" "web" {
  name                 = "app-service"
  resource_group_name  = var.resource_group_name
  virtual_network_name = azurerm_virtual_network.web.name
  address_prefixes     = ["10.40.1.0/24"]

  delegation {
    name = "app-service"
    service_delegation {
      name    = "Microsoft.Web/serverFarms"
      actions = ["Microsoft.Network/virtualNetworks/subnets/action"]
    }
  }
}

resource "azurerm_subnet" "postgres" {
  name                 = "postgres"
  resource_group_name  = var.resource_group_name
  virtual_network_name = azurerm_virtual_network.web.name
  address_prefixes     = ["10.40.2.0/24"]
  service_endpoints    = ["Microsoft.Storage"]

  delegation {
    name = "postgres"
    service_delegation {
      name    = "Microsoft.DBforPostgreSQL/flexibleServers"
      actions = ["Microsoft.Network/virtualNetworks/subnets/join/action"]
    }
  }
}

resource "azurerm_private_dns_zone" "postgres" {
  name                = "${var.web_app_name}.private.postgres.database.azure.com"
  resource_group_name = var.resource_group_name
}

resource "azurerm_private_dns_zone_virtual_network_link" "postgres" {
  name                  = "${var.web_app_name}-postgres-link"
  resource_group_name   = var.resource_group_name
  private_dns_zone_name = azurerm_private_dns_zone.postgres.name
  virtual_network_id    = azurerm_virtual_network.web.id
}

resource "azurerm_postgresql_flexible_server" "rosters" {
  name                          = "${var.web_app_name}-pg"
  resource_group_name           = var.resource_group_name
  location                      = var.location
  version                       = "16"
  delegated_subnet_id           = azurerm_subnet.postgres.id
  private_dns_zone_id           = azurerm_private_dns_zone.postgres.id
  public_network_access_enabled = false
  sku_name                      = var.postgres_sku_name
  storage_mb                    = 32768
  backup_retention_days         = 7

  authentication {
    active_directory_auth_enabled = true
    password_auth_enabled         = false
    tenant_id                     = data.azurerm_client_config.current.tenant_id
  }

  lifecycle {
    prevent_destroy = true
  }

  depends_on = [azurerm_private_dns_zone_virtual_network_link.postgres]
}

resource "azurerm_postgresql_flexible_server_database" "rosters" {
  name      = "rosters"
  server_id = azurerm_postgresql_flexible_server.rosters.id
  collation = "en_US.utf8"
  charset   = "UTF8"

  lifecycle {
    prevent_destroy = true
  }
}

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
  name                      = var.web_app_name
  resource_group_name       = var.resource_group_name
  location                  = var.location
  service_plan_id           = azurerm_service_plan.web.id
  https_only                = true
  virtual_network_subnet_id = azurerm_subnet.web.id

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
    DATABASE_AUTH                  = "managed-identity"
    DATABASE_HOST                  = azurerm_postgresql_flexible_server.rosters.fqdn
    DATABASE_NAME                  = azurerm_postgresql_flexible_server_database.rosters.name
    DATABASE_USER                  = var.web_app_name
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

resource "azurerm_postgresql_flexible_server_active_directory_administrator" "web" {
  server_name         = azurerm_postgresql_flexible_server.rosters.name
  resource_group_name = var.resource_group_name
  tenant_id           = data.azurerm_client_config.current.tenant_id
  object_id           = azurerm_linux_web_app.web.identity[0].principal_id
  principal_name      = azurerm_linux_web_app.web.name
  principal_type      = "ServicePrincipal"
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
