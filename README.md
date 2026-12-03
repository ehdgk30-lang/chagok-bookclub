# 차곡차곡 BOOK CLUB 토론 페이지

책을 바꿔 가며 쓰는 독서모임 웹앱이에요. 읽은 진도만큼만 인물·장면·질문이 열리고, 누구나 바로 토론 질문을 올리고 공감할 수 있어요(원하면 모임 암호를 걸 수 있어요).

- 화면: 이 저장소의 정적 파일 → **GitHub Pages**로 배포
- 질문 저장: **구글 시트 + Apps Script** (배포 방법은 [`apps-script/README.md`](apps-script/README.md))

## 처음 배포하기 (한 번만)

### 1. 질문 서버 만들기
[`apps-script/README.md`](apps-script/README.md)를 따라 하고, 나온 웹 앱 URL을 `assets/config.js`에 넣어요.

```js
const API_URL = 'https://script.google.com/macros/s/……/exec';
```

### 2. GitHub Pages 켜기
1. 저장소 **Settings → General** 맨 아래 **Danger Zone → Change repository visibility → Public**  
   (무료 계정은 공개 저장소에서만 Pages를 쓸 수 있어요. 코드에 암호는 들어 있지 않아요.)
2. **Settings → Pages** → Source: **Deploy from a branch** → Branch: **main**, 폴더 **/(root)** → **Save**
3. 1~2분 뒤 같은 화면 위쪽에 주소(`https://<아이디>.github.io/chagok-bookclub/`)가 떠요.

## 운영하기

### 회차 날짜·범위 바꾸기
`books/index.json`의 `meetings`를 고쳐요.

```json
{ "no": 4, "date": "2026-12-05", "time": "11:00", "upTo": 7, "range": "2권 5부 4장 ~ 6부 끝", "place": "투썸플레이스 강남역중앙점" }
```
- `date`: `YYYY-MM-DD`. 미정이면 `""`
- `upTo`: 그 회차까지 **다 읽는** 진도 단계(책 파일 `progress`의 `v`). 부 중간에서 끝나면 다 읽은 마지막 부로 적어요(스포일러 방지).
- `range`: 화면에 그대로 보이는 범위 설명(선택)
- 이번 모임·지난 모임 표시는 날짜로 자동 계산돼요(한국 시간 기준).

고친 뒤 `node scripts/check-books.mjs`로 검사하고 커밋·푸시하면 1~2분 뒤 반영돼요.  
GitHub 웹에서 파일을 열고 연필 아이콘으로 바로 고쳐도 돼요.

### 새 책 추가하기
1. [`NEW_BOOK_PROMPT.md`](NEW_BOOK_PROMPT.md)를 Claude에 주고 `books/<id>.json` 초안을 받아요. 형식은 [`BOOK_SCHEMA.md`](BOOK_SCHEMA.md).
2. `books/index.json`의 `books`에 `{id, title, author, type, color, meetings}`를 추가해요.
3. `node scripts/check-books.mjs` → ✗ 오류가 없으면 커밋·푸시.
4. 책을 읽으며 내용을 확인한 뒤 `"verified": true`로 바꾸면 "검수 중" 배지가 사라져요.

비소설 화면 예시는 `scripts/fixtures/sample-nonfiction.json`에 있어요.

### 질문 숨기기·삭제
구글 시트 `questions` 탭에서 그 줄의 `hidden` 칸에 `TRUE`를 적어요. 줄을 통째로 지워도 돼요.  
내용·이름은 시트에서 바로 고치면 다음 새로 고침 때 반영돼요.

### 기기를 바꿔서 내 질문을 못 고칠 때
질문은 처음 쓴 기기(브라우저)에서만 고치고 지울 수 있어요. 모임원이 부탁하면 진행자가 시트에서 직접 고치거나 `hidden`을 `TRUE`로 바꿔 주세요.

### 모임 암호 걸기·바꾸기·없애기
기본은 암호 없이 누구나 질문을 올릴 수 있어요. 모임원만 쓰게 하려면 Apps Script → 프로젝트 설정 → 스크립트 속성에 `CLUB_PASS`를 넣어요. 값을 바꾸거나 지우면 바로 반영돼요(다시 배포할 필요 없음).
한 기기에서 10분에 질문 10개까지 올릴 수 있어 도배를 막아요.

### Apps Script 코드를 고쳤을 때
**배포 → 배포 관리 → 수정 → 버전: 새 버전 → 배포**를 해야 반영돼요.

## 파일 구성
| 파일 | 내용 |
|---|---|
| `index.html`, `assets/` | 앱 화면 (빌드 도구 없음) |
| `assets/config.js` | 질문 서버 URL |
| `books/` | 책 목록과 책 데이터 |
| `apps-script/` | 질문 서버 코드와 배포 안내 |
| `scripts/check-books.mjs` | 책 데이터 검사 |
| `manifest.webmanifest`, `icons/` | 홈 화면에 추가용 |
