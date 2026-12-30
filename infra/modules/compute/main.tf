# Traceability: D2, D3, D4, C-01, C-02, FR-WM-01, FR-WM-04, FR-WM-07, FR-SI-01..04, FR-GC-01..03, FR-GC-06, FR-UI-01, NFR-SEC-01
locals {
  name_prefix = "everlast-${var.environment}"

  common_env_vars = {
    NODE_ENV                       = var.environment == "prod" ? "production" : "development"
    GCP_PROJECT_ID                 = var.project_id
    GCP_REGION                     = var.region
    VERTEX_AI_LOCATION             = var.region
    CLOUD_SQL_CONNECTION_NAME      = var.sql_connection_name
    POSTGRES_DB                    = var.database_name
    GCS_WORKSPACE_BUCKET           = var.workspace_bucket_name
    DOCUMENT_AI_PROCESSOR_NAME     = var.document_ai_layout_processor_name
    DOCUMENT_AI_PROCESSOR_ID       = var.document_ai_layout_processor_name
    DOCUMENT_AI_LOCATION           = "eu"
    QUOTA_MAX_SOURCES_PER_NOTEBOOK = tostring(var.max_sources_per_notebook)
    QUOTA_MAX_NOTEBOOKS_PER_USER   = tostring(var.max_notebooks_per_user)
    QUOTA_MAX_SOURCE_BYTES         = "200000000" # FR-WM-07: 200 MB = 200,000,000 bytes inclusive
    QUOTA_MAX_SOURCE_WORDS         = "500000"    # FR-WM-07: 500,000 extracted words inclusive
    # DEV-10 (D29): static telemetry content mode; full only on dev (precondition on the api service).
    EVERLAST_TELEMETRY_CONTENT = var.telemetry_content_mode
  }

  api_env_vars = merge(local.common_env_vars, {
    AUTH_MODE                     = "identity-platform"
    IDENTITY_PLATFORM_API_KEY     = var.identity_platform_api_key
    IDENTITY_PLATFORM_PROVIDER_ID = var.identity_platform_provider_id
    POSTGRES_USER                 = var.api_db_iam_username
    CLOUD_TASKS_INGESTION_QUEUE   = var.ingestion_queue_name
    CLOUD_TASKS_STUDIO_QUEUE      = var.studio_queue_name
    CLOUD_TASKS_INVOKER_SA_EMAIL  = var.tasks_invoker_service_account_email
    CLOUD_TASKS_LOCATION          = var.tasks_location # queues live outside europe-west4 (no Cloud Tasks there)
    WORKER_INTERNAL_URL           = google_cloud_run_v2_service.worker.uri
    CORS_ORIGIN                   = join(",", distinct(concat([var.web_origin], var.additional_web_origins))) # FR-PL-02: only the web service origins may call the API from a browser
    PUBLIC_BASE_URL               = var.api_origin
    GUEST_ACCESS_ENABLED          = tostring(var.guest_access_enabled)
    GUEST_CONTACT_EMAIL           = var.guest_contact_email
    GUEST_IDLE_PAUSE_MINUTES      = tostring(var.guest_idle_pause_minutes)
    CLOUD_SQL_INSTANCE_NAME       = "${local.name_prefix}-pg"
    }, var.enable_v3_ingestion ? {
    # Package 3.1 delegated Drive (D11, specs/009): public OAuth/Picker identifiers only; secrets come from Secret Manager.
    GOOGLE_OAUTH_CLIENT_ID = var.google_oauth_client_id
    GOOGLE_PICKER_API_KEY  = var.google_picker_api_key
    GOOGLE_PICKER_APP_ID   = var.google_picker_app_id
  } : {}, var.code_execution_env_vars, local.otel_env.api) # Package 3.2 (FR-GC-08, specs/010): public sandbox identifiers only

  # FR-SI-01: both services exchange delegated Drive tokens with the OAuth client secret.
  delegated_secret_env = var.delegated_oauth_secret_id == "" ? {} : {
    DELEGATED_OAUTH_CLIENT_SECRET = var.delegated_oauth_secret_id
  }

  guest_session_secret_env = var.guest_access_enabled && var.mount_secrets && var.guest_session_secret_id != "" ? {
    GUEST_SESSION_SECRET = var.guest_session_secret_id
  } : {}

  worker_env_vars = merge(local.common_env_vars, {
    SERVICE_ROLE         = "worker"
    POSTGRES_USER        = var.worker_db_iam_username
    GUEST_ACCESS_ENABLED = tostring(var.guest_access_enabled)
    }, var.render_image == "" ? {} : {
    # Package 3.1 (specs/009): Office/audio normalization runs as everlast-render executions.
    RENDER_JOB_NAME     = "${local.name_prefix}-render"
    RENDER_JOB_LOCATION = var.region
    }, var.enable_v3_ingestion ? {
    SPEECH_LOCATION             = var.region # Chirp 2, europe-west4 (D3); no silent region fallback
    MODEL_ARMOR_LOCATION        = var.region
    MODEL_ARMOR_TEMPLATE_ID     = var.model_armor_template_id
    GOOGLE_OAUTH_CLIENT_ID      = var.google_oauth_client_id
    DELEGATED_SECRET_PROJECT_ID = var.project_id
    DRIVE_WEBHOOK_ADDRESS       = var.drive_webhook_address
  } : {}, local.otel_env.worker)

  # [021-observability-telemetry] T072 (FR-033, FR-034, D28): the SDK exports OTLP/HTTP to the collector sidecar on
  # IPv4 loopback; without the sidecar no OTEL_* variable is set and the SDK stays a no-op (FR-010).
  otel_env = {
    for service in ["api", "worker"] : service => var.otel_enabled ? {
      OTEL_EXPORTER_OTLP_ENDPOINT = "http://127.0.0.1:4318"
      OTEL_SERVICE_NAME           = "everlast-${service}"
    } : {}
  }

  # Rendered collector configuration (contracts/collector-config.md): api batches, worker exports synchronously (R3).
  otel_config = {
    for service, batching in { api = true, worker = false } : service => templatefile("${path.module}/otel/collector.yaml.tftpl", {
      project_id      = var.project_id
      batching        = batching
      metrics_backend = var.otel_metrics_backend
    })
  }
}

# 1. everlast-worker: Internal-only Cloud Run Service (Cloud Tasks Target, §3.3 & §5.1)
resource "google_cloud_run_v2_service" "worker" {
  project             = var.project_id
  name                = "${local.name_prefix}-worker"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_INTERNAL_ONLY"
  deletion_protection = var.deletion_protection
  labels              = var.labels

  template {
    service_account                  = var.worker_service_account_email
    timeout                          = "600s"
    max_instance_request_concurrency = 10

    scaling {
      min_instance_count = 0
      max_instance_count = var.worker_max_instances
    }

    volumes {
      name = "cloudsql"
      cloud_sql_instance {
        instances = [var.sql_connection_name]
      }
    }

    containers {
      name       = "worker"
      image      = var.worker_image
      depends_on = var.otel_enabled ? ["otel-collector"] : null

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "2"
          memory = "2Gi"
        }
        cpu_idle = true
      }

      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }

      dynamic "env" {
        for_each = local.worker_env_vars
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = local.delegated_secret_env
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = env.value
              version = "latest"
            }
          }
        }
      }

      dynamic "env" {
        for_each = local.guest_session_secret_env
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = env.value
              version = "latest"
            }
          }
        }
      }

      dynamic "env" {
        for_each = var.mount_secrets ? var.secret_ids : {}
        content {
          name = upper(env.key)
          value_source {
            secret_key_ref {
              secret  = env.value
              version = "latest"
            }
          }
        }
      }
    }
    # Collector sidecar ([021-observability-telemetry] T072; FR-033, contracts/infrastructure.md).
    dynamic "containers" {
      for_each = var.otel_enabled ? ["otel-collector"] : []
      content {
        name  = containers.value
        image = var.otel_collector_image
        args  = ["--config=env:OTELCOL_CONFIG"]

        resources {
          limits = {
            cpu    = var.otel_collector_cpu
            memory = var.otel_collector_memory
          }
          cpu_idle = true
        }

        env {
          name  = "OTELCOL_CONFIG"
          value = local.otel_config.worker
        }

        startup_probe {
          http_get {
            path = "/"
            port = 13133
          }
          period_seconds    = 2
          failure_threshold = 30
        }
        # No liveness probe: request-based billing (research R3).
      }
    }
  }
}

# Grant ONLY the Cloud Tasks OIDC invoker and everlast-api permission to invoke everlast-worker (§5.1)
resource "google_cloud_run_v2_service_iam_member" "worker_tasks_invoker" {
  project  = var.project_id
  location = google_cloud_run_v2_service.worker.location
  name     = google_cloud_run_v2_service.worker.name
  role     = "roles/run.invoker"
  member   = "serviceAccount:${var.tasks_invoker_service_account_email}"
}

resource "google_cloud_run_v2_service_iam_member" "worker_api_invoker" {
  project  = var.project_id
  location = google_cloud_run_v2_service.worker.location
  name     = google_cloud_run_v2_service.worker.name
  role     = "roles/run.invoker"
  member   = "serviceAccount:${var.api_service_account_email}"
}

# 2. everlast-api: public HTTPS backend (apps/api/Dockerfile; FR-PL-01, D26). Applies migrations at startup.
resource "google_cloud_run_v2_service" "api" {
  lifecycle {
    precondition {
      condition     = var.api_max_instances == 1
      error_message = "D16: exactly one API instance is allowed. Running chat generations are cancelled in process, the ready-source watcher polls in process, and the restart sweeps assume one instance."
    }
    # DEV-10 (D29, FR-041): complete error details and GenAI content are a dev-only exception that blocks every
    # production release (SRS §5.4).
    precondition {
      condition     = var.telemetry_content_mode == "redacted" || var.environment == "dev"
      error_message = "DEV-10: telemetry_content_mode = \"full\" is allowed on dev only; staging and prod must run \"redacted\" (D29, SRS §5.4)."
    }
    # FR-GA-06, D31: fail closed when guest demo access is enabled without an owner contact email.
    precondition {
      condition     = !var.guest_access_enabled || trimspace(var.guest_contact_email) != ""
      error_message = "FR-GA-06: guest_contact_email must be non-empty when guest_access_enabled = true."
    }
  }

  project             = var.project_id
  name                = "${local.name_prefix}-api"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = var.deletion_protection
  labels              = var.labels

  template {
    service_account                  = var.api_service_account_email
    timeout                          = "300s"
    max_instance_request_concurrency = 80

    scaling {
      min_instance_count = var.api_min_instances
      max_instance_count = var.api_max_instances
    }

    volumes {
      name = "cloudsql"
      cloud_sql_instance {
        instances = [var.sql_connection_name]
      }
    }

    containers {
      name       = "api"
      image      = var.api_image
      depends_on = var.otel_enabled ? ["otel-collector"] : null

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "2"
          memory = "1Gi"
        }
        cpu_idle          = false # D16: in-process v2 background work runs after the response (grill F6)
        startup_cpu_boost = true
      }

      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }

      dynamic "env" {
        for_each = local.api_env_vars
        content {
          name  = env.key
          value = env.value
        }
      }

      dynamic "env" {
        for_each = local.delegated_secret_env
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = env.value
              version = "latest"
            }
          }
        }
      }

      dynamic "env" {
        for_each = local.guest_session_secret_env
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = env.value
              version = "latest"
            }
          }
        }
      }

      dynamic "env" {
        for_each = var.mount_secrets ? var.secret_ids : {}
        content {
          name = upper(env.key)
          value_source {
            secret_key_ref {
              secret  = env.value
              version = "latest"
            }
          }
        }
      }
    }
    # Collector sidecar ([021-observability-telemetry] T072; FR-033, contracts/infrastructure.md).
    dynamic "containers" {
      for_each = var.otel_enabled ? ["otel-collector"] : []
      content {
        name  = containers.value
        image = var.otel_collector_image
        args  = ["--config=env:OTELCOL_CONFIG"]

        resources {
          limits = {
            cpu    = var.otel_collector_cpu
            memory = var.otel_collector_memory
          }
          cpu_idle = false
        }

        env {
          name  = "OTELCOL_CONFIG"
          value = local.otel_config.api
        }

        startup_probe {
          http_get {
            path = "/"
            port = 13133
          }
          period_seconds    = 2
          failure_threshold = 30
        }
        liveness_probe {
          http_get {
            path = "/"
            port = 13133
          }
          period_seconds    = 30
          failure_threshold = 3
        }
      }
    }
  }
}

resource "google_cloud_run_v2_service_iam_member" "api_public_invoker" {
  count    = var.allow_public_api_ingress ? 1 : 0
  project  = var.project_id
  location = google_cloud_run_v2_service.api.location
  name     = google_cloud_run_v2_service.api.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# everlast-web: the Next.js single-page app (apps/web/Dockerfile; FR-PL-02, D26). It holds no data and no secrets.
resource "google_cloud_run_v2_service" "web" {
  project             = var.project_id
  name                = "${local.name_prefix}-web"
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = var.deletion_protection
  labels              = var.labels

  template {
    service_account                  = var.web_service_account_email
    timeout                          = "60s"
    max_instance_request_concurrency = 80

    scaling {
      min_instance_count = 0 # CC-08: no idle cost
      max_instance_count = var.web_max_instances
    }

    containers {
      name  = "web"
      image = var.web_image

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
        cpu_idle          = true
        startup_cpu_boost = true
      }

      env {
        name  = "API_BASE_URL"
        value = var.api_origin
      }

      dynamic "env" {
        for_each = var.guest_access_enabled ? {
          GUEST_ACCESS_ENABLED = "true"
          GUEST_CONTACT_EMAIL  = var.guest_contact_email
        } : {}
        content {
          name  = env.key
          value = env.value
        }
      }
    }
  }
}

resource "google_cloud_run_v2_service_iam_member" "web_public_invoker" {
  project  = var.project_id
  location = google_cloud_run_v2_service.web.location
  name     = google_cloud_run_v2_service.web.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# 3. everlast-render: Cloud Run Job (C8; FR-SI-01 Subset B, specs/009 T013). One execution per conversion, started
#    by the worker with RENDER_* overrides; jobs have no idle instances, so it costs nothing while unused.
resource "google_cloud_run_v2_job" "render" {
  count               = var.render_image == "" ? 0 : 1
  project             = var.project_id
  name                = "${local.name_prefix}-render"
  location            = var.region
  deletion_protection = var.deletion_protection
  labels              = var.labels

  template {
    task_count  = 1
    parallelism = 1

    template {
      service_account = var.render_service_account_email
      timeout         = "600s"
      max_retries     = 0

      # Security review 2026-10-23: all egress goes into an isolated VPC without Cloud NAT, so the converters
      # cannot reach the internet or internal hosts; Google APIs (Cloud Storage) stay reachable via Private
      # Google Access.
      vpc_access {
        egress = "ALL_TRAFFIC"
        network_interfaces {
          network    = google_compute_network.render_isolated[0].id
          subnetwork = google_compute_subnetwork.render_isolated[0].id
        }
      }

      containers {
        name  = "render"
        image = var.render_image

        resources {
          limits = {
            cpu    = "2"
            memory = "4Gi"
          }
        }

        env {
          name  = "GCS_WORKSPACE_BUCKET"
          value = var.workspace_bucket_name
        }
        env {
          name  = "NODE_ENV"
          value = var.environment == "prod" ? "production" : "development"
        }
        # FR-006 (specs/021 T035): log lines reference `projects/<id>/traces/<TRACEPARENT trace>`.
        env {
          name  = "GCP_PROJECT_ID"
          value = var.project_id
        }
        # DEV-10 (D29): static telemetry content mode, as on api and worker.
        env {
          name  = "EVERLAST_TELEMETRY_CONTENT"
          value = var.telemetry_content_mode
        }
      }
    }
  }
}

# Isolated network for everlast-render: no Cloud NAT and no other hosts, so a converted document cannot reach the
# internet or internal services; Private Google Access keeps Cloud Storage reachable. A deny-all firewall plus a
# private googleapis.com DNS zone was rejected: the zone adds fixed idle cost (CC-08) and NAT-less egress already
# has no internet path.
resource "google_compute_network" "render_isolated" {
  count                   = var.render_image == "" ? 0 : 1
  project                 = var.project_id
  name                    = "${local.name_prefix}-render-isolated"
  auto_create_subnetworks = false
}

resource "google_compute_subnetwork" "render_isolated" {
  count                    = var.render_image == "" ? 0 : 1
  project                  = var.project_id
  name                     = "${local.name_prefix}-render-isolated"
  region                   = var.region
  network                  = google_compute_network.render_isolated[0].id
  ip_cidr_range            = "10.250.0.0/26"
  private_ip_google_access = true
}

# The worker may start executions with per-run overrides (input/output object references) and nothing else.
resource "google_cloud_run_v2_job_iam_member" "worker_render_executor" {
  count    = var.render_image == "" ? 0 : 1
  project  = var.project_id
  location = google_cloud_run_v2_job.render[0].location
  name     = google_cloud_run_v2_job.render[0].name
  role     = "roles/run.jobsExecutorWithOverrides"
  member   = "serviceAccount:${var.worker_service_account_email}"
}

# [009-multimodal-ingestion-sync] T072, FR-SI-01, NFR-SEC-01. The render
# client polls projects/.../locations/.../operations/... by ID. The job-level
# executor role does not include this project-level permission.
resource "google_project_iam_custom_role" "render_operation_reader" {
  count       = var.render_image == "" ? 0 : 1
  project     = var.project_id
  role_id     = "everlast_${var.environment}_render_operation_reader"
  title       = "Everlast LM render operation reader (${var.environment})"
  permissions = ["run.operations.get"]
}

resource "google_project_iam_member" "worker_render_operation_reader" {
  count   = var.render_image == "" ? 0 : 1
  project = var.project_id
  role    = google_project_iam_custom_role.render_operation_reader[0].name
  member  = "serviceAccount:${var.worker_service_account_email}"
}
