mock_provider "azurerm" {
  mock_data "azurerm_client_config" {
    defaults = {
      tenant_id = "00000000-0000-0000-0000-000000000000"
    }
  }
}

variables {
  resource_group_name     = "example-rg"
  web_app_name            = "example-web-app"
  key_vault_name          = "example-key-vault"
  blizzard_client_id      = "example-client-id"
  postgres_admin_password = "example-password-for-testing"
}

run "accept_nonempty_application_settings" {
  command = plan

  assert {
    condition     = azurerm_postgresql_flexible_server.rosters.public_network_access_enabled == false
    error_message = "The roster database must not have public network access."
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

run "reject_short_database_password" {
  command = plan

  variables {
    postgres_admin_password = "short"
  }

  expect_failures = [var.postgres_admin_password]
}
