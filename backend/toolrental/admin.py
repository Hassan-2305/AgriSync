from django.contrib import admin

from .models import DepositLedger, ToolPolicy, ToolRental, ToolRentalPhoto, ToolUnit

admin.site.register(ToolPolicy)
admin.site.register(ToolUnit)
admin.site.register(ToolRental)
admin.site.register(ToolRentalPhoto)
admin.site.register(DepositLedger)
