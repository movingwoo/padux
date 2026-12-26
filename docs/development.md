# Padux 개발과 배포

[설계서](DESIGN.md) · [사용법](guide.md) · [개인 중계 규격](relay.md) · [검증 기록](verification.md) · [라이선스와 서드파티 고지](license-review.md) · [변경 이력](../CHANGELOG.md)

아래 명령은 저장소 루트에서 실행합니다.

## HTTP 서버 실행

macOS나 Linux에서 Node.js 26과 npm을 준비한 뒤 실행합니다.

```sh
./install.sh
```

의존성을 설치하고 앱을 빌드한 뒤 서명과 해시를 확인합니다. 한 프로세스에서 `bundle/`의 정적 파일, 로그인 경로 `/auth/`, [Wisp 중계](relay.md) 경로 `/wisp/`를 제공합니다.
기본 주소는 `http://127.0.0.1:8080/`입니다. `Ctrl+C`로 둘 다 종료하고 같은 빌드를 다시 띄울 때는 `node scripts/serve.ts`를 실행하세요.

같은 컴퓨터에서는 이 주소로 설치하고 오프라인으로 부팅할 수 있습니다. iPad에서는 [서비스 워커 등록을 위해 HTTPS가 필요합니다](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts). HTTPS는 서버 외부에서 설정하세요. 사이트 루트와 `/wisp/`의 WebSocket 요청을 같은 HTTP 포트로 전달하고 [원래 호스트와 응답 헤더를 보존](relay.md#https-연결)하세요.

필요하면 `HOST`와 `PORT` 환경 변수로 수신 주소와 포트를 바꿀 수 있습니다. HTTP 포트는 신뢰하는 HTTPS 프록시에서만 접근할 수 있도록 제한하세요. 재시작할 때도 같은 환경 변수를 사용합니다.

기본 서명키는 개발용입니다. 운영 배포 시 첫 실행부터 [배포용 서명키와 빌드 번호](#빌드와-배포)를 지정하세요. 예를 들어 `PADUX_KEY=/secure/padux.pem PADUX_RELEASE=5 ./install.sh`로 실행합니다.

## GitHub Releases

[릴리스](https://github.com/movingwoo/padux/releases)에 첨부되는 두 파일은 같은 커밋의 설치용 소스입니다. macOS에서는 `padux-macos.zip`, Linux에서는 `padux-linux.tar.gz`를 선택합니다. 새 폴더에 압축을 풀고 `padux`에서 [설치 스크립트](#http-서버-실행)를 실행하세요. 첫 설치에는 Node.js 26, npm과 인터넷 연결이 필요합니다.

압축 파일에는 실행 권한이 있는 `install.sh`, 소스, npm 잠금 파일과 문서가 들어 있습니다. 빌드 결과, Linux 이미지, 의존성, 서명키와 중계 비밀번호는 포함하지 않습니다. 기존 서버를 업데이트할 때는 같은 서명키와 기존 배포 파일을 보존하세요. [빌드와 배포](#빌드와-배포)에서 키 설정과 빌드 번호를 확인할 수 있습니다.

정식 릴리스 제목은 `Padux v0.1.0`, 태그는 `v0.1.0` 형식으로 작성합니다. 두 버전이 일치할 때만 패키징합니다. 설치 파일에 `scripts/release-version.txt`를 추가하고 빌드할 때 이 버전을 업데이트 목록에 서명합니다. 예시 버전은 소스에 지정하지 않습니다. 사전 릴리스는 정식 업데이트 대상에서 제외합니다.

### 호스트 업데이트

처음 설치한 `padux` 폴더에서 실행하세요. 비공개 저장소에는 해당 저장소의 콘텐츠 읽기 권한이 있는 토큰을 호스트의 `PADUX_GITHUB_TOKEN` 환경 변수로 전달합니다. 토큰을 소스, 브라우저 또는 명령행 인자에 넣지 마세요. 별도로 지정한 `PADUX_KEY`도 계속 사용하세요.

```sh
./install.sh --check
./install.sh --update
```

1. `--check`는 [GitHub 최신 정식 릴리스](https://docs.github.com/en/rest/releases/releases#get-the-latest-release)와 현재 호스트의 서명된 버전을 비교합니다. 두 운영체제용 설치 파일이 모두 올라와야 설치할 수 있습니다.
2. `--update`는 더 높은 버전의 [호스트용 설치 파일](https://docs.github.com/en/rest/releases/assets#get-a-release-asset)을 받아 길이와 SHA-256을 검증합니다. GitHub 저장소의 게시자를 신뢰하는 환경에서만 실행하세요. 설치 과정에서 새 소스와 npm 패키지의 코드가 실행됩니다.
3. 기존 배포 파일을 `.local/releases/` 아래 별도 폴더에 복사하고 기존 키로 새 빌드를 서명합니다. 내부 빌드 번호는 이전 번호보다 1 큰 값과 새 소스의 기본 번호 중 큰 값을 사용합니다. 버전, 서명, 자산 해시와 서버 모듈을 확인한 뒤 `.local/active`를 교체합니다. 실패하면 기존 설치를 유지합니다. 기존 버전도 보관하므로 디스크 여유 공간을 확인하세요.
4. 실행 중인 서버를 종료하고 처음 설치한 폴더에서 `./install.sh` 또는 `node scripts/serve.ts`로 다시 시작합니다. 원래의 `.local/wisp.password`를 계속 사용합니다. iPad에서는 같은 HTTPS 주소로 접속해 [업데이트를 적용](guide.md#업데이트)합니다.

기본적으로 호스트는 재시작할 때 기존 빌드를 사용합니다. `PADUX_AUTO_UPDATE=1 ./install.sh`로 시작하면 설치된 호스트가 시작할 때마다 한 번 갱신을 시도하고 실패 시 기존 설치로 시작합니다. 실행 중에는 서버를 자동으로 중단하지 않습니다.

iPad의 온라인 업데이트 확인은 호스트의 `/updates/github.json`에서 버전과 설치 파일 준비 상태만 받습니다. 호스트는 성공한 조회를 5분, 실패를 30초 보관합니다. 정적 호스팅이나 GitHub 장애 시에도 서명된 `/updates/stable.json`이 유효하면 기기를 업데이트할 수 있습니다.

### GitHub Actions 실행 조건

| 이벤트 | 실행 내용 |
| --- | --- |
| 푸시 및 태그 푸시 | macOS에서 의존성 검사, 테스트, 빌드와 서명 검증을 실행합니다. |
| 풀 리퀘스트 | 기본 검증에 더해 macOS에서 ZIP, Ubuntu에서 tar.gz를 풀고 각각 `./install.sh`로 HTTP 서버와 중계 로그인 화면을 확인합니다. |
| 수동 실행 | 풀 리퀘스트와 같은 검사를 실행하고 두 파일을 실행 결과에 보관합니다. `live`를 선택하면 두 배포판의 네트워크 테스트도 실행합니다. |
| 릴리스 게시 | 정식 릴리스와 사전 릴리스 모두 검증과 두 설치 시험을 통과한 뒤 해당 릴리스에 두 파일을 첨부합니다. |

프로젝트 소유자가 버전을 정하면 이 워크플로가 포함된 커밋을 대상으로 GitHub에서 릴리스를 게시합니다. [Actions](https://github.com/movingwoo/padux/actions/workflows/check.yml)의 `publish` 작업에만 `contents: write` 권한을 부여합니다. 초안 저장이나 태그 푸시만으로는 파일을 첨부하지 않습니다.

업로드가 중단되면 해당 실행에서 실패한 작업을 다시 실행하세요. 같은 이름과 SHA-256을 가진 파일은 건너뛰고 누락된 파일만 첨부합니다. 기존 파일의 해시가 다르면 덮어쓰지 않고 중단합니다.

## 로컬 실행

Node.js 26과 npm을 사용했습니다. 첫 빌드에서 [고정한 unkernel 버전](../scripts/pins.json)의 Debian과 Alpine 이미지를 다운로드하고 커널과 두 이미지의 SHA-256을 검사합니다. 기기에서는 선택한 배포판의 이미지만 받습니다.

```sh
npm ci
npm run dev
```

터미널에 출력된 localhost 주소를 엽니다. `npm run dev`는 전체 PWA를 빌드한 뒤 Vite 미리보기를 실행합니다. 이미 빌드했다면 `npm run preview`로 같은 주소에서 다시 실행하세요. 개발 중 서버가 바뀌어도 설치한 앱은 기존 버전을 계속 사용합니다. 업데이트를 시험하려면 내부 빌드 번호를 높여 빌드하고 설정에서 적용하세요. 포트를 바꾸면 다른 사이트 저장소가 열립니다.

## 의존성 자동 갱신

일반 npm 패키지는 [Renovate 설정](../renovate.json)에 따라 변경을 제안합니다. unkernel과 wland는 커널과 배포판 해시도 맞춰야 하므로 별도로 관리합니다.

- [주간 검사](../.github/workflows/runtime.yml)는 매주 월요일 한국 시각 06:23에 실행되며 수동 실행도 가능합니다. npm의 최신 unkernel과 wland, 해당 unkernel GitHub 릴리스의 커널과 `distros.json`, Debian·Alpine의 파일 크기와 SHA-256을 대조합니다. 변경이 있으면 `npm run check`를 통과한 패치를 `runtime-update` 아티팩트로 남깁니다. 이 작업은 저장소 읽기 권한만 사용합니다.
- 직접 갱신하려면 깨끗한 작업 폴더에서 `npm run deps:update`를 실행하세요. `package.json`, `package-lock.json`, `scripts/pins.json`을 함께 검토하고 `npm ci`와 `npm run check`로 검증합니다. `npm run deps:update -- --check`는 파일을 바꾸지 않고 변경이 필요하면 실패합니다.
- 자동 PR을 사용하려면 관리자의 별도 환경에 Git, Node.js, npm, GitHub CLI를 준비하고 브랜치 푸시와 PR 생성 권한을 설정하세요. 아래 예시처럼 cron에서 `npm run deps:pr`을 실행합니다. 도구 경로가 cron의 `PATH`에 있어야 합니다. 프로그램은 임시 폴더에 `main`을 복제하고 같은 변경을 이미 제안했다면 건너뜁니다. 병합과 릴리스 게시는 관리자가 결정합니다.

```cron
23 7 * * 1 cd /path/to/padux && npm run deps:pr
```

확정된 조합은 다음 Padux 정식 릴리스에 포함됩니다. 이 작업은 사용자의 Linux 디스크에 설치한 패키지를 변경하지 않습니다.

## 빌드와 배포

Padux를 iPad에서 설치하려면 정적 파일을 HTTPS 사이트의 루트 경로(`/`)에 배포하세요. 오프라인 부팅에는 정적 호스팅만으로 충분합니다. Linux에서 인터넷에 연결하려면 [개인 중계](relay.md)도 구성하세요.

- SDK·이미지 조합과 해시는 [scripts/pins.json](../scripts/pins.json), npm 패키지는 [package-lock.json](../package-lock.json)에 고정합니다.
- 기본 개발 키는 첫 빌드 시 `.local/dev.pem`에 생성합니다. 실제 배포에서는 저장소 바깥의 별도 ECDSA P-256 PEM 개인키를 `PADUX_KEY`로 지정합니다. 설치본은 빌드 당시의 공개키를 신뢰합니다. 같은 채널의 후속 빌드에는 같은 서명키를 사용하세요. 개인키와 작업 디렉터리 전체를 웹에 공개하지 마세요.
- Padux 제품 버전은 미정입니다. `PADUX_RELEASE`는 업데이트 순서를 구분하는 내부 빌드 번호입니다. 새 빌드에는 이전보다 큰 양의 정수를 사용하세요. `PADUX_EXPIRES`는 ISO 8601 시각이며 기본값은 빌드 후 90일입니다. 변경 내용은 `PADUX_SUMMARY`로 지정합니다.

```sh
PADUX_KEY=/secure/padux.pem PADUX_RELEASE=5 PADUX_SUMMARY="터미널 개선" npm run build
npm run stage
```

`dist/`는 한 빌드의 결과입니다. `npm run stage`는 서명과 해시를 검사하고 기존 버전 파일을 보존하면서 `bundle/`을 만듭니다. 동일 URL의 다른 내용은 거부합니다. 개발용과 배포용 누적 디렉터리를 분리하세요. 업로드할 때는 버전별 파일을 먼저, 진입점과 서비스 워커를 다음에, `/updates/stable.json`을 마지막에 게시하세요.

[라이선스 고지](license-review.md#웹-앱-고지-파일)는 빌드할 때 생성됩니다. 패키지를 교체했다면 `dist/licenses.txt`에서 버전, 저작권 표시와 라이선스 전문을 확인하세요. 다른 사람에게 커널이나 이미지를 제공할 때는 [대응 소스 제공 조건](license-review.md#다른-사람에게-빌드를-제공할-경우)도 확인하세요.

정적 서버는 [헤더 예시](../public/_headers)를 적용하세요. Safari에서 처음 방문할 때는 서비스 워커 등록이 먼저 끝나야 합니다. `/`, `/index.html`, `/prepare.html`, `/sw.js`의 서버 응답에는 문서 격리 헤더를 적용하지 마세요. 등록 후 서비스 워커가 첫 설치 화면과 오프라인 문서에 COOP `same-origin`, COEP `require-corp`를 추가합니다. 서버의 `/releases/*`와 `/assets/*`에도 두 헤더를 적용하고 WASM은 `application/wasm`으로 응답하세요. 인증, Wisp, 업데이트 요청에 SPA 대체 응답을 적용하지 마세요. 최초 앱과 서비스 워커의 신뢰 기준은 호스팅하는 HTTPS 출처입니다.

온라인일 때 하루 한 번 확인하고 적용은 사용자가 선택합니다. 서명·만료·최고 수락 번호·파일 크기·해시를 검사합니다. 설치된 배포판을 각각 시험 부팅합니다. 실행 환경이 변경된 배포판은 기존 디스크의 사본에서, 화면만 바뀌면 임시 디스크에서 후보 앱을 실행합니다. 시험 통과 후 활성 버전과 디스크를 한 번의 IndexedDB 트랜잭션에서 바꿉니다. 현재 지원하는 저장 형식은 `v1`이며 별도 변환이 필요한 목록은 거부합니다.

## 테스트

```sh
npm ci
npx playwright install chromium --only-shell
npx playwright install webkit
npm audit --audit-level=moderate
npm run check
```

`npm run check`는 Node 통합 테스트, 타입 검사, 앱 빌드, 업데이트 시험 빌드, Playwright를 순서대로 실행합니다. [업데이트 시험 빌드](../scripts/fixture.mjs)는 앱의 내부 빌드 번호에 1을 더해 `.cache/next/`에 생성합니다. 이때 기본 개발용 환경 변수를 사용하고 테스트 중에는 `dist/`를 다시 빌드하지 마세요.

`npm run test:live`는 별도 네트워크 통합 테스트입니다. 수백 MiB를 다운로드하고 임시 Debian 게스트에서 APT, Git 커밋, Docker, Codex 버전과 샌드박스를 검사합니다. 네트워크를 제거하고 재부팅한 뒤 프로젝트와 컨테이너 볼륨을 다시 확인하고, [웹 미리보기](guide.md#웹-미리보기)에서 사용하는 HTTP 클라이언트로 BusyBox 컨테이너의 웹 서버 응답을 검사합니다. `PADUX_DISTRO=alpine npm run test:live`는 Alpine에서 APK, Git, Codex CLI와 샌드박스를 검증합니다. 두 시험 모두 사용자 OpenAI 계정을 사용하지 않습니다. CI 수동 실행 시에도 선택할 수 있습니다.
