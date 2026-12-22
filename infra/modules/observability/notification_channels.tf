# Notification channels and severity-based routing for Everlast LM error alerting.
# Traceability: D3, D4, D24, D28, NFR-SEC-01, NFR-OBS-01..03.
# All channels use monitoring.googleapis.com (already in baseline_v1_apis); no new GCP APIs are enabled.

locals {
  alert_channel_labels = {
    app         = "everlast-lm"
    environment = var.environment
    managed_by  = "opentofu"
  }

  # Primary (Tier 1) channels receive WARNING, ERROR, and CRITICAL incidents.
  primary_email_set   = toset(var.alert_notification_channels.primary_emails)
  primary_webhook_set = toset(var.alert_notification_channels.primary_webhooks)

  # Escalation (Tier 2) channels receive CRITICAL incidents (and ERROR incidents when escalate_on_error = true).
  escalation_email_set   = toset(var.alert_notification_channels.escalation_emails)
  escalation_webhook_set = toset(var.alert_notification_channels.escalation_webhooks)

  enable_slack     = var.alert_notification_channels.slack_channel_name != ""
  enable_pubsub    = var.alert_notification_channels.pubsub_topic != ""
  enable_pagerduty = var.alert_notification_channels.enable_pagerduty

  primary_channels = concat(
    [for email in var.alert_notification_channels.primary_emails : google_monitoring_notification_channel.primary_email[email].name],
    local.enable_slack ? [google_monitoring_notification_channel.slack[0].name] : [],
    [for name in var.alert_notification_channels.primary_webhooks : google_monitoring_notification_channel.primary_webhook[name].name],
    local.enable_pubsub ? [google_monitoring_notification_channel.pubsub[0].name] : [],
    var.alert_notification_channels.primary_channel_ids,
  )

  escalation_channels = concat(
    [for email in var.alert_notification_channels.escalation_emails : google_monitoring_notification_channel.escalation_email[email].name],
    local.enable_pagerduty ? [google_monitoring_notification_channel.pagerduty[0].name] : [],
    [for name in var.alert_notification_channels.escalation_webhooks : google_monitoring_notification_channel.escalation_webhook[name].name],
    var.alert_notification_channels.escalation_channel_ids,
  )

  # Plan-time known booleans keep dynamic notification_channel_strategy blocks deterministic before apply.
  has_primary_channels = (
    length(var.alert_notification_channels.primary_emails) > 0 ||
    local.enable_slack ||
    length(var.alert_notification_channels.primary_webhooks) > 0 ||
    local.enable_pubsub ||
    length(var.alert_notification_channels.primary_channel_ids) > 0
  )

  has_escalation_channels = (
    length(var.alert_notification_channels.escalation_emails) > 0 ||
    local.enable_pagerduty ||
    length(var.alert_notification_channels.escalation_webhooks) > 0 ||
    length(var.alert_notification_channels.escalation_channel_ids) > 0
  )

  critical_channels     = concat(local.primary_channels, local.escalation_channels)
  has_critical_channels = local.has_primary_channels || local.has_escalation_channels

  error_channels     = var.alert_strategy.escalate_on_error ? concat(local.primary_channels, local.escalation_channels) : local.primary_channels
  has_error_channels = var.alert_strategy.escalate_on_error ? local.has_critical_channels : local.has_primary_channels

  warning_channels     = local.primary_channels
  has_warning_channels = local.has_primary_channels

  severity_channels = {
    CRITICAL = local.critical_channels
    ERROR    = local.error_channels
    WARNING  = local.warning_channels
  }

  severity_has_channels = {
    CRITICAL = local.has_critical_channels
    ERROR    = local.has_error_channels
    WARNING  = local.has_warning_channels
  }

  severity_renotify_interval = {
    CRITICAL = var.alert_strategy.critical_renotify_interval
    ERROR    = var.alert_strategy.error_renotify_interval
    WARNING  = var.alert_strategy.warning_renotify_interval
  }
}

# ---------------------------------------------------------------------------
# Tier 1 — Primary Notification Channels
# ---------------------------------------------------------------------------

resource "google_monitoring_notification_channel" "primary_email" {
  for_each = local.primary_email_set

  project      = var.project_id
  display_name = "Everlast LM (${var.environment}) Primary Email: ${each.value}"
  type         = "email"
  description  = "Primary operator email channel for Everlast LM ${var.environment} incidents."
  enabled      = true
  labels = {
    email_address = each.value
  }
  user_labels = merge(local.alert_channel_labels, { tier = "primary" })
}

resource "google_monitoring_notification_channel" "slack" {
  count = local.enable_slack ? 1 : 0

  project      = var.project_id
  display_name = "Everlast LM (${var.environment}) Slack: ${var.alert_notification_channels.slack_channel_name}"
  type         = "slack"
  description  = "Primary ChatOps Slack channel for Everlast LM ${var.environment} incident visibility."
  enabled      = true
  labels = {
    channel_name = var.alert_notification_channels.slack_channel_name
  }
  sensitive_labels {
    auth_token = var.alert_notification_secrets.slack_auth_token
  }
  user_labels = merge(local.alert_channel_labels, { tier = "primary" })

  lifecycle {
    precondition {
      condition     = var.alert_notification_secrets.slack_auth_token != ""
      error_message = "alert_notification_secrets.slack_auth_token must be set when alert_notification_channels.slack_channel_name is non-empty."
    }
  }
}

resource "google_monitoring_notification_channel" "primary_webhook" {
  for_each = local.primary_webhook_set

  project      = var.project_id
  display_name = "Everlast LM (${var.environment}) Primary Webhook: ${each.key}"
  type         = "webhook_tokenauth"
  description  = "Primary HTTPS webhook channel (${each.key}) for Everlast LM ${var.environment} incidents."
  enabled      = true
  labels = {
    url = lookup(var.alert_notification_secrets.webhook_urls, each.key, "")
  }
  user_labels = merge(local.alert_channel_labels, { tier = "primary", webhook = each.key })

  lifecycle {
    precondition {
      condition     = can(regex("^https://", lookup(var.alert_notification_secrets.webhook_urls, each.key, "")))
      error_message = "alert_notification_secrets.webhook_urls[\"${each.key}\"] must be a non-empty https:// URL."
    }
  }
}

resource "google_monitoring_notification_channel" "pubsub" {
  count = local.enable_pubsub ? 1 : 0

  project      = var.project_id
  display_name = "Everlast LM (${var.environment}) Pub/Sub Automation"
  type         = "pubsub"
  description  = "Pub/Sub channel for automated incident workflows, ticketing, or custom escalation."
  enabled      = true
  labels = {
    topic = var.alert_notification_channels.pubsub_topic
  }
  user_labels = merge(local.alert_channel_labels, { tier = "primary" })
}

# ---------------------------------------------------------------------------
# Tier 2 — Escalation Notification Channels
# ---------------------------------------------------------------------------

resource "google_monitoring_notification_channel" "escalation_email" {
  for_each = local.escalation_email_set

  project      = var.project_id
  display_name = "Everlast LM (${var.environment}) Escalation Email: ${each.value}"
  type         = "email"
  description  = "Escalation email channel notified for CRITICAL incidents (and ERROR when escalate_on_error = true)."
  enabled      = true
  labels = {
    email_address = each.value
  }
  user_labels = merge(local.alert_channel_labels, { tier = "escalation" })
}

resource "google_monitoring_notification_channel" "pagerduty" {
  count = local.enable_pagerduty ? 1 : 0

  project      = var.project_id
  display_name = "Everlast LM (${var.environment}) PagerDuty Escalation"
  type         = "pagerduty"
  description  = "Tier-2 PagerDuty escalation channel for on-call routing, acknowledgments, and multi-step escalation."
  enabled      = true
  sensitive_labels {
    service_key = var.alert_notification_secrets.pagerduty_service_key
  }
  user_labels = merge(local.alert_channel_labels, { tier = "escalation" })

  lifecycle {
    precondition {
      condition     = var.alert_notification_secrets.pagerduty_service_key != ""
      error_message = "alert_notification_secrets.pagerduty_service_key must be set when alert_notification_channels.enable_pagerduty is true."
    }
  }
}

resource "google_monitoring_notification_channel" "escalation_webhook" {
  for_each = local.escalation_webhook_set

  project      = var.project_id
  display_name = "Everlast LM (${var.environment}) Escalation Webhook: ${each.key}"
  type         = "webhook_tokenauth"
  description  = "Escalation HTTPS webhook channel (${each.key}) for CRITICAL Everlast LM ${var.environment} incidents."
  enabled      = true
  labels = {
    url = lookup(var.alert_notification_secrets.webhook_urls, each.key, "")
  }
  user_labels = merge(local.alert_channel_labels, { tier = "escalation", webhook = each.key })

  lifecycle {
    precondition {
      condition     = can(regex("^https://", lookup(var.alert_notification_secrets.webhook_urls, each.key, "")))
      error_message = "alert_notification_secrets.webhook_urls[\"${each.key}\"] must be a non-empty https:// URL."
    }
  }
}
