# Traceability: D3, D4, FR-WM-01, FR-WM-07, FR-SI-01 (Subset A), NFR-SEC-01, Constitution Principle VI
locals {
  name_prefix = "everlast-${var.environment}"
}

# 1. Single Cloud Storage Bucket per Environment (docs/solution-architecture.md §4.1 & §5.2)
resource "google_storage_bucket" "workspace" {
  project                     = var.project_id
  name                        = "${var.project_id}-${local.name_prefix}-workspace"
  location                    = upper(var.region)
  storage_class               = "STANDARD"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = var.force_destroy_bucket
  labels                      = var.labels

  versioning {
    enabled = true
  }

  # Permanent notebook deletion (FR-WM-01): purged generations must not survive in soft-delete storage.
  soft_delete_policy {
    retention_duration_seconds = 0
  }

  # Purge incomplete multipart uploads and noncurrent object versions after 7 days (FR-WM-07, §5.2)
  lifecycle_rule {
    condition {
      age = 1
    }
    action {
      type = "AbortIncompleteMultipartUpload"
    }
  }

  lifecycle_rule {
    condition {
      num_newer_versions = 3
      with_state         = "ARCHIVED"
    }
    action {
      type = "Delete"
    }
  }

  # Allow browser direct uploads via size-constrained signed URLs (FR-WM-07: <= 200,000,000 bytes)
  cors {
    origin          = var.cors_allowed_origins
    method          = ["GET", "HEAD", "PUT", "POST", "OPTIONS"]
    response_header = ["Content-Type", "Content-Length", "ETag", "x-goog-resumable", "x-goog-content-length-range"]
    max_age_seconds = 3600
  }
}

# Bucket-scoped Least-Privilege IAM (docs/solution-architecture.md §5.1)
resource "google_storage_bucket_iam_member" "api_object_user" {
  bucket = google_storage_bucket.workspace.name
  role   = "roles/storage.objectUser"
  member = "serviceAccount:${var.api_service_account_email}"
}

resource "google_storage_bucket_iam_member" "worker_object_user" {
  bucket = google_storage_bucket.workspace.name
  role   = "roles/storage.objectUser"
  member = "serviceAccount:${var.worker_service_account_email}"
}

# everlast-render (specs/009, security review 2026-10-23): least privilege. Read source objects only under the
# notebook namespace; create only normalization outputs (no overwrite/delete, no bucket-wide objectUser).
resource "google_storage_bucket_iam_member" "render_object_viewer" {
  count  = var.render_service_account_email == "" ? 0 : 1
  bucket = google_storage_bucket.workspace.name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${var.render_service_account_email}"

  condition {
    title       = "render-read-source-objects"
    description = "Only objects under notebooks/ (source uploads and Drive exports)"
    expression  = "resource.name.startsWith(\"projects/_/buckets/${google_storage_bucket.workspace.name}/objects/notebooks/\")"
  }
}

# [009-multimodal-ingestion-sync] T072, FR-SI-01. Extract from the remaining
# path so an ID named "sources" or "normalized" cannot act as a directory.
locals {
  render_notebook_path = "resource.name.extract(\"/notebooks/{path}\")"
  render_source_path   = "${local.render_notebook_path}.extract(\"/sources/{tail}\")"
  render_output_file   = "${local.render_source_path}.extract(\"/normalized/{file}\")"
}

resource "google_storage_bucket_iam_member" "render_object_creator" {
  count  = var.render_service_account_email == "" ? 0 : 1
  bucket = google_storage_bucket.workspace.name
  role   = "roles/storage.objectCreator"
  member = "serviceAccount:${var.render_service_account_email}"

  condition {
    title       = "render-write-normalized-outputs"
    description = "Only notebooks/{notebook}/sources/{source}/normalized/* outputs"
    # IAM Conditions has no regex match. Comparing each ID with the text up to
    # the next required directory rejects extra path segments and empty IDs.
    expression = trimspace(<<-CEL
      resource.name.startsWith("projects/_/buckets/${google_storage_bucket.workspace.name}/objects/notebooks/") &&
      resource.name.extract("/notebooks/{n}/") != "" &&
      resource.name.extract("/notebooks/{n}/") == resource.name.extract("/notebooks/{n}/sources/") &&
      ${local.render_notebook_path}.extract("/sources/{s}/") != "" &&
      ${local.render_notebook_path}.extract("/sources/{s}/") == ${local.render_notebook_path}.extract("/sources/{s}/normalized/") &&
      ${local.render_output_file} != "" &&
      !${local.render_output_file}.startsWith("/") &&
      ${local.render_source_path}.extract("/normalized/{dir}/") == ""
    CEL
    )
  }
}

# 2. Artifact Registry for Cloud Run Container Images (europe-west4)
resource "google_artifact_registry_repository" "containers" {
  project       = var.project_id
  location      = var.region
  repository_id = "${local.name_prefix}-containers"
  description   = "Container images for Everlast LM Cloud Run services (${var.environment})"
  format        = "DOCKER"
  labels        = var.labels

  cleanup_policies {
    id     = "keep-recent-10"
    action = "KEEP"
    most_recent_versions {
      keep_count = 10
    }
  }
}

resource "google_artifact_registry_repository_iam_member" "ci_writer" {
  project    = var.project_id
  location   = google_artifact_registry_repository.containers.location
  repository = google_artifact_registry_repository.containers.name
  role       = "roles/artifactregistry.writer"
  member     = "serviceAccount:${var.ci_deployer_service_account_email}"
}

# 3. Secret Manager Secrets (Regional EU replication per D3 & Constitution Principle VI)
locals {
  managed_secrets = {
    app_session_secret = "HMAC signing secret for Everlast LM session cookies and answer-bound citation tokens"
    oidc_client_config = "JSON configuration for generic OIDC/SAML corporate identity provider (D6)"
  }
}

resource "google_secret_manager_secret" "secrets" {
  for_each = local.managed_secrets

  project   = var.project_id
  secret_id = "${local.name_prefix}-${replace(each.key, "_", "-")}"
  labels    = var.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }
}

resource "google_secret_manager_secret_iam_member" "api_secret_accessor" {
  for_each = google_secret_manager_secret.secrets

  project   = var.project_id
  secret_id = each.value.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${var.api_service_account_email}"
}

resource "google_secret_manager_secret_iam_member" "worker_secret_accessor" {
  for_each = google_secret_manager_secret.secrets

  project   = var.project_id
  secret_id = each.value.secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${var.worker_service_account_email}"
}

# Delegated Drive OAuth client secret (D11, FR-SI-01). Kept out of `managed_secrets`: it is mounted only once a
# version exists (`mount_delegated_oauth_secret`). Per-user refresh tokens are created at runtime, not here.
resource "google_secret_manager_secret" "delegated_oauth_client" {
  count     = var.enable_v3_ingestion ? 1 : 0
  project   = var.project_id
  secret_id = "${local.name_prefix}-delegated-oauth-client-secret"
  labels    = var.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }
}

resource "google_secret_manager_secret_iam_member" "delegated_oauth_client" {
  for_each = var.enable_v3_ingestion ? {
    api    = var.api_service_account_email
    worker = var.worker_service_account_email
  } : {}

  project   = var.project_id
  secret_id = google_secret_manager_secret.delegated_oauth_client[0].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${each.value}"
}

# Package 4.5.8 (FR-GA-01, D3, D31, CC-07): HMAC signing secret for everlast_gst_v1.* guest session tokens.
# EU-replicated and accessible ONLY by everlast-api-sa (never web, worker, or render).
resource "google_secret_manager_secret" "guest_session_secret" {
  count     = var.guest_access_enabled ? 1 : 0
  project   = var.project_id
  secret_id = "${local.name_prefix}-guest-session-secret"
  labels    = var.labels

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }
}

resource "google_secret_manager_secret_iam_member" "api_guest_session_secret" {
  count     = var.guest_access_enabled ? 1 : 0
  project   = var.project_id
  secret_id = google_secret_manager_secret.guest_session_secret[0].secret_id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${var.api_service_account_email}"
}

# 4. Document AI Layout Parser Processor for Scanned/Tabular PDFs (FR-SI-01 Subset A, Gate v1.0 #1)
locals {
  # Document AI uses multi-regional "eu" location for European data residency
  documentai_location = startswith(var.region, "europe-") ? "eu" : "us"
}

resource "google_document_ai_processor" "layout_parser" {
  project      = var.project_id
  location     = local.documentai_location
  display_name = "${local.name_prefix}-layout-parser"
  type         = "LAYOUT_PARSER_PROCESSOR"
}
