"""Family and personal calendars: weekends, work days off, birthdays and reminders shown with the public holidays.

A day can belong to several categories (a public holiday that is also a work day off and someone's birthday). The
most important one fills the date, the others show as small bars under it, in this order: public holidays (in the
order of the holiday countries), birthdays, personal calendars, family calendars, weekend.

Privacy: personal calendars are only ever read for their owner. Members' dates of birth are only given to others as
a day and month in the requested year (never the year of birth).
"""
from __future__ import annotations

import calendar as pycal
from datetime import date, timedelta

from django.db.models import Q

from . import config, overview
from .models import CalendarEntry, FamilyCalendar

# Soft palette (the fill keeps the date number readable in every theme); the client maps keys to colours.
CAL_COLORS = ("violet", "rose", "teal", "sky", "lime", "peach", "sand", "slate")
HOLIDAY_COLORS = ("green", "orange", "blue", "magenta")  # public holidays, by holiday-country order
WEEKEND_COLOR = "yellow"
REMIND_CHOICES = (0, 1, 3, 7)
WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
MAX_RANGE_DAYS = 400


class CalendarError(Exception):
    pass


# ------------------------------------------------------------------ preferences

def family_weekend() -> list[int]:
    return [WEEKDAYS.index(d) for d in (config.get("overview.weekend_days") or []) if d in WEEKDAYS]


def weekend_for(user) -> list[int]:
    """Python weekday numbers (Monday = 0) of this person's weekend."""
    own = config.get_user(user, "me.weekend_days") if user is not None else None
    if isinstance(own, list):
        return [WEEKDAYS.index(d) for d in own if d in WEEKDAYS]
    return family_weekend()


def hidden_ids(user) -> set[int]:
    return set(config.get_user(user, "me.hidden_calendars") or []) if user is not None else set()


# ------------------------------------------------------------------ calendars

def visible(user, include_hidden: bool = False):
    qs = FamilyCalendar.objects.filter(Q(owner__isnull=True) | Q(owner=user)).select_related("owner")
    if not include_hidden:
        hidden = hidden_ids(user)
        if hidden:
            qs = qs.exclude(Q(owner__isnull=True) & Q(pk__in=hidden))
    return qs


def can_edit(user, cal: FamilyCalendar) -> bool:
    return cal.owner_id == user.pk if cal.owner_id else bool(user.is_main_admin)


def calendar_json(cal: FamilyCalendar, user=None, counts: dict | None = None) -> dict:
    data = {"id": cal.id, "name": cal.name, "kind": cal.kind, "color": cal.color, "description": cal.description,
            "remind": list(cal.remind or []), "member_birthdays": cal.member_birthdays, "family": cal.owner_id is None,
            "entries": (counts or {}).get(cal.id, 0)}
    if user is not None:
        data["can_edit"] = can_edit(user, cal)
        data["hidden"] = cal.owner_id is None and cal.id in hidden_ids(user)
    if cal.member_birthdays:
        from apps.accounts.models import User

        data["members"] = User.objects.filter(is_active=True, birth_date__isnull=False).count()
    return data


def clean_remind(value) -> list[int]:
    if value in (None, ""):
        return []
    if not isinstance(value, list) or any(isinstance(v, bool) or v not in REMIND_CHOICES for v in value):
        raise CalendarError("Reminders can be on the day, or 1, 3 or 7 days before.")
    return sorted(set(value), reverse=True)


def free_color(owner=None) -> str:
    used = set(FamilyCalendar.objects.filter(Q(owner__isnull=True) | Q(owner=owner)).values_list("color", flat=True))
    return next((c for c in CAL_COLORS if c not in used), CAL_COLORS[0])


def apply_calendar(cal: FamilyCalendar, d: dict) -> None:
    if "name" in d:
        name = " ".join(str(d.get("name") or "").split())[:60]
        if not name or any(ch in name for ch in "<>"):
            raise CalendarError("Enter a calendar name (no < or >).")
        cal.name = name
    if not cal.name:
        raise CalendarError("Enter a calendar name.")
    if "kind" in d:
        if d["kind"] not in FamilyCalendar.KINDS:
            raise CalendarError("Type must be days off / events or birthdays.")
        cal.kind = d["kind"]
    if "color" in d:
        if d["color"] not in CAL_COLORS:
            raise CalendarError("Choose one of the calendar colours.")
        cal.color = d["color"]
    if not cal.color:
        cal.color = free_color(cal.owner)
    if "description" in d:
        cal.description = str(d.get("description") or "").strip()[:160]
    if "remind" in d:
        cal.remind = clean_remind(d.get("remind"))
    if "member_birthdays" in d:
        cal.member_birthdays = bool(d["member_birthdays"]) and cal.owner_id is None
    if cal.kind != FamilyCalendar.BIRTHDAYS:
        cal.member_birthdays = False


def personal_calendar(user) -> FamilyCalendar:
    """The person's own "My reminders" calendar (created the first time it is needed)."""
    cal = FamilyCalendar.objects.filter(owner=user).order_by("sort_order", "id").first()
    if cal is None:
        used = set(FamilyCalendar.objects.filter(owner__isnull=True).values_list("color", flat=True))
        cal = FamilyCalendar.objects.create(name="My reminders", owner=user, color="teal" if "teal" not in used else free_color(user),
                                            remind=[1], created_by=user)
    return cal


# ------------------------------------------------------------------ entries

def apply_entry(e: CalendarEntry, d: dict) -> None:
    if "title" in d:
        title = " ".join(str(d.get("title") or "").split())[:120]
        if not title or any(ch in title for ch in "<>"):
            raise CalendarError("Enter a title (no < or >).")
        e.title = title
    if not e.title:
        raise CalendarError("Enter a title.")
    try:
        if "start" in d:
            e.start = date.fromisoformat(str(d.get("start")))
        if "end" in d:
            e.end = date.fromisoformat(str(d["end"])) if d.get("end") else None
    except ValueError:
        raise CalendarError("Enter dates as YYYY-MM-DD.")
    if not e.start:
        raise CalendarError("Choose a date.")
    if not 1900 <= e.start.year <= 2100:
        raise CalendarError("Choose a date between 1900 and 2100.")
    if "repeat" in d:
        if d["repeat"] not in (CalendarEntry.NONE, CalendarEntry.YEARLY):
            raise CalendarError("Repeat must be none or every year.")
        e.repeat = d["repeat"]
    if e.calendar.kind == FamilyCalendar.BIRTHDAYS:
        e.repeat = CalendarEntry.YEARLY
    if e.end == e.start:
        e.end = None
    if e.end and e.end < e.start:
        raise CalendarError("The last day must be on or after the first day.")
    if e.end and (e.end - e.start).days > 120:
        raise CalendarError("A range can be at most 120 days.")
    if "remind" in d:
        e.remind = None if d.get("remind") is None else clean_remind(d.get("remind"))
    if "note" in d:
        e.note = str(d.get("note") or "").strip()[:200]


def entry_json(e: CalendarEntry) -> dict:
    return {"id": e.id, "calendar": e.calendar_id, "title": e.title, "start": e.start.isoformat(),
            "end": e.end.isoformat() if e.end else None, "repeat": e.repeat,
            "remind": None if e.remind is None else list(e.remind), "note": e.note}


def _in_year(d: date, year: int) -> date:
    try:
        return d.replace(year=year)
    except ValueError:  # 29 February in a common year
        return date(year, 2, 28)


def occurrences(user, start: date, end: date, cals=None) -> list[dict]:
    """Every entry and member birthday of the person's visible calendars between start and end (inclusive), one
    dict per occurrence (a range is one occurrence with ``end``)."""
    from apps.accounts.models import User

    cals = list(cals if cals is not None else visible(user))
    if not cals or end < start:
        return []
    by_id = {c.id: c for c in cals}
    out: list[dict] = []

    def add(cal, title, first: date, last: date, **extra):
        if last < start or first > end:
            return
        out.append({"date": first.isoformat(), "end": last.isoformat() if last != first else None, "title": title,
                    "calendar": cal.id, "calendar_name": cal.name, "color": cal.color, "kind": cal.kind,
                    "family": cal.owner_id is None, "remind": extra.pop("remind", list(cal.remind or [])), **extra})

    entries = CalendarEntry.objects.filter(calendar_id__in=by_id).filter(
        Q(repeat=CalendarEntry.YEARLY, start__lte=end) |
        Q(start__lte=end) & (Q(end__gte=start) | Q(end__isnull=True, start__gte=start)))
    for e in entries:
        cal = by_id[e.calendar_id]
        span = (e.end - e.start).days if e.end else 0
        remind = list(cal.remind or []) if e.remind is None else list(e.remind)
        if e.repeat == CalendarEntry.YEARLY:
            for y in range(max(start.year - 1, e.start.year), end.year + 1):
                first = _in_year(e.start, y)
                add(cal, e.title, first, first + timedelta(days=span), entry=e.id, note=e.note, remind=remind)
        else:
            add(cal, e.title, e.start, e.end or e.start, entry=e.id, note=e.note, remind=remind)
    bday_cals = [c for c in cals if c.member_birthdays]
    if bday_cals:
        cal = bday_cals[0]
        for u in User.objects.filter(is_active=True, birth_date__isnull=False).only("id", "display_name", "username", "birth_date"):
            name = u.display_name or u.username
            for y in range(start.year, end.year + 1):
                d = _in_year(u.birth_date, y)
                add(cal, f"{name}'s birthday" if u.pk != getattr(user, "pk", None) else "Your birthday", d, d,
                    member=str(u.pk))
    out.sort(key=lambda o: (o["date"], o["title"]))
    return out


# ------------------------------------------------------------------ days with categories

def country_colors(countries: list[str]) -> dict[str, str]:
    return {c: HOLIDAY_COLORS[i % len(HOLIDAY_COLORS)] for i, c in enumerate(countries)}


def legend(user, countries: list[str], cals) -> list[dict]:
    names = overview.country_names()
    colors = country_colors(countries)
    out = [{"key": f"hol:{c}", "label": f"{names[c]} holiday", "color": colors[c], "flag": overview.flag(c)} for c in countries]
    rank = sorted(cals, key=_cal_rank)
    out += [{"key": f"cal:{c.id}", "label": c.name, "color": c.color, "family": c.owner_id is None} for c in rank]
    wk = weekend_for(user)
    if wk:
        out.append({"key": "weekend", "label": f"Weekend ({weekend_label(wk)})", "color": WEEKEND_COLOR})
    return out


def weekend_label(days: list[int]) -> str:
    names = [WEEKDAYS[d].title() for d in sorted(days)]
    if len(names) == 2 and (days[1] - days[0]) % 7 in (1, 6):
        return "–".join(names)
    return ", ".join(names)


def _cal_rank(c: FamilyCalendar) -> tuple:
    # birthdays, then personal calendars, then family calendars
    return (0 if c.kind == FamilyCalendar.BIRTHDAYS else 1 if c.owner_id else 2, c.sort_order, c.name)


def mark_days(user, days: list[dict], countries: list[str]) -> dict:
    """Add ``weekend``, ``entries`` and ``fill``/``bars`` (colour keys, most important first) to each day dict that
    has ``date`` and ``holidays``. Returns the legend data."""
    if not days:
        return {"legend": [], "weekend": weekend_for(user)}
    start, end = date.fromisoformat(days[0]["date"]), date.fromisoformat(days[-1]["date"])
    cals = list(visible(user))
    occ = occurrences(user, start, end, cals)
    rank = {c.id: _cal_rank(c) for c in cals}
    colors = country_colors(countries)
    wk = set(weekend_for(user))
    per_day: dict[str, list[dict]] = {}
    for o in occ:
        a = date.fromisoformat(o["date"])
        b = date.fromisoformat(o["end"]) if o["end"] else a
        d = max(a, start)
        while d <= min(b, end):
            per_day.setdefault(d.isoformat(), []).append(o)
            d += timedelta(days=1)
    for day in days:
        d = date.fromisoformat(day["date"])
        entries = sorted(per_day.get(day["date"], []), key=lambda o: rank.get(o["calendar"], (9,)))
        cats: list[str] = []  # legend keys, most important first (the client can hide some)
        keys: list[str] = []
        for h in day.get("holidays") or []:
            c = colors.get(h["country"])
            if c and f"hol:{h['country']}" not in cats:
                cats.append(f"hol:{h['country']}")
                if c not in keys:
                    keys.append(c)
        for o in entries:
            if f"cal:{o['calendar']}" not in cats:
                cats.append(f"cal:{o['calendar']}")
            if o["color"] not in keys:
                keys.append(o["color"])
        day["weekend"] = d.weekday() in wk
        if day["weekend"]:
            cats.append("weekend")
            if WEEKEND_COLOR not in keys:
                keys.append(WEEKEND_COLOR)
        day["cats"] = cats
        day["entries"] = [{"title": o["title"], "calendar": o["calendar"], "entry": o.get("entry"), "calendar_name": o["calendar_name"],
                           "color": o["color"], "kind": o["kind"], "note": o.get("note", "")} for o in entries]
        day["fill"] = keys[0] if keys else ""
        day["bars"] = keys[1:4]
    return {"legend": legend(user, countries, cals), "weekend": sorted(wk)}


def range_days(user, start: date, end: date, countries: list[str] | None = None, hijri: bool = False) -> dict:
    if end < start or (end - start).days > MAX_RANGE_DAYS:
        raise CalendarError(f"Choose a range of at most {MAX_RANGE_DAYS} days.")
    countries = [c for c in (countries if countries is not None else overview.configured_countries()) if c in overview.country_names()]
    hols = overview.holidays_between(start, end, countries)
    by_date: dict[str, list] = {}
    for h in hols:
        by_date.setdefault(h["date"], []).append(h)
    days = []
    d = start
    while d <= end:
        row = {"date": d.isoformat(), "day": d.day, "weekday": d.weekday(), "holidays": by_date.get(d.isoformat(), [])}
        if hijri:
            row["hijri"] = overview.hijri_of(d).get("day")
        days.append(row)
        d += timedelta(days=1)
    meta = mark_days(user, days, countries)
    return {"start": start.isoformat(), "end": end.isoformat(), "today": overview.local_today().isoformat(), "days": days,
            **meta, "countries": [{"code": c, "name": overview.country_names()[c], "flag": overview.flag(c),
                                   "color": country_colors(countries)[c]} for c in countries]}


def year_bounds(year: int) -> tuple[date, date]:
    return date(year, 1, 1), date(year, 12, pycal.monthrange(year, 12)[1])


# ------------------------------------------------------------------ upcoming

def upcoming(user, days: int = 60, limit: int = 8) -> list[dict]:
    """Next birthdays, reminders and days off of the person's calendars (public holidays have their own widget).
    An occurrence already running today is included with ``days_away`` 0."""
    today = overview.local_today()
    rows = occurrences(user, today - timedelta(days=120), today + timedelta(days=days))
    out = []
    for o in rows:
        first = date.fromisoformat(o["date"])
        last = date.fromisoformat(o["end"]) if o["end"] else first
        if last < today or first > today + timedelta(days=days):
            continue
        out.append({**o, "days_away": max(0, (first - today).days), "ongoing": first < today <= last})
    out.sort(key=lambda o: (o["days_away"], o["title"]))
    return out[:limit]


# ------------------------------------------------------------------ reminders

def run_reminders(today: date | None = None) -> dict:
    """Daily: send each due calendar reminder once per person and offset (the delivery key makes a second run on the
    same day a no-op). Family calendars go to everyone who has not hidden them; personal calendars to their owner;
    nobody is reminded of their own birthday."""
    from apps.accounts.models import User
    from apps.notify import events

    today = today or overview.local_today()
    horizon = today + timedelta(days=max(REMIND_CHOICES))
    sent = 0
    people = list(User.objects.filter(is_active=True))
    for user in people:
        for o in occurrences(user, today, horizon):
            first = date.fromisoformat(o["date"])
            days_away = (first - today).days
            if days_away < 0 or days_away not in (o.get("remind") or []):
                continue
            if o.get("member") == str(user.pk):
                continue
            when = "today" if days_away == 0 else "tomorrow" if days_away == 1 else f"in {days_away} days"
            ident = o.get("entry") or f"dob-{o.get('member')}"
            key = f"calendar:{ident}:{first.isoformat()}:{days_away}"
            stamp = first.strftime("%A %d %B %Y").replace(" 0", " ")
            if o["end"]:
                stamp += " – " + date.fromisoformat(o["end"]).strftime("%A %d %B %Y").replace(" 0", " ")
            r = events.notify(user, "calendar.reminder", key=key, title=f"{o['title']} {when}",
                              summary=f"{o['title']} is {when} ({stamp}).", facts=[("Date", stamp), ("Calendar", o["calendar_name"])]
                              + ([("Note", o["note"])] if o.get("note") else []), link="/calendar", kind="calendar")
            sent += 1 if r is not None else 0
    return {"date": today.isoformat(), "reminders": sent}
