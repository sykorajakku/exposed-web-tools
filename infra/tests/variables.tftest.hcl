mock_provider "azurerm" {
  mock_data "azurerm_client_config" {
    defaults = {
      tenant_id = "00000000-0000-0000-0000-000000000000"
    }
  }
  mock_resource "azurerm_linux_web_app" {
    override_during = plan
    defaults = {
      identity = {
        type         = "SystemAssigned"
        principal_id = "11111111-1111-1111-1111-111111111111"
        tenant_id    = "00000000-0000-0000-0000-000000000000"
      }
    }
  }
}

variables {
  resource_group_name = "example-rg"
  web_app_name        = "example-web-app"
  key_vault_name      = "example-key-vault"
  blizzard_client_id  = "example-client-id"
}

run "accept_nonempty_application_settings" {
  command = plan

  assert {
    condition     = azurerm_postgresql_flexible_server.rosters.public_network_access_enabled == false
    error_message = "The roster database must not have public network access."
  }

  assert {
    condition     = azurerm_postgresql_flexible_server.rosters.authentication[0].active_directory_auth_enabled && !azurerm_postgresql_flexible_server.rosters.authentication[0].password_auth_enabled
    error_message = "The roster database must use Microsoft Entra authentication without passwords."
  }

  assert {
    condition     = azurerm_postgresql_flexible_server_active_directory_administrator.web.principal_type == "ServicePrincipal" && azurerm_postgresql_flexible_server_active_directory_administrator.web.principal_name == var.web_app_name && azurerm_postgresql_flexible_server_active_directory_administrator.web.object_id == azurerm_linux_web_app.web.identity[0].principal_id
    error_message = "The App Service managed identity must be the PostgreSQL Entra administrator."
  }

  assert {
    condition     = azurerm_linux_web_app.web.app_settings.DATABASE_AUTH == "managed-identity" && azurerm_linux_web_app.web.app_settings.DATABASE_USER == var.web_app_name && !contains(keys(azurerm_linux_web_app.web.app_settings), "DATABASE_URL")
    error_message = "The App Service must use managed identity rather than a database connection string."
  }
}

run "reject_empty_application_settings" {
  command = plan

  variables {
    resource_group_name = ""
    web_app_name        = " "
    key_vault_name      = ""
    blizzard_client_id  = ""
  }

  expect_failures = [
    var.resource_group_name,
    var.web_app_name,
    var.key_vault_name,
    var.blizzard_client_id,
  ]
}
