from django.contrib import admin

from .models import (
    BookingRequest, DistrictLandUnit, FarmField, FarmerGroup, FieldCropRecord, GroupMembership, GroupRate, RequestEvent,
)

for model in (FarmField, FieldCropRecord, DistrictLandUnit, FarmerGroup, GroupMembership, GroupRate, BookingRequest, RequestEvent):
    admin.site.register(model)
