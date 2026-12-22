module "v1_foundation" {
  source = "../../stacks/v1_foundation"

  project_id                   = var.project_id
  environment                  = "dev"
  region                       = var.region
  tasks_location               = var.tasks_location
  enable_project_services      = var.enable_project_services
  enable_model_armor           = var.enable_model_armor
  enable_identity_platform     = var.enable_identity_platform
  enable_github_wif            = var.enable_github_wif
  github_repository            = var.github_repository
  authorized_domains           = var.authorized_domains
  cors_allowed_origins         = var.cors_allowed_origins
  additional_web_origins       = var.additional_web_origins
  db_tier                      = var.db_tier
  db_availability_type         = var.db_availability_type
  db_disk_size_gb              = var.db_disk_size_gb
  db_activation_policy         = var.db_activation_policy
  api_image                    = var.api_image
  worker_image                 = var.worker_image
  web_image                    = var.web_image
  web_max_instances            = var.web_max_instances
  mount_delegated_oauth_secret = var.mount_delegated_oauth_secret
  api_min_instances            = var.api_min_instances
  api_max_instances            = var.api_max_instances
  worker_max_instances         = var.worker_max_instances
  mount_secrets                = var.mount_secrets
  max_sources_per_notebook     = var.max_sources_per_notebook
  max_notebooks_per_user       = var.max_notebooks_per_user
  deletion_protection          = var.deletion_protection

  enable_email_password_sign_in = var.enable_email_password_sign_in

  # Package 3.1 (FR-SI-01/05, specs/009): default off/empty until deployment approval.
  create_model_armor_template = var.create_model_armor_template
  enable_v3_ingestion         = var.enable_v3_ingestion
  render_image                = var.render_image
  model_armor_template_id     = var.model_armor_template_id
  google_oauth_client_id      = var.google_oauth_client_id
  google_picker_api_key       = var.google_picker_api_key
  google_picker_app_id        = var.google_picker_app_id
  drive_webhook_address       = var.drive_webhook_address

  # Package 3.2 (FR-GC-08, specs/010): default off; dev is the only planned target.
  enable_v3_code_execution             = var.enable_v3_code_execution
  code_execution_reasoning_engine      = var.code_execution_reasoning_engine
  create_code_execution_parent_runtime = var.create_code_execution_parent_runtime

  # Package 4.5.7 (FR-033, D28, specs/021): collector sidecars on by default; false is the rollback.
  otel_enabled = var.otel_enabled
  # DEV-10 (D29): development content mode; remove when the deviation closes (SRS §5.4).
  telemetry_content_mode = var.telemetry_content_mode
  otel_metrics_backend   = var.otel_metrics_backend

  # Cloud Monitoring error alerting rules, notification channels, and escalation workflow.
  alerting_enabled            = var.alerting_enabled
  alert_thresholds            = var.alert_thresholds
  alert_severities            = var.alert_severities
  alert_strategy              = var.alert_strategy
  alert_notification_channels = var.alert_notification_channels
  alert_notification_secrets  = var.alert_notification_secrets
  alert_maintenance_snoozes   = var.alert_maintenance_snoozes

  # Package 4.5.8 (FR-GA-01..06, D31): time-limited guest demo invitations & lazy Cloud SQL wake/pause.
  guest_access_enabled     = var.guest_access_enabled
  guest_contact_email      = var.guest_contact_email
  guest_idle_pause_minutes = var.guest_idle_pause_minutes

  # Business Intelligence Data Product (opt-in BigQuery views; business-intelligence/README.md).
  enable_bi_bigquery         = var.enable_bi_bigquery
  bi_billing_export_table    = var.bi_billing_export_table
  bi_trace_linked_dataset_id = var.bi_trace_linked_dataset_id
}
