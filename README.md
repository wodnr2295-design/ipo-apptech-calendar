# 오늘의 줍줍 캘린더

공모주 청약·환불·상장 일정과 앱테크·정부지원금 신청 마감을 한 화면에 모은 정적 사이트입니다.
이 저장소의 내용이 그대로 GitHub Pages로 배포됩니다.

- 주소: https://wodnr2295-design.github.io/ipo-apptech-calendar/
- 문의·제보: dkahdekd@naver.com
- 공모주 일정 출처: 38커뮤니케이션 공모주 청약일정, 금융감독원 DART, KRX KIND

## 배포

Settings → Pages → **Deploy from a branch** → 브랜치 `main`, 폴더 `/ (root)`.

## 자동 갱신

GitHub 웹에서 **Add file → Create new file** 로 `.github/workflows/update-calendar.yml` 을 만들고
아래 내용을 붙여 넣으면, 매일 06:10(KST)과 평일 16:10(KST)에 `update_data.py`를 실행해
`data/calendar.json`·`sitemap.xml` 변경분을 커밋합니다.
Pages가 `main` 브랜치를 보고 있으므로 커밋 후 자동으로 반영됩니다.

```yaml
name: 캘린더 데이터 자동 갱신
on:
  schedule:
    - cron: "10 21 * * *"   # 06:10 KST
    - cron: "10 7 * * 1-5"  # 16:10 KST 평일
  workflow_dispatch:
permissions:
  contents: write
jobs:
  update:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - run: python3 update_data.py
      - run: |
          git config user.name  "jupjup-calendar-bot"
          git config user.email "dkahdekd@naver.com"
          git add data/calendar.json sitemap.xml
          git diff --cached --quiet || git commit -m "chore: 캘린더 자동 갱신 $(TZ=Asia/Seoul date +%Y-%m-%d)"
          git push
```

```bash
python3 update_data.py --dry-run   # 파일을 쓰지 않고 확인
python3 update_data.py             # data/calendar.json 갱신
```

## 고치는 곳

- 지원금·앱테크 항목: `data/apptech.json`
- 공식 출처로 확인한 보충값: `data/overrides.json`
- 화면 문구·디자인: `index.html`, `assets/app.js`, `assets/style.css`

확인되지 않은 값은 만들지 않고 `null`로 두며, 화면에는 "미정"으로 표시됩니다.
