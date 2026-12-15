"""Calendar API: days with categories (month and year views), upcoming reminders, calendars, entries and the
person's own calendar preferences (date of birth, weekend, hidden family calendars)."""
from __future__ import annotations

from datetime import date

from django.db import transaction
from django.db.models import Count
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.accounts.auth import IsActiveAuthenticated

from . import audit, calendars as C, config, overview
from .models import CalendarEntry, FamilyCalendar


def _err(msg, status=400):
    return Response({"error": msg}, status=status)


def _countries(request):
    raw = request.query_params.get("countries")
    if raw is None:
        return None
    names = overview.country_names()
    return [c for c in (x.strip().upper() for x in raw.split(",")) if c in names][:12]


@api_view(["GET"])
@permission_classes([IsActiveAuthenticated])
def days(request):
    """?year=2026 (a whole year) or ?start=…&end=… (at most 400 days). Personal calendars are only the caller's."""
    try:
        if request.query_params.get("year"):
            y = int(request.query_params["year"])
            if not 1900 <= y <= 2100:
                raise ValueError
            start, end = C.year_bounds(y)
        else:
            start = date.fromisoformat(request.query_params.get("start", ""))
            end = date.fromisoformat(request.query_params.get("end", ""))
    except ValueError:
        return _err("Use ?year=2026 or ?start=YYYY-MM-DD&end=YYYY-MM-DD.")
    try:
        return Response(C.range_days(request.user, start, end, _countries(request), hijri=(end - start).days <= 62))
    except C.CalendarError as exc:
        return _err(str(exc))


@api_view(["GET"])
@permission_classes([IsActiveAuthenticated])
def upcoming(request):
    try:
        count = max(1, min(30, int(request.query_params.get("count") or 8)))
        horizon = max(1, min(366, int(request.query_params.get("days") or 60)))
    except ValueError:
        return _err("count and days must be whole numbers.")
    return Response({"items": C.upcoming(request.user, days=horizon, limit=count), "today": overview.local_today().isoformat()})


def _counts(ids):
    return dict(CalendarEntry.objects.filter(calendar_id__in=ids).values_list("calendar_id").annotate(n=Count("id")))


@api_view(["GET", "POST"])
@permission_classes([IsActiveAuthenticated])
def calendars(request):
    """GET: the family calendars and the caller's own. POST {family: true} creates a family calendar (main
    administrator only); otherwise a personal calendar."""
    user = request.user
    if request.method == "GET":
        cals = list(C.visible(user, include_hidden=True))
        counts = _counts([c.id for c in cals])
        countries = overview.configured_countries()
        colors = C.country_colors(countries)
        return Response({"calendars": [C.calendar_json(c, user, counts) for c in cals], "palette": list(C.CAL_COLORS),
                         "remind_choices": list(C.REMIND_CHOICES), "weekend": C.weekend_for(user),
                         "family_weekend": C.family_weekend(), "can_manage_family": bool(user.is_main_admin),
                         "holiday_calendars": [{"country": c, "name": overview.country_names()[c], "flag": overview.flag(c),
                                                "color": colors[c]} for c in countries]})
    d = request.data if isinstance(request.data, dict) else {}
    family = bool(d.get("family"))
    if family and not user.is_main_admin:
        return _err("Only the main administrator creates family calendars.", 403)
    if FamilyCalendar.objects.filter(owner=None if family else user).count() >= 30:
        return _err("At most 30 calendars.")
    cal = FamilyCalendar(owner=None if family else user, created_by=user, kind=FamilyCalendar.EVENTS)
    try:
        C.apply_calendar(cal, d)
    except C.CalendarError as exc:
        return _err(str(exc))
    cal.save()
    audit.record("calendar.create", request=request, target_type="calendar", target_id=str(cal.id), family=family)
    return Response(C.calendar_json(cal, user), status=201)


def _calendar_for_edit(request, pk):
    try:
        pk = int(pk)
    except (TypeError, ValueError):
        return None, _err("Unknown calendar.", 404)
    cal = FamilyCalendar.objects.filter(pk=pk).first()
    if cal is None or (cal.owner_id and cal.owner_id != request.user.pk):
        return None, _err("Unknown calendar.", 404)
    if not C.can_edit(request.user, cal):
        return None, _err("Only the main administrator changes family calendars.", 403)
    return cal, None


@api_view(["PATCH", "DELETE"])
@permission_classes([IsActiveAuthenticated])
def calendar_detail(request, pk):
    cal, err = _calendar_for_edit(request, pk)
    if err:
        return err
    if request.method == "DELETE":
        audit.record("calendar.delete", request=request, target_type="calendar", target_id=str(cal.id), family=cal.owner_id is None)
        cal.delete()
        return Response(status=204)
    try:
        C.apply_calendar(cal, request.data if isinstance(request.data, dict) else {})
    except C.CalendarError as exc:
        return _err(str(exc))
    cal.save()
    if cal.kind == FamilyCalendar.BIRTHDAYS:
        cal.entries.exclude(repeat=CalendarEntry.YEARLY).update(repeat=CalendarEntry.YEARLY)
    audit.record("calendar.update", request=request, target_type="calendar", target_id=str(cal.id))
    return Response(C.calendar_json(cal, request.user, _counts([cal.id])))


@api_view(["GET", "POST"])
@permission_classes([IsActiveAuthenticated])
def entries(request):
    """GET ?calendar=<id>: entries of one visible calendar. POST {calendar?: id, ...}: without a calendar the entry
    goes to the caller's own "My reminders" calendar."""
    user = request.user
    if request.method == "GET":
        try:
            pk = int(request.query_params.get("calendar") or 0)
        except ValueError:
            pk = 0
        cal = C.visible(user, include_hidden=True).filter(pk=pk).first()
        if cal is None:
            return _err("Unknown calendar.", 404)
        return Response({"calendar": C.calendar_json(cal, user), "entries": [C.entry_json(e) for e in cal.entries.all()]})
    d = request.data if isinstance(request.data, dict) else {}
    with transaction.atomic():
        if d.get("calendar"):
            cal, err = _calendar_for_edit(request, d.get("calendar"))
            if err:
                return err
        else:
            cal = C.personal_calendar(user)
        if cal.entries.count() >= 2000:
            return _err("This calendar is full (2000 entries).")
        e = CalendarEntry(calendar=cal, created_by=user)
        try:
            C.apply_entry(e, d)
        except C.CalendarError as exc:
            transaction.set_rollback(True)
            return _err(str(exc))
        e.save()
    audit.record("calendar.entry_create", request=request, target_type="calendar_entry", target_id=str(e.id), calendar=cal.id)
    return Response(C.entry_json(e), status=201)


@api_view(["PATCH", "DELETE"])
@permission_classes([IsActiveAuthenticated])
def entry_detail(request, pk):
    e = CalendarEntry.objects.select_related("calendar").filter(pk=pk).first()
    if e is None:
        return _err("Unknown entry.", 404)
    _cal, err = _calendar_for_edit(request, e.calendar_id)
    if err:
        return err
    if request.method == "DELETE":
        audit.record("calendar.entry_delete", request=request, target_type="calendar_entry", target_id=str(e.id))
        e.delete()
        return Response(status=204)
    d = dict(request.data) if isinstance(request.data, dict) else {}
    if "calendar" in d and d["calendar"] != e.calendar_id:  # move to another calendar the caller may edit
        target, err = _calendar_for_edit(request, d["calendar"])
        if err:
            return err
        e.calendar = target
    try:
        C.apply_entry(e, d)
    except C.CalendarError as exc:
        return _err(str(exc))
    e.save()
    audit.record("calendar.entry_update", request=request, target_type="calendar_entry", target_id=str(e.id))
    return Response(C.entry_json(e))


@api_view(["GET", "PUT"])
@permission_classes([IsActiveAuthenticated])
def prefs(request):
    """The caller's own date of birth, weekend override and hidden family calendars."""
    user = request.user
    if request.method == "PUT":
        d = request.data if isinstance(request.data, dict) else {}
        try:
            if "birth_date" in d:
                bd = date.fromisoformat(d["birth_date"]) if d.get("birth_date") else None
                if bd and not (date(1900, 1, 1) <= bd <= overview.local_today()):
                    return _err("Enter a date of birth in the past.")
                user.birth_date = bd
                user.save(update_fields=["birth_date"])
            if "weekend" in d:
                config.set_user(user, "me.weekend_days", d.get("weekend"))
            if "hidden" in d:
                family = set(FamilyCalendar.objects.filter(owner__isnull=True).values_list("id", flat=True))
                config.set_user(user, "me.hidden_calendars", [i for i in (d.get("hidden") or []) if i in family])
        except ValueError:
            return _err("Enter the date as YYYY-MM-DD.")
        except Exception as exc:  # SettingError
            return _err(str(exc))
        audit.record("calendar.prefs", request=request, fields=sorted(k for k in d if k in ("birth_date", "weekend", "hidden")))
    own = config.get_user(user, "me.weekend_days")
    return Response({"birth_date": user.birth_date.isoformat() if user.birth_date else None,
                     "weekend": own if isinstance(own, list) else None, "family_weekend": C.family_weekend(),
                     "hidden": sorted(C.hidden_ids(user))})


@api_view(["PUT"])
@permission_classes([IsActiveAuthenticated])
def family_weekend(request):
    if not request.user.is_main_admin:
        return _err("Only the main administrator sets the family weekend.", 403)
    try:
        config.set_value("overview.weekend_days", request.data.get("weekend") or [], actor=request.user)
    except Exception as exc:
        return _err(str(exc))
    return Response({"family_weekend": C.family_weekend()})
