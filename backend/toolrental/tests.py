import threading
from datetime import datetime, timedelta
from decimal import Decimal as D

from django.db import connection
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from bookings.models import Service
from config.exceptions import BusinessError
from config.testing import make_farmer, make_users

from . import services
from . import settlement as engine
from .models import DepositLedger, ToolPolicy, ToolRental, ToolUnit


def ist(y, m, d, h=9, mi=0):
    return timezone.make_aware(datetime(y, m, d, h, mi))


MON = ist(2026, 8, 3, 9)                    # checkout Monday 09:00
EXPECTED = MON.date()                       # promised back the same day -> 1 agreed day, due Tuesday 00:00


def settle(returned_at, damage=0, deposit=1000, expected=EXPECTED, replacement=None, policy=None):
    return engine.compute_settlement(daily_rate=D("300"), checkout_at=MON, expected_return_date=expected,
                                     returned_at=returned_at, deposit_held=deposit, damage_amount=damage,
                                     replacement_value=replacement, policy=policy)


class EngineTests(TestCase):
    def test_on_time_one_day_refunds_rest(self):
        s = settle(ist(2026, 8, 3, 18))
        self.assertEqual((s.rental_days, s.late_days), (1, 0))
        self.assertEqual((s.rental_charge, s.late_charge, s.refund_due, s.outstanding), (D("300"), D("0"), D("700"), D("0")))

    def test_exactly_three_days_late_not_double_counted(self):
        # due Tue 00:00; back Thu 08:00 = 56h late = 3 started days. Rental stays at 1 agreed day.
        s = settle(ist(2026, 8, 6, 8))
        self.assertEqual(s.late_days, 3)
        self.assertEqual(s.rental_days, 1)
        self.assertEqual(s.rental_charge + s.late_charge, D("1200"))
        self.assertEqual(s.late_charge, D("900"))

    def test_late_boundaries(self):
        self.assertEqual(settle(ist(2026, 8, 4, 0, 0)).late_days, 0)   # exactly at due moment
        self.assertEqual(settle(ist(2026, 8, 4, 0, 1)).late_days, 1)   # one minute later starts a day
        self.assertEqual(settle(ist(2026, 8, 5, 0, 0)).late_days, 1)
        self.assertEqual(settle(ist(2026, 8, 5, 0, 1)).late_days, 2)

    def test_damage_less_than_deposit_refunds_rest(self):
        s = settle(ist(2026, 8, 3, 18), damage=400)
        self.assertEqual(s.total_charges, D("700"))
        self.assertEqual((s.deposit_applied, s.refund_due, s.outstanding), (D("700"), D("300"), D("0")))

    def test_damage_more_than_deposit_leaves_outstanding(self):
        s = settle(ist(2026, 8, 3, 18), damage=1500)
        self.assertEqual((s.refund_due, s.deposit_applied, s.outstanding), (D("0"), D("1000"), D("800")))

    def test_three_days_late_with_cracked_tank(self):
        s = settle(ist(2026, 8, 6, 8), damage=400)
        self.assertEqual(s.total_charges, D("1600"))
        self.assertEqual((s.refund_due, s.outstanding), (D("0"), D("600")))

    def test_damage_never_negative_and_capped_to_replacement(self):
        self.assertEqual(settle(ist(2026, 8, 3, 18), damage=-50).damage_charge, D("0"))
        s = settle(ist(2026, 8, 3, 18), damage=5000, replacement=D("2500"))
        self.assertEqual(s.damage_charge, D("2500"))

    def test_early_return_charges_only_days_used(self):
        s = engine.compute_settlement(daily_rate=D("300"), checkout_at=MON, expected_return_date=EXPECTED + timedelta(days=4),
                                      returned_at=ist(2026, 8, 4, 8), deposit_held=1000)
        self.assertEqual((s.agreed_days, s.rental_days), (5, 1))

    def test_late_multiplier_and_no_deposit_held(self):
        p = engine.Policy(late_rate_multiplier=D("1.5"))
        s = settle(ist(2026, 8, 6, 8), deposit=0, policy=p)
        self.assertEqual(s.late_charge, D("1350"))
        self.assertEqual((s.deposit_applied, s.refund_due, s.outstanding), (D("0"), D("0"), D("1650")))

    def test_overdue_days_helper(self):
        self.assertEqual(engine.overdue_days(EXPECTED, ist(2026, 8, 3, 23)), 0)
        self.assertEqual(engine.overdue_days(EXPECTED, ist(2026, 8, 4, 10)), 1)
        self.assertEqual(engine.overdue_days(EXPECTED, ist(2026, 8, 10, 10)), 7)


class Base(TestCase):
    def setUp(self):
        Service.objects.create(code="small-tools", name="Small Tools", billing_unit="day", unit_price=D("300"))
        self.mgr, self.op = make_users()
        self.farmer = make_farmer()
        self.tool = ToolUnit.objects.create(code="SPR-01", kind="sprayer", name="Battery sprayer 16L")

    def checkout(self, tool=None, collected=True, now=MON, expected=EXPECTED, farmer=None):
        return services.checkout_tool(tool_id=(tool or self.tool).pk, farmer=farmer or self.farmer, expected_return_date=expected,
                                      user=self.mgr, deposit_collected=collected, deposit_method="cash" if collected else "", now=now)


class ServiceTests(Base):
    def test_default_deposit_comes_from_policy_not_code(self):
        ToolPolicy.objects.update_or_create(pk=1, defaults={"deposit_amount": D("1500")})
        r = self.checkout()
        self.assertEqual(r.deposit_amount, D("1500"))
        self.assertEqual(r.daily_rate, D("300"))  # snapshot from the small-tools service
        Service.objects.filter(code="small-tools").update(unit_price=D("999"))
        r.refresh_from_db()
        self.assertEqual(r.daily_rate, D("300"))

    def test_double_checkout_rejected_and_tool_marked_out(self):
        self.checkout()
        self.tool.refresh_from_db()
        self.assertEqual(self.tool.status, "checked_out")
        with self.assertRaises(BusinessError) as ctx:
            self.checkout(farmer=make_farmer("9000000001", "Other"))
        self.assertEqual(ctx.exception.code, "tool_unavailable")

    def test_db_constraint_blocks_second_open_rental(self):
        from django.db import IntegrityError, transaction
        r = self.checkout()
        with self.assertRaises(IntegrityError), transaction.atomic():
            ToolRental.objects.create(tool=self.tool, farmer=self.farmer, checkout_at=MON, expected_return_date=EXPECTED,
                                      daily_rate=D("300"), deposit_amount=D("1000"))

    def return_and_settle(self, at, damage=0, desc="Cracked tank", cond="damaged"):
        r = self.checkout()
        services.return_tool(r.pk, user=self.mgr, return_condition=cond, damage_description=desc, returned_at=at, now=at)
        return services.settle_rental(r.pk, user=self.mgr, damage_amount=damage, now=at)

    def test_settle_damage_gt_deposit_creates_balance_and_receivable(self):
        r, res = self.return_and_settle(ist(2026, 8, 6, 8), damage=400)
        self.assertEqual(r.balance_due, D("600"))
        self.assertEqual(res["outstanding"], 600)
        kinds = set(r.ledger.values_list("entry_type", flat=True))
        self.assertIn("balance_due", kinds)
        self.assertNotIn("refund", kinds)
        out = services.record_payment(r.pk, D("200"), "upi", "T1")
        self.assertEqual(out["balance_due"], D("400"))
        with self.assertRaises(BusinessError):
            services.record_payment(r.pk, D("500"), "cash")

    def test_settle_damage_lt_deposit_refunds(self):
        r, res = self.return_and_settle(ist(2026, 8, 3, 18), damage=400)
        self.assertEqual(r.balance_due, D("0"))
        refund = r.ledger.get(entry_type="refund")
        self.assertEqual(refund.amount, D("300"))

    def test_settle_is_idempotent(self):
        r, first = self.return_and_settle(ist(2026, 8, 3, 18), damage=400)
        n = DepositLedger.objects.count()
        _, second = services.settle_rental(r.pk, user=self.mgr, damage_amount=999)
        self.assertEqual(DepositLedger.objects.count(), n)
        self.assertEqual(second["refund_due"], first["refund_due"])
        self.assertTrue(second["already_settled"])

    def test_deposit_is_liability_until_applied_and_revenue_is_separate(self):
        r = self.checkout()
        s = services.money_summary()
        self.assertEqual((s["deposits_held"], s["revenue_recognised"]), (D("1000"), D("0")))
        services.return_tool(r.pk, user=self.mgr, return_condition="good", returned_at=ist(2026, 8, 6, 8), now=ist(2026, 8, 6, 8))
        services.settle_rental(r.pk, user=self.mgr, now=ist(2026, 8, 6, 8))
        s = services.money_summary()
        self.assertEqual(s["deposits_held"], D("0"))
        self.assertEqual(s["revenue_recognised"], D("1200"))  # rental 300 + late 900; deposit itself is never revenue
        self.assertEqual(s["receivables"], D("200"))

    def test_derived_overdue_not_stored(self):
        r = self.checkout()
        self.assertEqual(services.days_overdue(r, ist(2026, 8, 3, 20)), 0)
        self.assertEqual(services.days_overdue(r, ist(2026, 8, 10, 10)), 7)
        self.tool.refresh_from_db()
        self.assertEqual(self.tool.status, "checked_out")  # stored status is unchanged
        self.assertEqual(services.unit_display_status(self.tool, r, ist(2026, 8, 10, 10)), "overdue")

    def test_write_off_retains_deposit(self):
        r = self.checkout()
        services.mark_unreachable(r.pk, "phone off")
        r = services.write_off(r.pk, user=self.mgr, loss_amount=0, now=ist(2026, 8, 10, 10))
        self.assertEqual(r.status, "written_off")
        self.assertFalse(r.ledger.filter(entry_type="refund").exists())
        self.assertEqual(r.balance_due, D("1400"))  # rental 300 + 7 late days 2100 - deposit 1000
        self.tool.refresh_from_db()
        self.assertEqual(self.tool.status, "lost")

    def test_ledger_entries_contract_and_netting(self):
        r, _ = self.return_and_settle(ist(2026, 8, 6, 8), damage=400)
        rows = services.ledger_entries(self.farmer)
        self.assertTrue(rows)
        for row in rows:
            self.assertEqual(set(row), {"date", "type", "ref", "debit", "credit", "description"})
            self.assertTrue(row["debit"] == 0 or row["credit"] == 0)
        net = sum(x["debit"] - x["credit"] for x in rows)
        self.assertEqual(net, r.balance_due)  # farmer owes exactly the receivable
        services.record_payment(r.pk, D("600"), "cash")
        rows = services.ledger_entries(self.farmer)
        self.assertEqual(sum(x["debit"] - x["credit"] for x in rows), D("0"))

    def test_ledger_entries_ignores_open_rentals(self):
        self.checkout()
        self.assertEqual(services.ledger_entries(self.farmer), [])

    def test_chase_is_a_draft_with_links(self):
        r = self.checkout()
        c = services.chase_message(r, ist(2026, 8, 10, 10))
        self.assertTrue(c["draft"])
        self.assertIn("7 day", c["english"])
        self.assertTrue(c["tel_link"].startswith("tel:+91"))


class ApiTests(Base):
    def setUp(self):
        super().setUp()
        self.m, self.o = APIClient(), APIClient()
        self.m.force_authenticate(self.mgr)
        self.o.force_authenticate(self.op)

    def payload(self, **kw):
        d = {"tool": self.tool.pk, "farmer": self.farmer.pk, "expected_return_date": (timezone.localdate() + timedelta(days=2)).isoformat(),
             "deposit_collected": True, "deposit_method": "cash"}
        d.update(kw)
        return d

    def test_operator_can_checkout_and_return_but_not_settle_or_see_money(self):
        res = self.o.post("/api/v1/tool-rentals/", self.payload(), format="json")
        self.assertEqual(res.status_code, 201, res.content)
        rid = res.json()["id"]
        self.assertNotIn("balance_due", res.json())
        self.assertEqual(self.o.get(f"/api/v1/tool-rentals/{rid}/settlement-preview/").status_code, 403)
        self.assertEqual(self.o.post(f"/api/v1/tool-rentals/{rid}/settle/", {}, format="json").status_code, 403)
        self.assertEqual(self.o.post(f"/api/v1/tool-rentals/{rid}/write-off/", {}, format="json").status_code, 403)
        self.assertEqual(self.o.get("/api/v1/tool-rentals/summary/").status_code, 403)
        bad = self.o.post(f"/api/v1/tool-rentals/{rid}/return/", {"return_condition": "good", "damage_amount": 100}, format="json")
        self.assertEqual(bad.status_code, 403)
        ok = self.o.post(f"/api/v1/tool-rentals/{rid}/return/", {"return_condition": "damaged", "damage_description": "Cracked tank"}, format="json")
        self.assertEqual(ok.status_code, 200, ok.content)
        self.assertEqual(ok.json()["status"], "returned")

    def test_manager_full_flow_and_double_settle(self):
        rid = self.m.post("/api/v1/tool-rentals/", self.payload(), format="json").json()["id"]
        self.assertEqual(self.m.post("/api/v1/tool-rentals/", self.payload(), format="json").status_code, 409)
        self.m.post(f"/api/v1/tool-rentals/{rid}/return/", {"return_condition": "damaged", "damage_description": "Cracked tank"}, format="json")
        prev = self.m.get(f"/api/v1/tool-rentals/{rid}/settlement-preview/?damage_amount=400").json()
        self.assertEqual(prev["damage_charge"], 400)
        a = self.m.post(f"/api/v1/tool-rentals/{rid}/settle/", {"damage_amount": 400}, format="json")
        b = self.m.post(f"/api/v1/tool-rentals/{rid}/settle/", {"damage_amount": 400}, format="json")
        self.assertEqual((a.status_code, b.status_code), (200, 200))
        self.assertEqual(a.json()["settlement"]["refund_due"], b.json()["settlement"]["refund_due"])

    def test_board_who_has_what_and_policy(self):
        self.m.post("/api/v1/tool-rentals/", self.payload(), format="json")
        board = self.o.get("/api/v1/tool-units/").json()
        self.assertEqual(board[0]["current_rental"]["farmer_name"], self.farmer.name)
        self.assertEqual(len(self.o.get("/api/v1/tool-rentals/who-has-what/").json()), 1)
        self.assertEqual(self.o.patch("/api/v1/tool-policy/", {"deposit_amount": 5}, format="json").status_code, 403)
        self.assertEqual(self.m.patch("/api/v1/tool-policy/", {"deposit_amount": 1200}, format="json").json()["deposit_amount"], 1200)

    def test_photo_validation(self):
        from django.core.files.uploadedfile import SimpleUploadedFile
        bad = SimpleUploadedFile("a.txt", b"hello", content_type="text/plain")
        res = self.m.post("/api/v1/tool-rentals/", {**self.payload(deposit_collected="true"), "photos": bad}, format="multipart")
        self.assertEqual(res.status_code, 400, res.content)
        # a rejected photo rolls the whole checkout back
        self.assertEqual(ToolRental.objects.count(), 0)


class ConcurrencyTests(TransactionTestCase):
    def test_parallel_checkout_only_one_wins(self):
        Service.objects.create(code="small-tools", name="Small Tools", billing_unit="day", unit_price=D("300"))
        mgr, _ = make_users()
        farmers = [make_farmer(f"90000000{i:02d}", f"F{i}") for i in range(4)]
        tool = ToolUnit.objects.create(code="PMP-01", kind="pump", name="Pump")
        results = []

        def go(f):
            try:
                services.checkout_tool(tool_id=tool.pk, farmer=f, expected_return_date=timezone.localdate() + timedelta(days=1),
                                       user=mgr, deposit_collected=True, deposit_method="cash")
                results.append("ok")
            except BusinessError as e:
                results.append(e.code)
            finally:
                connection.close()

        threads = [threading.Thread(target=go, args=(f,)) for f in farmers]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(results.count("ok"), 1, results)
        self.assertEqual(ToolRental.objects.filter(tool=tool, status="open").count(), 1)
