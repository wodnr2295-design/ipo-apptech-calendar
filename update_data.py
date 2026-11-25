#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
오늘의 줍줍 캘린더 — 데이터 자동 갱신 스크립트

하는 일
  1. 38커뮤니케이션 공모주 청약일정 표(http://38.co.kr/html/fund/?o=k)를 읽어
     국내 공모주(IPO) 목록을 가져옵니다.
  2. 종목별 상세 페이지에서 수요예측일 · 청약일 · 납입/환불일 · 상장일 · 주관사 ·
     공모가(희망/확정) · 총공모주식수 · 시장구분 · 업종을 파싱합니다.
  3. 손으로 큐레이션한 앱테크·정부지원금 일정(data/apptech.json)은 그대로 합쳐
     data/calendar.json 을 다시 씁니다. (updatedAt 타임스탬프 갱신)

원칙
  - 확인되지 않은 값은 만들지 않습니다. 파싱이 안 되면 null 로 두고, 사이트는
    해당 칸을 "미정"으로 표시합니다.
  - 외부 라이브러리 없이 표준 라이브러리만 사용합니다. (GitHub Actions, cron 모두 OK)

사용법
  python3 update_data.py            # 갱신 후 요약 출력
  python3 update_data.py --dry-run  # 파일을 쓰지 않고 결과만 확인
  python3 update_data.py --today 2026-11-26   # 기준일 고정(테스트용)

종료 코드
  0  정상 (공모주 1건 이상 확보)
  1  네트워크/파싱 실패로 기존 파일을 유지한 채 종료 (스케줄 액션이 실패를 알 수 있게)
"""

from __future__ import annotations

import argparse
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone

BASE = os.path.dirname(os.path.abspath(__file__))
SITE_DATA = os.path.join(BASE, "data", "calendar.json")
APPTECH = os.path.join(BASE, "data", "apptech.json")
OVERRIDES = os.path.join(BASE, "data", "overrides.json")

LIST_URL = "http://38.co.kr/html/fund/?o=k"
DETAIL_URL = "http://38.co.kr/html/fund/?o=v&no={no}"
SOURCE_NAME = "38커뮤니케이션 공모주 청약일정"
KST = timezone(timedelta(hours=9))
UA = "Mozilla/5.0 (compatible; JupjupCalendarBot/1.0; +https://github.com/)"


# ---------------------------------------------------------------- http helpers
def fetch(url: str, retries: int = 2, timeout: int = 20) -> str:
    last = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as res:
                raw = res.read()
            for enc in ("cp949", "euc-kr", "utf-8"):
                try:
                    return raw.decode(enc)
                except UnicodeDecodeError:
                    continue
            return raw.decode("cp949", errors="replace")
        except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, OSError) as exc:
            last = exc
            time.sleep(1.2 * (attempt + 1))
    raise RuntimeError(f"fetch failed: {url} ({last})")


def strip_tags(fragment: str) -> str:
    text = re.sub(r"<br\s*/?>", " ", fragment)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = text.replace("\xa0", " ")
    return re.sub(r"\s+", " ", text).strip()


def rows_of(page: str):
    # 38커뮤니케이션은 <Tr> 처럼 대소문자를 섞어 쓰므로 대소문자 무시
    for row in re.findall(r"<tr[^>]*>(.*?)</tr>", page, re.S | re.I):
        cells = [strip_tags(c) for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row, re.S | re.I)]
        yield row, cells


# ---------------------------------------------------------------- parsing
def parse_date(text: str):
    """'2026.11.27' / '2026-11-27' → '2026-11-27', 없으면 None"""
    m = re.search(r"(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})", text or "")
    if not m:
        return None
    y, mo, d = (int(g) for g in m.groups())
    try:
        return date(y, mo, d).isoformat()
    except ValueError:
        return None


def parse_period(text: str):
    """'2026.11.27 ~ 2026.11.30', '2026.12.17~12.18' → (시작, 끝)

    두 번째 날짜에 연도가 없으면 첫 날짜의 연도를 쓰고, 12월→1월처럼
    연도가 넘어가는 경우만 다음 해로 올립니다.
    """
    parts = re.split(r"~", text or "", maxsplit=1)
    if len(parts) != 2:
        one = parse_date(text)
        return one, one
    start = parse_date(parts[0])
    end = parse_date(parts[1])
    if start and not end:
        tail = re.search(r"(\d{1,2})[.\-/](\d{1,2})", parts[1] or "")
        if tail:
            s = date.fromisoformat(start)
            year = s.year + 1 if (s.month == 12 and int(tail.group(1)) == 1) else s.year
            try:
                end = date(year, int(tail.group(1)), int(tail.group(2))).isoformat()
            except ValueError:
                end = None
    return start, end


def parse_price(text: str):
    """'11,200~13,600' → (11200, 13600) / '2,000' → (2000, 2000) / '-' → (None, None)"""
    nums = [int(n.replace(",", "")) for n in re.findall(r"[\d,]{3,}", text or "")]
    nums = [n for n in nums if n >= 100]  # 1,000원 미만 표기는 공모가가 아님
    if not nums:
        return None, None
    if len(nums) == 1:
        return nums[0], nums[0]
    return nums[0], nums[1]


def parse_competition(text: str):
    m = re.search(r"([\d,.]+)\s*:\s*1", text or "")
    if not m:
        return None
    try:
        return float(m.group(1).replace(",", ""))
    except ValueError:
        return None


def parse_list(page: str):
    """공모주일정 표 → [{name, apply_start, apply_end, price_fixed, band_low, band_high, competition, bookrunners, no}]"""
    items = []
    for row, cells in rows_of(page):
        if len(cells) < 6:
            continue
        if not re.match(r"^\d{4}\.\d{1,2}\.\d{1,2}", cells[1] or ""):
            continue
        no = re.search(r"no=(\d+)", row)
        start, end = parse_period(cells[1])
        fixed_low, fixed_high = parse_price(cells[2])
        band_low, band_high = parse_price(cells[3])
        items.append(
            {
                "no": no.group(1) if no else None,
                "name": cells[0],
                "applyStart": start,
                "applyEnd": end,
                "priceFixed": fixed_low if cells[2] not in ("-", "") else None,
                "bandLow": band_low,
                "bandHigh": band_high,
                "competition": parse_competition(cells[4]),
                "bookrunnersRaw": cells[5],
            }
        )
    return items


def parse_detail(page: str):
    """상세 페이지 → 일정/공모정보 dict. 없는 값은 None."""
    out = {
        "market": None,
        "sector": None,
        "supplyDemandStart": None,
        "supplyDemandEnd": None,
        "refundDate": None,
        "listingDate": None,
        "allocationNotice": None,
        "paidInDate": None,
        "totalShares": None,
        "useProceeds": None,
    }

    flat = strip_tags(page)
    m = re.search(r"시장구분\s+(코스닥|유가증권|코넥스)", flat)
    if m:
        out["market"] = m.group(1)
    m = re.search(r"업종\s+(.+?)\s+(?:대표자|기업구분)", flat)
    if m:
        out["sector"] = m.group(1).strip()
    m = re.search(r"총공모주식수\s+([\d,]+\s*주)", flat)
    if m:
        out["totalShares"] = int(re.sub(r"[^\d]", "", m.group(1)))

    labels = {
        "수요예측일": "supplyDemand",
        "공모청약일": "apply",
        "배정공고일": "allocationNotice",
        "납입일": "paidInDate",
        "환불일": "refundDate",
        "상장일": "listingDate",
    }
    for row, cells in rows_of(page):
        if not cells:
            continue
        key = cells[0]
        # 첫 칸이 '주요일정'(rowspan)이면 라벨은 두 번째 칸에 옵니다.
        if key.startswith("주요일정") and len(cells) > 1:
            cells = cells[1:]
            key = cells[0]
        for label, field in labels.items():
            if not key.startswith(label):
                continue
            value = next((c for c in cells[1:] if c and c != "-"), "")
            if field == "supplyDemand":
                out["supplyDemandStart"], out["supplyDemandEnd"] = parse_period(value)
            elif field == "apply":
                # 목록에서 이미 잡았으므로 여기서는 보조로만 사용
                pass
            elif field == "allocationNotice":
                out["allocationNotice"] = parse_date(value)
            elif field == "paidInDate":
                out["paidInDate"] = parse_date(value)
            elif field == "refundDate":
                out["refundDate"] = parse_date(value)
            elif field == "listingDate":
                out["listingDate"] = parse_date(value)
    return out


def split_bookrunners(raw: str):
    names = [n.strip() for n in re.split(r"[,·]", raw or "") if n.strip()]
    return names


# ---------------------------------------------------------------- apptech data
def load_apptech():
    if not os.path.exists(APPTECH):
        return {"items": []}
    with open(APPTECH, encoding="utf-8") as fh:
        return json.load(fh)


def load_overrides():
    """공식 출처(KRX KIND 등)로 확인한 보충값. 없으면 빈 dict."""
    if not os.path.exists(OVERRIDES):
        return {}
    with open(OVERRIDES, encoding="utf-8") as fh:
        return json.load(fh).get("ipos", {})


def apply_overrides(ipo, overrides):
    patch = overrides.get(ipo["name"])
    if not patch:
        return ipo
    for key, value in patch.items():
        if key.endswith("SourceName") or key.endswith("SourceUrl"):
            ipo[key] = value
            continue
        if ipo.get(key) in (None, "") and value:
            ipo[key] = value
    return ipo


# ---------------------------------------------------------------- build
def build(today: date):
    list_page = fetch(LIST_URL)
    listed = parse_list(list_page)
    if not listed:
        raise RuntimeError("공모주일정 목록에서 종목을 찾지 못했습니다 (페이지 구조 변경 가능)")

    horizon = today + timedelta(days=120)
    window_start = today - timedelta(days=45)
    ipos = []
    for item in listed:
        end = item.get("applyEnd") or item.get("applyStart")
        if not end:
            continue
        end_d = date.fromisoformat(end)
        if end_d < window_start or end_d > horizon:
            continue
        detail = {}
        if item.get("no"):
            try:
                detail = parse_detail(fetch(DETAIL_URL.format(no=item["no"])))
            except RuntimeError as exc:
                print(f"[warn] 상세 파싱 실패 {item['name']}: {exc}", file=sys.stderr)
                detail = {}
        bookrunners = split_bookrunners(item["bookrunnersRaw"])
        price_low = item["priceFixed"] or item["bandLow"]
        price_high = item["priceFixed"] or item["bandHigh"]

        ipos.append(
            {
                "id": item["no"] or re.sub(r"\W+", "-", item["name"]),
                "name": item["name"],
                "market": detail.get("market"),
                "sector": detail.get("sector"),
                "bookrunners": bookrunners,
                "supplyDemandStart": detail.get("supplyDemandStart"),
                "supplyDemandEnd": detail.get("supplyDemandEnd"),
                "applyStart": item["applyStart"],
                "applyEnd": item["applyEnd"],
                "refundDate": detail.get("refundDate"),
                "allocationNotice": detail.get("allocationNotice"),
                "paidInDate": detail.get("paidInDate"),
                "listingDate": detail.get("listingDate"),
                "priceFixed": item["priceFixed"],
                "bandLow": item["bandLow"],
                "bandHigh": item["bandHigh"],
                "priceForCard": {"low": price_low, "high": price_high},
                "competition": item["competition"],
                "totalShares": detail.get("totalShares"),
                "sourceUrl": DETAIL_URL.format(no=item["no"]) if item.get("no") else LIST_URL,
                "sourceName": SOURCE_NAME,
                "fetchedAt": datetime.now(KST).replace(microsecond=0).isoformat(),
            }
        )

    # 최근 상장(지난 10일 내 상장일이 있는 종목)은 listings 로도 남겨 "이번 주 상장"에 쓸 수 있게
    overrides = load_overrides()
    ipos = [apply_overrides(x, overrides) for x in ipos]
    apptech = load_apptech()

    return {
        "site": apptech.get("site", {}),
        "updatedAt": datetime.now(KST).replace(microsecond=0).isoformat(),
        "baseDate": today.isoformat(),
        "ipos": sorted(ipos, key=lambda x: (x["applyStart"] or "9999", x["name"])),
        "apptech": apptech.get("items", []),
        "sources": [
            {"name": SOURCE_NAME, "url": LIST_URL, "note": "공모주 청약일정·공모가·주관사"},
            {"name": "금융감독원 DART", "url": "https://dart.fss.or.kr", "note": "증권신고서 원문"},
            {"name": "KIND 상장공시시스템", "url": "https://kind.krx.co.kr", "note": "상장예정일 교차 확인"},
        ],
    }


def touch_sitemap(day: str):
    """sitemap.xml lastmod 를 갱신일로 맞춥니다. 파일이 없으면 건너뜁니다."""
    path = os.path.join(BASE, "sitemap.xml")
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as fh:
        xml = fh.read()
    new = re.sub(r"<lastmod>[^<]*</lastmod>", f"<lastmod>{day}</lastmod>", xml)
    if new != xml:
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(new)


def summarize(data):
    ipos = data["ipos"]
    today = date.fromisoformat(data["baseDate"])
    upcoming = sum(1 for x in ipos if x["applyEnd"] and date.fromisoformat(x["applyEnd"]) >= today)
    app = len(data["apptech"])
    print(f"updatedAt   : {data['updatedAt']}")
    print(f"공모주       : {len(ipos)}건 (오늘 이후 청약 {upcoming}건)")
    print(f"앱테크·혜택  : {app}건")
    for x in ipos[:6]:
        band = f"{x['bandLow']:,}~{x['bandHigh']:,}원" if x["bandLow"] else "미정"
        print(f"  - {x['name']:<16} 청약 {x['applyStart']}~{x['applyEnd']}  {band}  환불 {x['refundDate'] or '미정'}  상장 {x['listingDate'] or '미정'}")


def main(argv=None):
    ap = argparse.ArgumentParser(description="공모주·앱테크 캘린더 데이터 갱신")
    ap.add_argument("--dry-run", action="store_true", help="파일을 쓰지 않고 결과만 확인")
    ap.add_argument("--today", help="기준일 고정 (YYYY-MM-DD)")
    ap.add_argument("--out", default=SITE_DATA, help="출력 경로")
    args = ap.parse_args(argv)

    today = date.fromisoformat(args.today) if args.today else datetime.now(KST).date()
    try:
        data = build(today)
    except Exception as exc:  # noqa: BLE001 - 스케줄 액션이 실패를 알 수 있게 1로 종료
        print(f"[error] 갱신 실패: {exc}", file=sys.stderr)
        print("[error] 기존 calendar.json 은 그대로 둡니다.", file=sys.stderr)
        return 1

    summarize(data)
    if args.dry_run:
        print("(dry-run: 파일을 쓰지 않았습니다)")
        return 0

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    tmp = args.out + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    os.replace(tmp, args.out)
    touch_sitemap(today.isoformat())
    print(f"저장 완료 → {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
