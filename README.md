# 차곡차곡 BOOK CLUB 토론 페이지

책을 바꿔 가며 쓰는 독서모임 웹앱이에요. 읽은 진도만큼만 인물·장면·질문이 열리고, 모임 날짜에 맞춰 세 가지 화면이 열려요.

| 화면 | 언제 | 하는 일 |
|---|---|---|
| **준비** | 모임 전 | 이번 회차 체크리스트, 인물관계도, 장면 타임라인, 읽기 길잡이, 토론 질문 쓰기·공감, 내 독서 노트(책갈피·메모) |
| **토론** | 모임 당일 | 오늘의 질문 덱(진행자가 고르면 모임원 화면에도 공유), 단계 타이머, 발언자 뽑기, 발표 화면(전체 화면) |
| **기록** | 모임 후 | 회차별 질문 모음, 공감 순위, 나눈 질문, 한줄평·별점, 카톡용 기록 복사 |

- 화면: 이 저장소의 정적 파일(빌드 도구 없음) → **GitHub Pages**로 배포
- 질문·덱·한줄평·독서 노트 저장: **구글 시트 + Apps Script v3** (배포 방법은 [`apps-script/README.md`](apps-script/README.md))
- 독서 노트(책갈피·메모)는 이름과 함께 모임원 모두에게 공유돼요. 진도·타이머는 각자 기기(브라우저)에만 저장돼요.

> **이전 버전에서 올리는 경우**: 파일을 통째로 덮어쓴 뒤 [`apps-script/README.md`](apps-script/README.md)의 "v2로 올리기"를 한 번 해 주세요. 웹 앱 URL과 기존 질문은 그대로예요. 서버를 올리기 전에도 화면은 동작하고, 덱 공유·한줄평·질문-장면 연결만 잠시 꺼져 있어요.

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

### 질문 비밀번호
질문을 올릴 때 비밀번호(4~20자)를 정해요. 지울 때는 어느 기기에서든 그 비밀번호를 넣어야 지울 수 있어요(시트에는 비밀번호가 해시로만 남아요). 비밀번호를 10번 틀리면 그 질문은 10분 동안 지울 수 없어요.
질문 내용 고치기는 처음 쓴 기기에서만 할 수 있어요. 비밀번호를 잊었다면 진행자가 시트에서 `hidden`을 `TRUE`로 바꿔 주세요.

### 모임 암호 걸기·바꾸기·없애기
기본은 암호 없이 누구나 질문을 올릴 수 있어요. 모임원만 쓰게 하려면 Apps Script → 프로젝트 설정 → 스크립트 속성에 `CLUB_PASS`를 넣어요. 값을 바꾸거나 지우면 바로 반영돼요(다시 배포할 필요 없음).
한 기기에서 10분에 질문 10개까지 올릴 수 있어 도배를 막아요.

### Apps Script 코드를 고쳤을 때
**배포 → 배포 관리 → 수정 → 버전: 새 버전 → 배포**를 해야 반영돼요.

### 토론 화면 쓰는 법 (진행자)
1. 토론 화면에서 **진행자 모드**를 켜요.
2. **질문 고르기**로 오늘 다룰 질문을 담고 순서를 정해 **덱 저장**을 눌러요. 모임원 화면에도 같은 덱이 보여요(45초 안에 반영).
3. 질문을 다 나누면 **나눴어요**를 눌러요. 기록 화면의 "모임에서 나눈 질문"에 쌓여요.
4. **발표 화면**을 누르면 질문만 크게 보여요. 단축키: `←` `→` 질문 넘기기, `Space` 타이머, `N` 다음 단계, `D` 나눔 표시, `F` 발표 화면.

진행자만 덱을 바꾸게 하려면 Apps Script 스크립트 속성에 `HOST_PASS`를 넣어요. 덱을 저장할 때 한 번 진행자 암호를 물어봐요.

### 주소
- `#/` 서가(첫 화면)
- `#/book/<id>` 책 화면(날짜에 맞는 모드로 열림) · `#/book/<id>/prep` · `/live` · `/log`

## 파일 구성
| 파일 | 내용 |
|---|---|
| `index.html` | 시작 화면 |
| `assets/config.js` | 질문 서버 URL |
| `assets/js/main.js` | 주소 라우팅 |
| `assets/js/home.js` | 첫 화면(지금 읽는 책, 모임 일정, 서가) |
| `assets/js/book.js` | 책 화면 뼈대, 모드 탭, 진도 |
| `assets/js/prep.js`, `map.js`, `questions.js` | 준비 모드(체크리스트·장면·노트 / 인물관계도 / 토론 질문) |
| `assets/js/live.js` | 토론 모드(덱·타이머·발언자·발표 화면) |
| `assets/js/log.js` | 기록 모드 |
| `assets/js/util.js`, `state.js`, `api.js` | 공통 도우미, 상태, 서버 통신 |
| `assets/css/` | `base`(공통) · `home` · `book`(준비) · `live`(토론·기록) |
| `books/` | 책 목록과 책 데이터 (형식은 이전과 같음) |
| `apps-script/` | 질문 서버 코드와 배포 안내 |
| `scripts/check-books.mjs` | 책 데이터 검사 |
| `manifest.webmanifest`, `icons/` | 홈 화면에 추가용 |
