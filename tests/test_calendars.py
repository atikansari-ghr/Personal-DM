"""Calendars: weekends, family and personal calendars, birthdays, reminders and the colour of each date.
All names and dates are synthetic."""
from datetime import date, datetime
from datetime import timezone as dt_tz
from unittest import mock

import pytest

from apps.core import calendars, config
from apps.core.models import CalendarEntry, FamilyCalendar

pytestmark = pytest.mark.django_db

NOON = datetime(2026, 12, 15, 9, 0, tzinfo=dt_tz.utc)


def _now():
    return mock.patch("django.utils.timezone.now", return_value=NOON)


def _birthdays():
    """The "Family birthdays" calendar every installation starts with (created by a migration)."""
    return FamilyCalendar.objects.filter(member_birthdays=True).first() or FamilyCalendar.objects.create(
        name="Family birthdays", kind="birthdays", color="rose", remind=[3, 0], member_birthdays=True)


def _family_cal(c, **kw):
    body = {"family": True, "name": "Work days off", "color": "violet", "remind": [1], **kw}
    r = c.post("/api/calendar/calendars", body, format="json")
    assert r.status_code == 201, r.content
    return r.json()


def test_only_the_main_admin_creates_family_calendars_and_members_create_personal_ones(clients):
    assert clients["mom"].post("/api/calendar/calendars", {"family": True, "name": "X"}, format="json").status_code == 403
    fam = _family_cal(clients["dad"])
    assert fam["family"] and fam["color"] == "violet" and fam["remind"] == [1]
    mine = clients["mom"].post("/api/calendar/calendars", {"name": "Mom's own"}, format="json").json()
    assert not mine["family"] and mine["color"] in calendars.CAL_COLORS
    # personal calendars are invisible to everyone else, family calendars to nobody
    names = {c["name"] for c in clients["son1"].get("/api/calendar/calendars").json()["calendars"]}
    assert "Work days off" in names and "Mom's own" not in names
    assert clients["son1"].patch(f"/api/calendar/calendars/{mine['id']}", {"name": "x"}, format="json").status_code == 404
    assert clients["mom"].patch(f"/api/calendar/calendars/{fam['id']}", {"name": "x"}, format="json").status_code == 403
    assert clients["dad"].post("/api/calendar/calendars", {"family": True, "name": "<b>"}, format="json").status_code == 400
    assert clients["dad"].post("/api/calendar/calendars", {"family": True, "name": "Y", "color": "red"}, format="json").status_code == 400
    assert clients["dad"].post("/api/calendar/calendars", {"family": True, "name": "Y", "remind": [2]}, format="json").status_code == 400


def test_entries_single_range_and_yearly_with_validation(clients):
    fam = _family_cal(clients["dad"])
    post = lambda c, **b: c.post("/api/calendar/entries", {"calendar": fam["id"], **b}, format="json")  # noqa: E731
    assert post(clients["dad"], title="Year-end break", start="2026-12-27", end="2026-12-31").status_code == 201
    assert post(clients["dad"], title="National Day", start="2026-09-23", repeat="yearly", remind=[0]).status_code == 201
    assert post(clients["mom"], title="Not allowed", start="2026-12-01").status_code == 403
    assert post(clients["dad"], title="Bad", start="2026-12-31", end="2026-12-01").status_code == 400
    assert post(clients["dad"], title="Bad", start="31/12/2026").status_code == 400
    assert post(clients["dad"], title="", start="2026-12-01").status_code == 400
    # an entry without a calendar goes to the person's own "My reminders"
    r = clients["mom"].post("/api/calendar/entries", {"title": "Dentist", "start": "2026-12-20"}, format="json")
    assert r.status_code == 201
    own = FamilyCalendar.objects.get(pk=r.json()["calendar"])
    assert own.owner.username == "mom" and own.name == "My reminders"
    listed = clients["son1"].get(f"/api/calendar/entries?calendar={fam['id']}").json()["entries"]
    assert [e["title"] for e in listed] == ["National Day", "Year-end break"]
    assert clients["son1"].get(f"/api/calendar/entries?calendar={own.id}").status_code == 404
    with _now():
        y = clients["son1"].get("/api/calendar/days?year=2027").json()
    days = {d["date"]: d for d in y["days"]}
    assert len(y["days"]) == 365 and "hijri" not in y["days"][0]
    assert any(e["title"] == "National Day" for e in days["2027-09-23"]["entries"])  # repeats every year
    assert not days["2027-12-28"]["entries"] or all(e["title"] != "Year-end break" for e in days["2027-12-28"]["entries"])


def test_colour_priority_fill_and_bars(clients):
    config.set_value("overview.weekend_days", ["fri", "sat"])
    fam = _family_cal(clients["dad"])
    clients["dad"].post("/api/calendar/entries", {"calendar": fam["id"], "title": "Break", "start": "2026-12-24", "end": "2026-12-26"}, format="json")
    with _now():
        r = clients["mom"].get("/api/calendar/days?start=2026-12-01&end=2026-12-31").json()
    days = {d["date"]: d for d in r["days"]}
    assert "hijri" in r["days"][0]
    # 25 Dec 2026: Friday (weekend) + Christmas in India + family break -> holiday fills, others are bars
    assert days["2026-12-25"]["fill"] == "orange" and days["2026-12-25"]["bars"] == ["violet", "yellow"]
    assert days["2026-12-24"]["fill"] == "violet" and not days["2026-12-24"]["weekend"]
    assert days["2026-12-18"]["fill"] == "yellow" and days["2026-12-18"]["weekend"]  # a Friday
    assert days["2026-12-14"]["fill"] == ""
    keys = [x["key"] for x in r["legend"]]
    assert keys[:2] == ["hol:SA", "hol:IN"] and keys[-1] == "weekend"
    assert clients["mom"].get("/api/calendar/days?start=2026-01-01&end=2027-12-31").status_code == 400
    # the Overview month widget carries the same marks
    with _now():
        m = clients["mom"].get("/api/overview/calendar?month=2026-12").json()
    assert {d["date"]: d["fill"] for d in m["days"]}["2026-12-25"] == "orange" and m["legend"]


def test_weekend_family_default_and_personal_override(clients, family):
    assert calendars.family_weekend() == [4, 5]  # Friday and Saturday
    assert clients["mom"].put("/api/calendar/family-weekend", {"weekend": ["sat", "sun"]}, format="json").status_code == 403
    assert clients["dad"].put("/api/calendar/family-weekend", {"weekend": ["sat", "sun"]}, format="json").json()["family_weekend"] == [5, 6]
    assert clients["mom"].put("/api/calendar/prefs", {"weekend": ["fri"]}, format="json").json()["weekend"] == ["fri"]
    assert calendars.weekend_for(family["mom"]) == [4]
    assert clients["mom"].put("/api/calendar/prefs", {"weekend": ["xyz"]}, format="json").status_code == 400
    assert clients["mom"].put("/api/calendar/prefs", {"weekend": None}, format="json").json()["weekend"] is None
    assert calendars.weekend_for(family["mom"]) == [5, 6]


def test_member_birthdays_show_day_and_month_only_and_hidden_calendars(clients, family):
    bday = _birthdays()
    r = clients["son2"].put("/api/calendar/prefs", {"birth_date": "2014-12-18"}, format="json")
    assert r.status_code == 200 and r.json()["birth_date"] == "2014-12-18"
    assert clients["son2"].put("/api/calendar/prefs", {"birth_date": "2099-01-01"}, format="json").status_code == 400
    with _now():
        up = clients["mom"].get("/api/calendar/upcoming").json()["items"]
        own = clients["son2"].get("/api/calendar/upcoming").json()["items"]
    item = next(i for i in up if i["calendar"] == bday.id)
    assert item["title"] == "Theo Sample's birthday" and item["date"] == "2026-12-18" and item["days_away"] == 3
    assert "2014" not in str(item)
    assert next(i for i in own if i["calendar"] == bday.id)["title"] == "Your birthday"
    # the year of birth is not in member lists for other members
    members = clients["mom"].get("/api/family/members").json()["members"] if clients["mom"].get("/api/family/members").status_code == 200 else []
    assert all("birth_date" not in m for m in members if m["display_name"] == "Theo Sample")
    # hiding a family calendar removes it from that person's views only
    clients["mom"].put("/api/calendar/prefs", {"hidden": [bday.id]}, format="json")
    with _now():
        assert all(i["calendar"] != bday.id for i in clients["mom"].get("/api/calendar/upcoming").json()["items"])
        assert any(i["calendar"] == bday.id for i in clients["son1"].get("/api/calendar/upcoming").json()["items"])
    # Overview carries the upcoming list for the Today widget
    with _now():
        assert any(i["calendar"] == bday.id for i in clients["son1"].get("/api/dashboard").json()["calendar_upcoming"])


def test_reminders_are_sent_once_on_the_chosen_days(clients, family):
    from apps.notify.models import Notification

    bday = _birthdays()
    family["son2"].birth_date = date(2014, 12, 18)
    family["son2"].save()
    fam = FamilyCalendar.objects.create(name="Work days off", color="violet", remind=[7])
    CalendarEntry.objects.create(calendar=fam, title="Year-end break", start=date(2026, 12, 22), end=date(2026, 12, 31))
    mine = calendars.personal_calendar(family["mom"])
    CalendarEntry.objects.create(calendar=mine, title="Car registration", start=date(2026, 12, 16), remind=[1])
    with _now():
        first = calendars.run_reminders(date(2026, 12, 15))
        again = calendars.run_reminders(date(2026, 12, 15))
    mom = Notification.objects.filter(user=family["mom"], event="calendar.reminder")
    titles = sorted(mom.values_list("title", flat=True))
    assert titles == ["Car registration tomorrow", "Theo Sample's birthday in 3 days", "Year-end break in 7 days"]
    # nobody else gets Mom's personal reminder; the birthday person is not reminded of their own birthday
    assert not Notification.objects.filter(user=family["son1"], title__startswith="Car registration").exists()
    assert not Notification.objects.filter(user=family["son2"], title__contains="birthday").exists()
    assert first["reminders"] > 0 and Notification.objects.filter(event="calendar.reminder").count() == \
        Notification.objects.filter(event="calendar.reminder").values("user", "title").distinct().count()
    assert again["date"] == "2026-12-15"
    assert bday.id  # used


def test_admin_sets_member_date_of_birth(clients, family):
    r = clients["dad"].patch(f"/api/family/members/{family['son1'].pk}", {"birth_date": "2012-03-14"}, format="json")
    assert r.status_code == 200 and r.json()["birth_date"] == "2012-03-14"
    assert clients["dad"].patch(f"/api/family/members/{family['son1'].pk}", {"birth_date": "soon"}, format="json").status_code == 400
