# Reads an aSc timetable PDF (one section per page) and prints its classes as JSON.
# Usage: python scripts/extract-routine.py <pdf> [page ...]   (1-based page numbers; default all)
import json, re, sys
import pymupdf

DAYS = ["Sa", "Su", "Mo", "Tu", "We", "Th", "Fr"]
CODE = re.compile(r"^[A-Z]{2,4}$")
NUM = re.compile(r"^\d{3}$")
ROOM = re.compile(r"^R\d{3,4}$")
TEACHER = re.compile(r"^[A-Za-z]{2,5}$")
SUB = re.compile(r"^[A-Z]\d(/[A-Z]\d)?$")
TIME = re.compile(r"^\d{1,2}:\d{2}$")
HEAD = re.compile(r"EEE\s+L-(\d)/T-(\d)[\s-]+([A-Z])\b")


def page_data(page):
    words = [dict(x0=w[0], y0=w[1], x1=w[2], y1=w[3], t=w[4]) for w in page.get_text("words")]
    for w in words:
        w["xc"] = (w["x0"] + w["x1"]) / 2
        w["yc"] = (w["y0"] + w["y1"]) / 2
    segs_v, segs_h = [], []
    for d in page.get_drawings():
        for it in d["items"]:
            if it[0] != "l":
                continue
            p, q = it[1], it[2]
            if abs(p.x - q.x) < 0.5 and abs(p.y - q.y) > 5:
                segs_v.append((p.x, min(p.y, q.y), max(p.y, q.y)))
            elif abs(p.y - q.y) < 0.5 and abs(p.x - q.x) > 5:
                segs_h.append((p.y, min(p.x, q.x), max(p.x, q.x)))
    # Column headers: digits and "Break" in the header band, plus their time labels.
    heads = sorted([w for w in words if 55 < w["yc"] < 90 and (w["t"].isdigit() or w["t"] == "Break")], key=lambda w: w["xc"])
    cols = [dict(label=w["t"], xc=w["xc"]) for w in heads]
    times = [w for w in words if 95 < w["yc"] < 115 and TIME.match(w["t"])]
    for c in cols:
        near = sorted([t for t in times if abs(t["xc"] - c["xc"]) < 40], key=lambda t: t["xc"])
        c["start"] = near[0]["t"] if near else None
        c["end"] = near[-1]["t"] if len(near) > 1 else None
    body_top = 114.0
    # Row bands from day labels (label is centred on its row).
    dl = sorted([w for w in words if w["t"] in DAYS and w["xc"] < 70], key=lambda w: w["yc"])
    rows = []
    for i, w in enumerate(dl):
        top = body_top if i == 0 else (dl[i - 1]["yc"] + w["yc"]) / 2
        bot = (w["yc"] + dl[i + 1]["yc"]) / 2 if i + 1 < len(dl) else 581.0
        rows.append(dict(day=w["t"], top=top, bot=bot))
    if not rows:
        return None
    # Column boundaries: midpoints between neighbouring column centres.
    bounds = [cols[0]["xc"] - (cols[1]["xc"] - cols[0]["xc"]) / 2] + [(a["xc"] + b["xc"]) / 2 for a, b in zip(cols, cols[1:])]
    bounds.append(cols[-1]["xc"] + (cols[-1]["xc"] - cols[-2]["xc"]) / 2)
    # Courses: a code word with its 3-digit number on the same line or directly below it.
    body = [w for w in words if body_top < w["yc"] < 581]
    codes = [w for w in body if CODE.match(w["t"])]
    nums = [w for w in body if NUM.match(w["t"])]
    courses = []
    for c in codes:
        for n in nums:
            same = abs(n["yc"] - c["yc"]) < 3 and 0 < n["x0"] - c["x1"] < 12
            below = 0 < n["yc"] - c["yc"] < 26 and abs(n["xc"] - c["xc"]) < 12
            if same or below:
                t = None
                for s in body:
                    if s["t"] in ("(H)", "(S)") and abs(s["yc"] - n["yc"]) < 3 and 0 < s["x0"] - n["x1"] < 20:
                        t = s["t"][1]
                courses.append(dict(name=f"{c['t']} {n['t']}", type=t, xc=(c["xc"] + n["xc"]) / 2, yc=(c["yc"] + n["yc"]) / 2, used={id(c), id(n)}))
                break
    used_words = set()
    for co in courses:
        used_words |= co["used"]
    def v_blocked(x, y):
        return any(abs(sx - x) < 1.5 and sy0 - 1 <= y <= sy1 + 1 for sx, sy0, sy1 in segs_v)
    out = []
    for co in courses:
        y, x = co["yc"], co["xc"]
        row = next((r for r in rows if r["top"] <= y <= r["bot"]), None)
        if row is None:
            continue
        # Extent across columns: stop at a vertical rule that crosses the course's height.
        li = max(i for i, b in enumerate(bounds[:-1]) if b <= x)
        ri = li
        while li > 0 and not v_blocked(bounds[li], y):
            li -= 1
        while ri < len(cols) - 1 and not v_blocked(bounds[ri + 1], y):
            ri += 1
        left, right = bounds[li], bounds[ri + 1]
        # Vertical extent inside the row: nearest horizontal rule above and below across the block.
        top = max([h for h, a, b in segs_h if h <= y and a <= x <= b and h >= row["top"] - 1] + [row["top"]])
        bot = min([h for h, a, b in segs_h if h >= y and a <= x <= b and h <= row["bot"] + 1] + [row["bot"]])
        inside = [w for w in body if left <= w["xc"] <= right and top <= w["yc"] <= bot and id(w) not in used_words]
        inside = [w for w in inside if w not in [] and w["t"] not in ("(H)", "(S)")]
        sub = next((w["t"] for w in inside if SUB.match(w["t"])), "")
        rooms = [w for w in inside if (CODE.match(w["t"]) or ROOM.match(w["t"])) and (w["yc"] - top) < (bot - top) * 0.45]
        room = rooms[0]["t"] if rooms else ""
        tw = [w for w in inside if w not in rooms and not SUB.match(w["t"])]
        if any(w["t"] == "Lab" for w in tw):
            room = "Lab 01"
        teachers = " ".join(w["t"] for w in sorted(tw, key=lambda w: (round(w["yc"]), w["xc"])) if TEACHER.match(w["t"]) or w["t"] == "/" and w["t"] != "Lab" and w["t"] != "01")
        teachers = " ".join(t for t in teachers.split() if t not in ("Lab", "01"))
        teachers = teachers.replace(" / ", " / ").strip()
        entire = any(w["t"] == "Entire" for w in inside)
        covered = [c for c in cols[li:ri + 1] if c["label"] != "Break"]
        if not covered:
            continue
        out.append(dict(day=row["day"], course=co["name"], type=co["type"] or "", subgroup=sub, start=covered[0]["start"],
                        end=covered[-1]["end"], room=room, teachers=teachers if not entire else ""))
    # Alternatives in one slot (e.g. HUM 127 / HUM 277) show a lone "/" as their teacher: merge them into one class.
    slash = [c for c in out if c["teachers"] == "/"]
    rest = [c for c in out if c["teachers"] != "/"]
    while slash:
        c = slash.pop(0)
        mate = next((o for o in slash if o["day"] == c["day"] and o["start"] == c["start"] and o["end"] == c["end"]
                     and o["subgroup"] == c["subgroup"] and o["course"] != c["course"]), None)
        if mate:
            slash.remove(mate)
            rest.append(dict(c, course=f"{c['course']} / {mate['course']}", teachers=""))
        else:
            rest.append(dict(c, teachers=""))
    out = rest
    return out


# Named manual corrections, applied after the PDF is read. A rebuild from the PDF keeps them.
# 2027-01-01: the owner reports that EEE 208 hardware and software were interchanged between the
# two subsections of L-2 T-2 sections B and C. Each fix is keyed on lab type too, so a row changed
# by one fix is not changed again by the other.
MANUAL_FIXES = [
    dict(level="L-2", term="T-2", section="B", course="EEE 208", type="H", day="Sa", subgroup_from="B2/B1", subgroup_to="B1/B2"),
    dict(level="L-2", term="T-2", section="B", course="EEE 208", type="S", day="We", subgroup_from="B1/B2", subgroup_to="B2/B1"),
    dict(level="L-2", term="T-2", section="C", course="EEE 208", type="H", day="Tu", subgroup_from="C2/C1", subgroup_to="C1/C2"),
    dict(level="L-2", term="T-2", section="C", course="EEE 208", type="S", day="Tu", subgroup_from="C1/C2", subgroup_to="C2/C1"),
]


def apply_fixes(section):
    for fix in MANUAL_FIXES:
        if (section["level"], section["term"], section["section"]) != (fix["level"], fix["term"], fix["section"]):
            continue
        for row in section["classes"]:
            if row.get("course") == fix["course"] and row.get("type") == fix["type"] and row.get("day") == fix["day"] and row.get("subgroup") == fix["subgroup_from"]:
                row["subgroup"] = fix["subgroup_to"]
    return section


def main():
    pdf = pymupdf.open(sys.argv[1])
    pages = [int(p) for p in sys.argv[2:]] or range(1, len(pdf) + 1)
    result = []
    for p in pages:
        page = pdf[p - 1]
        head = HEAD.search(page.get_text())
        if not head:
            continue
        classes = page_data(page) or []
        result.append(apply_fixes(dict(page=p, level=f"L-{head.group(1)}", term=f"T-{head.group(2)}", section=head.group(3), classes=classes)))
    print(json.dumps(result, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
