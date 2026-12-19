from io import StringIO

from django.core.management import call_command
from django.test import TestCase

from config.management.commands.seed_all import counts


class SeedAllTests(TestCase):
    """The whole demo chain: runs, is idempotent, and the data it builds is internally consistent."""

    @classmethod
    def setUpTestData(cls):
        cls.out = StringIO()
        call_command("seed_all", stdout=cls.out, stderr=StringIO())
        cls.first = counts()

    def test_seeds_expected_baseline(self):
        self.assertEqual(self.first["villages"], 10)
        self.assertEqual(self.first["farmers"], 120)
        self.assertGreater(self.first["invoices"], 0)
        self.assertGreater(self.first["tool rentals"], 0)
        self.assertGreater(self.first["sync operations"], 0)  # the review queue has something to show
        self.assertIn("0 errors", self.out.getvalue())

    def test_second_run_changes_nothing(self):
        call_command("seed_all", stdout=StringIO(), stderr=StringIO())
        self.assertEqual(counts(), self.first)

    def test_consistency_check_passes_on_seeded_data(self):
        out = StringIO()
        call_command("check_demo_consistency", "--strict", stdout=out)  # raises SystemExit(1) on any error/warning
        self.assertIn("0 errors, 0 warnings", out.getvalue())

    def test_consistency_check_detects_a_broken_invoice(self):
        from finance.models import Invoice

        inv = Invoice.objects.filter(amount_paid=0, total_amount__gt=10).first()
        Invoice.objects.filter(pk=inv.pk).update(amount_paid=inv.total_amount / 2)  # paid money with no Payment rows behind it
        out = StringIO()
        with self.assertRaises(SystemExit):
            call_command("check_demo_consistency", stdout=out)
        self.assertIn(inv.reference, out.getvalue())
        self.assertIn("sum of payments", out.getvalue())

    def test_scale_mode_is_idempotent_and_consistent(self):
        call_command("seed_scale", "--villages", "6", "--farmers", "40", stdout=StringIO())
        after = counts()
        self.assertEqual(after["farmers"], 160)
        self.assertEqual(after["villages"], 16)
        call_command("seed_scale", "--villages", "6", "--farmers", "40", stdout=StringIO())
        self.assertEqual(counts(), after)
        call_command("check_demo_consistency", "--strict", stdout=StringIO())
