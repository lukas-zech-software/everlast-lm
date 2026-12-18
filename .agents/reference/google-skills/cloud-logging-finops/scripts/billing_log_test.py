"""NFR-SEC-01 / Gate v4.5: console messages must omit billing identifiers."""

import contextlib
import io
import unittest
from unittest import mock

import billing
import output


class BillingLogTest(unittest.TestCase):

  def test_scan_advisory_omits_identifiers(self):
    client = mock.Mock()
    client.list_datasets.return_value = [mock.Mock(dataset_id="dataset")]
    client.list_tables.return_value = []
    log = io.StringIO()
    with contextlib.redirect_stdout(log), mock.patch.object(
        billing, "LARGE_PROJECT_DATASET_COUNT", 1
    ), mock.patch.object(billing, "SLOW_SCAN_ADVISORY_SECONDS", 0):
      billing.scan_project_for_export_tables(client, "private-project", announce=True)
    self.assertNotIn("private-project", log.getvalue())
    self.assertIn("--billing-table", log.getvalue())

  def test_diagnostics_remain_in_report_only(self):
    log = io.StringIO()
    chain = []
    with contextlib.redirect_stdout(log):
      billing._record(chain, "local_project", "found", "private-detail", "private-table")
      output._print_billing_advisory({
          "status": "partial_window", "days_available": 17.0, "invoiced": True,
          "earliest_date": "private-date", "fallback_chain": chain,
      })
    self.assertEqual(chain[0]["table"], "private-table")
    self.assertNotIn("private-", log.getvalue())
    self.assertIn("Hybrid cost analysis", log.getvalue())


if __name__ == "__main__":
  unittest.main()
