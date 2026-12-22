# Everlast LM v1.0 ("Core Grounded Workspace") Infrastructure Stack
# Traceability: SRS §5.3 v1.0 (Packages 1.1–1.4), C-01, C-02, FR-WM-01, FR-WM-04, FR-WM-07,
# FR-SI-01 (Subset A), FR-SI-03, FR-SI-04, FR-GC-01..03, FR-GC-06, FR-UI-01, NFR-SEC-01,
# NFR-EVAL-01..04, and docs/solution-architecture.md (D1–D4, D6, D13, D14).

locals {
  common_labels = {
    app         = "everlast-lm"
    environment = var.environment
    release     = "v1-0"
    managed_by  = "opentofu"
  }

  # FR-PL-02, D26: Cloud Run's deterministic URLs are known before the services exist, so the API, the upload bucket
  # and Identity Platform can name the web origin in the same apply.
  run_host_suffix      = "${data.google_project.current.number}.${var.region}.run.app"
  api_origin           = "https://everlast-${var.environment}-api-${local.run_host_suffix}"
  web_host             = "everlast-${var.environment}-web-${local.run_host_suffix}"
  web_origin           = "https://${local.web_host}"
  additional_web_hosts = [for origin in var.additional_web_origins : replace(origin, "https://", "")]
  web_origins          = distinct(concat([local.web_origin], var.additional_web_origins))

  authorized_domains   = distinct(concat(var.authorized_domains, [local.web_host], local.additional_web_hosts))
  cors_allowed_origins = distinct(concat(var.cors_allowed_origins, local.web_origins))
}

data "google_project" "current" {
  project_id = var.project_id
}

module "project_services" {
  source = "../../modules/project_services"

  project_id              = var.project_id
  enable_project_services = var.enable_project_services
  # Model Armor is mandatory from v3 for web/synced content (Constitution VI, specs/009 T023).
  enable_model_armor = var.enable_model_armor || var.enable_v3_ingestion
  # Package 3.1 ingestion APIs stay disabled until the project owner records approval (specs/009).
  enable_v3_ingestion_apis = var.enable_v3_ingestion
  enable_bi_bigquery       = var.enable_bi_bigquery
}

module "iam_identity" {
  source = "../../modules/iam_identity"

  project_id               = var.project_id
  environment              = var.environment
  region                   = var.region
  enable_identity_platform = var.enable_identity_platform
  enable_github_wif        = var.enable_github_wif
  github_repository        = var.github_repository
  authorized_domains       = local.authorized_domains
  project_number           = data.google_project.current.number
  enable_model_armor       = var.enable_model_armor || var.enable_v3_ingestion
  enable_v3_ingestion      = var.enable_v3_ingestion

  enable_email_password_sign_in = var.enable_email_password_sign_in
  otel_metrics_backend          = var.otel_metrics_backend
  guest_access_enabled          = var.guest_access_enabled

  depends_on = [module.project_services]
}

module "storage_secrets" {
  source = "../../modules/storage_secrets"

  project_id                        = var.project_id
  environment                       = var.environment
  region                            = var.region
  api_service_account_email         = module.iam_identity.api_service_account_email
  worker_service_account_email      = module.iam_identity.worker_service_account_email
  ci_deployer_service_account_email = module.iam_identity.ci_deployer_service_account_email
  render_service_account_email      = module.iam_identity.render_service_account_email
  cors_allowed_origins              = local.cors_allowed_origins
  enable_v3_ingestion               = var.enable_v3_ingestion
  guest_access_enabled              = var.guest_access_enabled
  force_destroy_bucket              = !var.deletion_protection
  labels                            = local.common_labels

  depends_on = [module.project_services]
}

module "database" {
  source = "../../modules/database"

  project_id                   = var.project_id
  environment                  = var.environment
  region                       = var.region
  tier                         = var.db_tier
  availability_type            = var.db_availability_type
  disk_size_gb                 = var.db_disk_size_gb
  activation_policy            = var.db_activation_policy
  deletion_protection          = var.deletion_protection
  api_service_account_email    = module.iam_identity.api_service_account_email
  worker_service_account_email = module.iam_identity.worker_service_account_email
  labels                       = local.common_labels

  depends_on = [module.project_services]
}

module "async_tasks" {
  source = "../../modules/async_tasks"

  project_id  = var.project_id
  environment = var.environment
  region      = var.tasks_location

  depends_on = [module.project_services]
}

# Package 3.2 (FR-GC-08, specs/010): managed Code Execution sandbox wiring, off until the owner approves it.
module "code_execution" {
  source = "../../modules/code_execution"

  project_id                = var.project_id
  environment               = var.environment
  region                    = var.region
  api_service_account_email = module.iam_identity.api_service_account_email
  enable                    = var.enable_v3_code_execution
  reasoning_engine_name     = var.code_execution_reasoning_engine
  create_parent_runtime     = var.create_code_execution_parent_runtime
  deletion_protection       = var.deletion_protection
  labels                    = local.common_labels

  depends_on = [module.project_services]
}

# Package 3.1 (FR-SI-01/05, NFR-SEC-01/02): optional fail-closed EU screening template; no idle workload.
module "ingestion_screening" {
  source = "../../modules/ingestion_screening"

  project_id                  = var.project_id
  environment                 = var.environment
  region                      = var.region
  enable_v3_ingestion         = var.enable_v3_ingestion
  create_model_armor_template = var.create_model_armor_template
  model_armor_template_id     = var.model_armor_template_id
  deletion_protection         = var.deletion_protection
  labels                      = local.common_labels

  depends_on = [module.project_services]
}

module "compute" {
  source = "../../modules/compute"

  project_id                          = var.project_id
  environment                         = var.environment
  region                              = var.region
  api_image                           = var.api_image
  worker_image                        = var.worker_image
  api_service_account_email           = module.iam_identity.api_service_account_email
  worker_service_account_email        = module.iam_identity.worker_service_account_email
  tasks_invoker_service_account_email = module.iam_identity.tasks_invoker_service_account_email
  sql_connection_name                 = module.database.connection_name
  database_name                       = module.database.database_name
  api_db_iam_username                 = module.database.api_db_iam_username
  worker_db_iam_username              = module.database.worker_db_iam_username
  workspace_bucket_name               = module.storage_secrets.workspace_bucket_name
  ingestion_queue_name                = module.async_tasks.ingestion_queue_name
  tasks_location                      = var.tasks_location
  studio_queue_name                   = module.async_tasks.studio_queue_name
  document_ai_layout_processor_name   = module.storage_secrets.document_ai_layout_processor_name
  secret_ids                          = module.storage_secrets.secret_ids
  identity_platform_api_key           = module.iam_identity.identity_platform_api_key
  identity_platform_provider_id       = var.enable_email_password_sign_in ? "password" : var.identity_platform_provider_id
  mount_secrets                       = var.mount_secrets
  api_min_instances                   = var.api_min_instances
  api_max_instances                   = var.api_max_instances
  worker_max_instances                = var.worker_max_instances
  max_sources_per_notebook            = var.max_sources_per_notebook
  max_notebooks_per_user              = var.max_notebooks_per_user
  deletion_protection                 = var.deletion_protection
  labels                              = local.common_labels
  render_image                        = var.render_image
  render_service_account_email        = module.iam_identity.render_service_account_email
  enable_v3_ingestion                 = var.enable_v3_ingestion
  model_armor_template_id             = module.ingestion_screening.template_id
  google_oauth_client_id              = var.google_oauth_client_id
  google_picker_api_key               = var.google_picker_api_key
  google_picker_app_id                = var.google_picker_app_id
  drive_webhook_address               = var.drive_webhook_address
  code_execution_env_vars             = module.code_execution.api_env_vars
  web_image                           = var.web_image
  web_service_account_email           = module.iam_identity.web_service_account_email
  web_max_instances                   = var.web_max_instances
  api_origin                          = local.api_origin
  web_origin                          = local.web_origin
  additional_web_origins              = var.additional_web_origins
  delegated_oauth_secret_id           = var.mount_delegated_oauth_secret ? module.storage_secrets.delegated_oauth_secret_id : ""
  otel_enabled                        = var.otel_enabled
  telemetry_content_mode              = var.telemetry_content_mode
  otel_metrics_backend                = var.otel_metrics_backend
  guest_access_enabled                = var.guest_access_enabled
  guest_contact_email                 = var.guest_contact_email
  guest_idle_pause_minutes            = var.guest_idle_pause_minutes
  guest_session_secret_id             = module.storage_secrets.guest_session_secret_id

  # R4: the EU _Trace bucket exists before the first span is written.
  depends_on = [module.observability]
}

# [021-observability-telemetry] T075 (FR-033, FR-035, D3, D28): EU trace and log storage, dashboard, and error alerting.
# Independent of otel_enabled, so a rollback keeps the stored telemetry and non-OTel alerting rules.
module "observability" {
  source = "../../modules/observability"

  project_id                  = var.project_id
  environment                 = var.environment
  region                      = var.region
  metrics_backend             = var.otel_metrics_backend
  otel_enabled                = var.otel_enabled
  db_active                   = var.db_activation_policy == "ALWAYS"
  labels                      = local.common_labels
  enable_bi_bigquery          = var.enable_bi_bigquery
  bi_billing_export_table     = var.bi_billing_export_table
  bi_trace_linked_dataset_id  = var.bi_trace_linked_dataset_id
  alerting_enabled            = var.alerting_enabled
  alert_thresholds            = var.alert_thresholds
  alert_severities            = var.alert_severities
  alert_strategy              = var.alert_strategy
  alert_notification_channels = var.alert_notification_channels
  alert_notification_secrets  = var.alert_notification_secrets
  alert_maintenance_snoozes   = var.alert_maintenance_snoozes

  depends_on = [module.project_services]
}
