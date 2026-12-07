"""Read past ISO sheets (D&D/D/01) into the app's history file.

Reads the 2026 layout (sheet PLAN, months in row 6, rows from 9) and the 2025
layout (Sheet1, months in row 5, rows from 8, task text in the week cells).

Usage: python import_history.py <out.json> <sheet.xlsx> [<sheet.xlsx> ...]
"""
import json
import os
import re
import sys
from datetime import date, datetime

import openpyxl

MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}

ACTIVITIES = [
    ("strawman", "Strawman paper (Design input review)"),
    ("flow chart", "Flow chart preparation"),
    ("program development", "Program development"),
    ("design changes", "Design changes"),
    ("design validation", "Design validation including testing"),
]

PROJECTS = [
    # (match in project cell, id, name, colour)
    ("log book", "p-logbook", "SAMA Log Book", "#7c3aed"),
    ("website", "p-website", "SAMA Website", "#0891b2"),
    ("web reports", "p-web-reports", "Web Reports - NTAMC", "#ea580c"),
    ("mobile app", "p-sama-mp", "SAMA Mobile App", "#2563eb"),
]


def text(v):
    if v is None:
        return ""
    return re.sub(r"\s+", " ", str(v)).strip()


def to_date(v):
    if isinstance(v, datetime):
        return v.date().isoformat()
    if isinstance(v, date):
        return v.isoformat()
    s = text(v)
    m = re.match(r"^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$", s)
    if m:
        return date(int(m[3]), int(m[2]), int(m[1])).isoformat()
    return None


def hours(v):
    m = re.search(r"[\d.]+", text(v))
    return float(m[0]) if m else 0.0


def activity_of(raw):
    first, _, rest = str(raw or "").partition("\n")
    low = text(raw).lower()
    for key, name in ACTIVITIES:
        if key in low:
            detail = text(rest).lstrip("-").strip()
            return name, detail
    return text(first) or "Program development", text(rest).lstrip("-").strip()


def project_of(raw):
    low = raw.lower()
    for key, pid, name, colour in PROJECTS:
        if key in low:
            return pid, name, colour
    slug = re.sub(r"[^a-z0-9]+", "-", low).strip("-")[:30] or "project"
    return "p-" + slug, raw, "#64748b"


def version_of(raw):
    m = re.search(r"V\s*[-–]\s*([\d.]+)", raw)
    return m[1] if m else ""


def month_index(name):
    return MONTHS.get(text(name)[:3].lower())


FULL = ["january", "february", "march", "april", "may", "june", "july", "august",
        "september", "october", "november", "december"]


def period_from_name(fname, year):
    """Months named in the file name, e.g. 'APR MAY' or 'Jul,Aug' -> [(y, m), ...]."""
    found = []
    for tok in re.findall(r"[A-Za-z]+", fname.lower()):
        for i, full in enumerate(FULL, 1):
            if len(tok) >= 3 and full.startswith(tok) and (year, i) not in found:
                found.append((year, i))
    return found


def ym(y, m):
    return f"{y:04d}-{m:02d}"


def read_sheet(path):
    wb = openpyxl.load_workbook(path, data_only=True)
    ws = wb["PLAN"] if "PLAN" in wb.sheetnames else wb.worksheets[0]
    new_layout = text(ws["A6"].value).lower().startswith("s no")
    month_row, first_row = (6, 9) if new_layout else (5, 8)

    project_raw = text(ws["F3"].value)
    pid, pname, colour = project_of(project_raw)

    rows = []
    all_dates = []
    for r in range(first_row, first_row + 14):
        raw = ws.cell(r, 2).value
        if not text(raw):
            continue
        activity, detail = activity_of(raw)
        start, end = to_date(ws.cell(r, 4).value), to_date(ws.cell(r, 5).value)
        all_dates += [d for d in (start, end) if d]
        rows.append({
            "activity": activity, "detail": detail,
            "responsibility": text(ws.cell(r, 3).value),
            "start": start, "end": end,
            "_weeks": [text(ws.cell(r, c).value) for c in range(6, 18)],
            "comment": text(ws.cell(r, 18).value),
        })

    # Year: from the file name, else the latest date on the sheet.
    years = re.findall(r"20\d\d", os.path.basename(path))
    doc_year = int(years[0]) if years else int(max(all_dates)[:4]) if all_dates else 2026

    # The three month columns, with the year rolling over after December.
    heads = [month_index(ws.cell(month_row, c).value) for c in (6, 10, 14)]
    sheet_months = []
    y = doc_year
    for mi in heads:
        if mi is None:
            mi = (sheet_months[-1][1] % 12) + 1 if sheet_months else 1
        if sheet_months and mi < sheet_months[-1][1]:
            y += 1
        sheet_months.append((y, mi))

    period = period_from_name(os.path.basename(path), doc_year)
    note = ""
    if period and not set(period) & set(sheet_months):
        # Month headers left over from an older sheet: the marks belong to the
        # three months that end with the month in the file name.
        old = "/".join(FULL[m - 1][:3].title() for _, m in sheet_months)
        y_, m_ = max(period)
        sheet_months = []
        for back in (2, 1, 0):
            mm = m_ - back
            sheet_months.append((y_ - 1, mm + 12) if mm < 1 else (y_, mm))
        new_ = "/".join(FULL[m - 1][:3].title() for _, m in sheet_months)
        note = f"Month headers on the original sheet said {old}; read as {new_}."
    sheet_start = ym(*sheet_months[0])

    for row in rows:
        weeks = {}
        for i, val in enumerate(row.pop("_weeks")):
            if val:
                y_, m_ = sheet_months[i // 4]
                weeks[f"{ym(y_, m_)}#{i % 4}"] = val
        row["weeks"] = weeks

    if not period:
        months_with_marks = sorted({k.split("#")[0] for r in rows for k in r["weeks"]})
        period = [tuple(map(int, s.split("-"))) for s in months_with_marks] or [sheet_months[0]]
    period.sort()

    prepared = approved = ""
    for r in range(first_row, ws.max_row + 1):
        if text(ws.cell(r, 1).value).lower().startswith("prepared by"):
            prepared, approved = text(ws.cell(r, 1).value), text(ws.cell(r, 7).value)
            break
    doc = {
        "id": "imp-" + re.sub(r"[^a-z0-9]+", "-", os.path.basename(path).lower()).strip("-")[:60],
        "projectId": pid,
        "projectName": pname,
        "projectLabel": project_raw,
        "version": version_of(project_raw),
        "enquiryNo": text(ws["C3"].value),
        "receiptDate": to_date(ws["C4"].value) or "",
        "developedBy": text(ws["M3"].value),
        "periodFrom": ym(*period[0]),
        "periodTo": ym(*period[-1]),
        "sheetStart": sheet_start,
        "targetDevHours": hours(ws["F4"].value) if new_layout else 0,
        "actualDevHours": hours(ws["M4"].value) if new_layout else 0,
        "targetTestHours": hours(ws["F5"].value) if new_layout else 0,
        "actualTestHours": hours(ws["M5"].value) if new_layout else 0,
        "rows": rows,
        "preparedBy": re.sub(r"(?i)^prepared by", "", prepared).strip(),
        "approvedBy": re.sub(r"(?i)^approved by", "", approved).strip(),
        "status": "Submitted",
        "source": "imported",
        "fileName": os.path.basename(path),
        "notes": note if new_layout else (
            f"2025 form. Target date {to_date(ws['F4'].value) or text(ws['F4'].value)}, "
            f"duration {text(ws['M4'].value)}."),
        "updatedAt": datetime.fromtimestamp(os.path.getmtime(path)).isoformat(timespec="seconds"),
    }
    return doc, (pid, pname, colour)


def main():
    out, files = sys.argv[1], sys.argv[2:]
    docs, projects = [], {}
    for f in sorted(files):
        doc, (pid, pname, colour) = read_sheet(f)
        docs.append(doc)
        p = projects.setdefault(pid, {
            "id": pid, "name": pname, "version": "", "enquiryNo": "", "developedBy": "J.Suresh",
            "color": colour, "active": True, "monthlyTargetHours": 0, "notes": "", "_last": ""})
        if doc["periodTo"] >= p["_last"]:
            p["_last"] = doc["periodTo"]
            p["version"] = doc["version"] or p["version"]
            p["enquiryNo"] = doc["enquiryNo"] or p["enquiryNo"]
    for p in projects.values():
        # Projects with no sheet this year are kept, but marked inactive.
        p["active"] = p.pop("_last") >= "2026-01"
    docs.sort(key=lambda d: (d["periodTo"], d["projectName"]), reverse=True)
    with open(out, "w") as fh:
        json.dump({"kind": "iso-tracker-history", "version": 1,
                   "projects": sorted(projects.values(), key=lambda p: p["name"]),
                   "docs": docs}, fh, indent=1, ensure_ascii=False)
    print(f"{len(docs)} docs, {len(projects)} projects -> {out}")
    for d in docs:
        print(f"  {d['periodFrom']}..{d['periodTo']}  {d['projectName'][:28]:28} v{d['version']:10} "
              f"dev {d['actualDevHours']:>7} h  rows {len(d['rows'])}  sheet {d['sheetStart']}")


if __name__ == "__main__":
    main()
