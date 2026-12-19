from decimal import Decimal

from django.db import models


class FarmField(models.Model):
    """
    One agricultural field of a farmer, saved ONCE so a returning farmer never repeats it.
    The size is kept in the unit the farmer used (original_area + unit) AND as standard acres, together
    with the conversion factor that applied at the time, so later factor changes never rewrite history.
    """

    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.CASCADE, related_name="fields")
    name = models.CharField(max_length=100)
    village = models.ForeignKey("farmers.Village", on_delete=models.PROTECT, related_name="fields")
    crop = models.CharField(max_length=60, blank=True, help_text="Current / usual crop, e.g. soybean, wheat")
    original_area = models.DecimalField(max_digits=10, decimal_places=2, help_text="Area as the farmer states it")
    original_unit = models.ForeignKey("farmers.LandUnit", on_delete=models.PROTECT, related_name="+")
    conversion_factor_used = models.DecimalField(max_digits=10, decimal_places=5, help_text="Acres per unit when recorded (snapshot)")
    declared_acres = models.DecimalField(max_digits=10, decimal_places=2, help_text="original_area x conversion_factor_used")
    # Optional map data (GeoJSON Polygon in lon/lat). mapped_acres is an ESTIMATE from the drawn boundary, not a survey.
    geometry = models.JSONField(null=True, blank=True)
    mapped_acres = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    notes = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["farmer__name", "name"]
        indexes = [models.Index(fields=["village"]), models.Index(fields=["farmer"])]
        constraints = [models.CheckConstraint(condition=models.Q(declared_acres__gt=0), name="farmfield_area_positive")]

    def __str__(self):
        return f"{self.farmer} - {self.name}"


class FieldCropRecord(models.Model):
    """Crop history: what was grown on a field in which season."""

    class Season(models.TextChoices):
        KHARIF = "kharif", "Kharif (monsoon)"
        RABI = "rabi", "Rabi (winter)"
        ZAID = "zaid", "Zaid (summer)"

    field = models.ForeignKey(FarmField, on_delete=models.CASCADE, related_name="crop_history")
    crop = models.CharField(max_length=60)
    season = models.CharField(max_length=10, choices=Season.choices)
    year = models.PositiveSmallIntegerField()
    notes = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["-year", "season"]
        constraints = [models.UniqueConstraint(fields=["field", "season", "year"], name="one_crop_per_field_season")]


class DistrictLandUnit(models.Model):
    """
    District-specific override of a land unit's acres-per-unit (a bigha is not the same size everywhere).
    Used when the field's village belongs to this district; otherwise farmers.LandUnit.acres_per_unit applies.
    """

    district = models.CharField(max_length=60)
    unit = models.ForeignKey("farmers.LandUnit", on_delete=models.CASCADE, related_name="district_overrides")
    acres_per_unit = models.DecimalField(max_digits=10, decimal_places=5)

    class Meta:
        ordering = ["district", "unit__code"]
        constraints = [
            models.UniqueConstraint(fields=["district", "unit"], name="one_override_per_district_unit"),
            models.CheckConstraint(condition=models.Q(acres_per_unit__gt=0), name="districtlandunit_factor_positive"),
        ]

    def __str__(self):
        return f"{self.unit.code} in {self.district}: {self.acres_per_unit} acre"


class FarmerGroup(models.Model):
    """A village group (e.g. a village representative booking for many farmers) with optionally agreed rates."""

    name = models.CharField(max_length=120)
    village = models.ForeignKey("farmers.Village", on_delete=models.PROTECT, related_name="farmer_groups")
    representative = models.ForeignKey("farmers.Farmer", null=True, blank=True, on_delete=models.SET_NULL, related_name="represented_groups")
    members = models.ManyToManyField("farmers.Farmer", through="GroupMembership", related_name="farmer_groups")
    notes = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        indexes = [models.Index(fields=["village"])]

    def __str__(self):
        return self.name


class GroupMembership(models.Model):
    group = models.ForeignKey(FarmerGroup, on_delete=models.CASCADE, related_name="memberships")
    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.CASCADE, related_name="group_memberships")
    joined_at = models.DateField(auto_now_add=True)

    class Meta:
        ordering = ["farmer__name"]
        constraints = [models.UniqueConstraint(fields=["group", "farmer"], name="one_membership_per_group_farmer")]


class GroupRate(models.Model):
    """Agreed unit price for a service for one group, valid in a date window. Copied onto each booking (never retroactive)."""

    group = models.ForeignKey(FarmerGroup, on_delete=models.CASCADE, related_name="rates")
    service = models.ForeignKey("bookings.Service", on_delete=models.PROTECT, related_name="+")
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    valid_from = models.DateField()
    valid_to = models.DateField(null=True, blank=True)
    note = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["group", "service", "-valid_from"]
        constraints = [
            models.CheckConstraint(condition=models.Q(unit_price__gt=0), name="grouprate_price_positive"),
            models.CheckConstraint(condition=models.Q(valid_to__isnull=True) | models.Q(valid_to__gte=models.F("valid_from")), name="grouprate_window_valid"),
        ]


class BookingRequest(models.Model):
    """
    One inbound request (call, missed call, WhatsApp, walk-in, village representative...). Nothing is lost:
    unknown callers and missed calls are first-class (farmer is optional) and can be converted to a booking later.
    """

    class Source(models.TextChoices):
        PHONE_CALL = "phone_call", "Phone call"
        MISSED_CALL = "missed_call", "Missed call"
        WHATSAPP = "whatsapp", "WhatsApp"
        WALK_IN = "walk_in", "Walk-in"
        VILLAGE_REP = "village_rep", "Village representative"
        FARMER_GROUP = "farmer_group", "Farmer group"

    class Status(models.TextChoices):
        NEW = "new", "New"
        FOLLOW_UP = "follow_up", "Follow up"
        CONTACTED = "contacted", "Contacted"
        CONVERTED = "converted", "Converted to booking"
        CLOSED = "closed", "Closed"

    farmer = models.ForeignKey("farmers.Farmer", null=True, blank=True, on_delete=models.SET_NULL, related_name="requests")
    caller_name = models.CharField(max_length=120, blank=True)
    phone = models.CharField(max_length=15, blank=True)
    village = models.ForeignKey("farmers.Village", null=True, blank=True, on_delete=models.SET_NULL, related_name="requests")
    field = models.ForeignKey(FarmField, null=True, blank=True, on_delete=models.SET_NULL, related_name="requests")
    crop = models.CharField(max_length=60, blank=True)
    service = models.ForeignKey("bookings.Service", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    required_date = models.DateField(null=True, blank=True)
    quantity = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    quantity_unit = models.CharField(max_length=30, blank=True, help_text="As the caller said it: 'bigha', 'acres', 'hours'...")
    source = models.CharField(max_length=20, choices=Source.choices, default=Source.PHONE_CALL)
    notes = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.NEW)
    group = models.ForeignKey(FarmerGroup, null=True, blank=True, on_delete=models.SET_NULL, related_name="requests")
    # Group requests: [{"farmer": <id>, "quantity": "3.5"}, ...] (one booking per entry on conversion)
    group_items = models.JSONField(default=list, blank=True)
    created_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    converted_booking = models.OneToOneField("bookings.Booking", null=True, blank=True, on_delete=models.SET_NULL, related_name="source_request")
    converted_booking_ids = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status", "-created_at"]), models.Index(fields=["phone"])]
        constraints = [
            models.CheckConstraint(condition=models.Q(quantity__isnull=True) | models.Q(quantity__gt=0), name="bookingrequest_quantity_positive"),
        ]

    def __str__(self):
        return f"Request #{self.pk} {self.caller_name or self.phone or 'unknown'}"


class RequestEvent(models.Model):
    """Timeline of a request: created, status changes, conversion, notes."""

    request = models.ForeignKey(BookingRequest, on_delete=models.CASCADE, related_name="events")
    kind = models.CharField(max_length=20)  # created | status | note | converted
    from_status = models.CharField(max_length=20, blank=True)
    to_status = models.CharField(max_length=20, blank=True)
    message = models.CharField(max_length=300, blank=True)
    actor = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
