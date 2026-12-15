"""Calendars: start every installation with a "Family birthdays" calendar that includes the members' dates of birth
(reminders 3 days before and on the day). The administrator can rename, recolour or delete it."""

from django.db import migrations


def create(apps, schema_editor):
    FamilyCalendar = apps.get_model("core", "FamilyCalendar")
    if not FamilyCalendar.objects.filter(owner__isnull=True, kind="birthdays").exists():
        FamilyCalendar.objects.create(name="Family birthdays", kind="birthdays", color="rose", remind=[3, 0],
                                      member_birthdays=True, sort_order=10,
                                      description="Members' dates of birth and birthdays added here, every year")


class Migration(migrations.Migration):

    dependencies = [("core", "0010_calendars"), ("accounts", "0011_calendars")]

    operations = [migrations.RunPython(create, migrations.RunPython.noop)]
