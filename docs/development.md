# Padux 개발과 배포

[첫 설치](../README.md) · [앱 사용법](guide.md) · [개인 중계](relay.md) · [검증 기록](verification.md) · [라이선스](license-review.md)

명령은 저장소 루트 또는 설치 파일에서 압축을 푼 `padux` 폴더에서 실행합니다. macOS와 Linux에서는 CI와 같은 Node.js 26과 npm을 권장합니다. [설치 스크립트](../install.sh)는 Node.js 24.12 이상을 확인하며, [현재 고정된 unkernel](../package-lock.json)은 Node.js 24.20 이상을 요구합니다.

| 목적 | 실행 방법 |
| --- | --- |
| 개인 서버에서 앱과 중계 실행 | [`./install.sh` 후 `./start.sh`](#http-서버-실행) |
| 소스를 수정하고 브라우저에서 확인 | [`npm ci` 후 `npm run dev`](#로컬-실행) |
| 설치한 서버 갱신 | [호스트 업데이트](#호스트-업데이트) |
| 정적 사이트에 직접 배포 | [빌드와 배포](#빌드와-배포) |
| 변경 사항과 설치 파일 검증 | [테스트](#테스트) · [GitHub Releases](#github-releases) |

## HTTP 서버 실행

처음 실행할 때는 npm 패키지와 Debian·Alpine 이미지를 받기 위해 인터넷 연결이 필요합니다. 운영 서버라면 첫 실행부터 [배포용 서명키](#빌드와-배포)를 지정하세요.

```sh
./install.sh
./start.sh
./status.sh
```

[설치 스크립트](../install.sh)는 첫 실행 시 [개인 중계 비밀번호](relay.md#중계-로그인)를 설정한 뒤 의존성을 설치하고 앱을 빌드한 뒤 서명과 해시를 확인합니다. 기본 설치는 서버를 시작하거나 운영체제에 서비스를 등록하지 않습니다. 같은 폴더에서 다시 실행하면 기존 빌드를 재사용합니다.

| 명령 | 동작 |
| --- | --- |
| [`./start.sh`](../start.sh) | HTTP 서버와 개인 중계를 백그라운드에서 실행합니다. 이미 실행 중이면 현재 상태를 표시합니다. |
| [`./status.sh`](../status.sh) | 이 폴더의 실행 상태, PID, 수신 주소, 서비스 등록 여부와 로그 위치를 표시합니다. 중지 상태의 종료 코드는 3입니다. |
| [`./stop.sh`](../stop.sh) | 이 폴더의 서버와 중계를 중지합니다. 자동 실행 등록은 유지합니다. |
| `./install.sh --password` | 서버를 중지한 상태에서 중계 비밀번호를 변경합니다. |
| `./install.sh --foreground` | 현재 터미널에서 실행합니다. `Ctrl+C`로 중지합니다. |

`./start.sh`와 `./status.sh`는 HTTP 수신이 시작되면 종료 코드 0을 반환합니다. 새로 시작할 때 약 10초 동안 기다려도 업데이트 등이 진행 중이면 종료 코드 2를 반환합니다. 잠시 후 `./status.sh`로 다시 확인하세요. 시작 도중 다시 실행한 `./start.sh`도 2를 반환합니다.

`node scripts/serve.ts`로 직접 실행해도 설치 폴더의 `.local/host.sock`을 통해 상태 확인과 중지가 가능합니다. 서버는 비밀번호를 읽기 전에 이 소켓을 확보합니다. 비밀번호 변경 명령은 확인 입력을 마친 뒤 같은 소켓을 확보해야 저장할 수 있습니다. 입력 도중 서버가 시작되면 서버를 중지한 뒤 다시 변경하세요.

[내장 서버](../scripts/serve.ts)는 한 포트에서 `bundle/`의 정적 파일, `/auth/` 로그인, `/wisp/` 개인 중계와 `/updates/github.json` 릴리스 정보를 제공합니다.

- **같은 컴퓨터에서 시험**하려면 `http://127.0.0.1:8484/`을 열고 오프라인 모드로 설치하세요.
- **다른 기기에서 접속하거나 중계에 로그인할 때**는 [HTTPS](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts)가 필요합니다. 외부 프록시에서 [앱과 WebSocket 요청을 같은 포트로 전달](relay.md#https-연결)하세요. HTTP 포트는 신뢰하는 프록시에서만 접근할 수 있도록 제한하세요.
- **시작 실패** 시 `./status.sh`에 나온 로그를 확인하세요. 기본 로그는 `.local/host.log`입니다. 다른 프로그램이 포트를 사용 중이면 다른 포트를 선택하세요.

### 서버 포트

첫 설치 시 처음 압축을 푼 `padux` 폴더에 `padux.config.json`이 생성됩니다. 기본 포트는 [IANA 등록표](https://www.iana.org/assignments/service-names-port-numbers/service-names-port-numbers.txt)의 미할당 범위 8475~8499에 속하는 8484입니다.

```json
{
  "port": 8484
}
```

`port`를 1~65535 사이의 정수로 바꾸고 `./stop.sh` 후 `./start.sh`를 실행하세요. 실제 주소는 `./status.sh`로 확인합니다. 재설치와 호스트 업데이트는 이 파일을 유지합니다. 비밀번호는 이 파일에 넣지 마세요.

- 수동으로 실행할 때는 `HOST=127.0.0.1 PORT=9000 ./start.sh`처럼 이번 실행에만 다른 주소와 포트를 지정할 수 있습니다. `PORT`가 설정 파일보다 우선합니다.
- 기존에 `http://127.0.0.1:8080/`으로 접속했다면 `port`를 `8080`으로 지정해야 같은 브라우저 디스크가 보입니다. HTTPS 프록시를 쓰는 경우 외부 주소는 유지하고 프록시가 연결하는 포트만 서버와 맞추세요.
- 이 설정은 Padux 서버에 적용됩니다. [게스트 내부 웹 미리보기](guide.md#웹-미리보기) 포트는 그대로입니다.

### 사용자 서비스 등록

로그인할 때마다 실행하려면 수동으로 시작한 서버를 먼저 `./stop.sh`로 중지하고 아래 명령을 실행합니다.

```sh
./install.sh --service
```

사용자 서비스를 등록하고 즉시 시작합니다. 등록 후에도 같은 `start.sh`, `stop.sh`, `status.sh`를 사용합니다. `./install.sh --unregister`는 등록한 서버를 중지하고 자동 실행 설정만 제거합니다. 빌드, 서명키와 중계 비밀번호는 유지합니다.

- **Linux**에서는 `systemctl --user`가 동작하는 계정으로 실행하세요. 기본 등록 위치는 `~/.config/systemd/user/`입니다. 로그인 전부터 실행하거나 마지막 SSH 세션을 닫은 뒤에도 유지하려면 계정 전체에 적용되는 [linger 설정](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html)을 확인하세요. 필요할 때만 `loginctl enable-linger "$USER"`를 실행합니다.
- **macOS**에서는 로그인한 사용자의 [LaunchAgent](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html)를 `~/Library/LaunchAgents/`에 등록합니다. 로그아웃하면 종료되고 다음 로그인 때 시작합니다.

서비스도 시작할 때마다 `padux.config.json`을 읽습니다. 등록할 때 지정한 `PORT`가 있으면 그 값을 우선합니다. 이전 서비스에 고정된 포트를 해제하거나 `HOST`, `PADUX_AUTO_UPDATE`, `PADUX_KEY`, Node.js 실행 경로를 바꾸려면 등록을 해제한 뒤 다시 등록하세요. 폴더를 이동할 때는 이동 전에 등록을 해제하세요. GitHub 토큰은 서비스 설정에 저장하지 않습니다. 비공개 저장소는 토큰을 설정한 터미널에서 [수동으로 업데이트](#호스트-업데이트)하세요.

## 로컬 실행

```sh
npm ci
npm run dev
```

`npm run dev`는 PWA를 빌드한 뒤 Vite 미리보기를 시작합니다. 터미널에 출력된 주소를 여세요. 소스를 수정하면 다시 빌드해야 합니다. `npm run preview`는 기존 `dist/`를 제공합니다. 두 명령 모두 개인 중계와 GitHub 릴리스 조회 기능은 제공하지 않습니다.

설치한 앱은 서버의 파일이 바뀌어도 기존 빌드로 열립니다. 첫 방문을 다시 시험하려면 새 브라우저 프로필을 사용하세요. 기존 디스크로 업데이트를 시험할 때는 같은 주소와 서명키를 유지하고 [내부 빌드 번호](#빌드와-배포)를 높인 뒤 [앱에서 적용](guide.md#업데이트)하세요.

## 호스트 업데이트

호스트는 GitHub 정식 릴리스를 받아 **자체 서명한 빌드**를 준비합니다. 이후 iPad에서 이 빌드를 확인하고 설치합니다. [GitHub 릴리스](#github-releases)가 게시돼도 실행 중인 서버나 iPad는 자동으로 전환되지 않습니다.

처음 설치한 `padux` 폴더에서 실행하세요. 비공개 저장소라면 호스트에 저장소 콘텐츠 읽기 권한이 있는 토큰을 `PADUX_GITHUB_TOKEN` 환경 변수로 전달합니다. 토큰을 소스, 브라우저 또는 명령행 인자에 넣지 마세요. 첫 설치 때 `PADUX_KEY`를 지정했다면 같은 키를 사용하세요.

```sh
./install.sh --check
./install.sh --update
```

1. `--check`는 [GitHub 최신 정식 릴리스](https://docs.github.com/en/rest/releases/releases#get-the-latest-release)와 현재 호스트의 서명된 버전을 비교합니다. 두 운영체제용 설치 파일이 모두 올라와야 설치할 수 있습니다.
2. `--update`는 더 높은 버전의 [호스트용 설치 파일](https://docs.github.com/en/rest/releases/assets#get-a-release-asset)을 받아 길이와 SHA-256을 검증합니다. v0.1.0 이후의 호스트는 빌드 전에 설치 파일의 `package.json`에서 `paduxHostApi`가 1인지도 확인합니다. 이 값은 Argon2id 비밀번호 파일과 현재 제어 소켓 및 명령을 지원한다는 뜻입니다. GitHub 저장소의 게시자를 신뢰하는 환경에서만 실행하세요. 설치 과정에서 새 소스와 npm 패키지의 코드가 실행됩니다.
3. 기존 배포 파일을 `.local/releases/` 아래 별도 폴더에 복사하고 기존 키로 새 빌드를 서명합니다. 내부 빌드 번호는 이전 번호보다 1 큰 값과 새 소스의 기본 번호 중 큰 값을 사용합니다. 버전, 서명, 자산 해시와 서버 모듈을 확인한 뒤 `.local/active`를 교체합니다. 실패하면 기존 설치를 유지합니다. 기존 버전도 보관하므로 디스크 여유 공간을 확인하세요.
4. 새 버전이 준비되면 처음 설치한 폴더에서 서버를 다시 시작합니다.
   - **v0.1.0에서 처음 업데이트할 때**는 기존 서버를 실행한 터미널에서 `Ctrl+C`로 중지합니다. `./install.sh`를 한 번 실행해 시작·중지·상태 확인 스크립트를 추가한 뒤 `./start.sh`로 서버를 시작하세요. 기존 [중계 비밀번호](relay.md#비밀번호와-세션)는 그대로 사용할 수 있습니다.
   - **이미 실행 스크립트가 있으면** `./stop.sh` 후 `./start.sh`를 실행하세요.
5. `./status.sh`로 수신 주소를 확인하세요. 새 기본 포트는 **8484**입니다. HTTPS 프록시를 사용한다면 외부 주소는 유지하고 프록시가 연결하는 [서버 포트](#서버-포트)를 맞추세요. iPad에서는 기존 HTTPS 주소로 접속해 [업데이트를 적용](guide.md#업데이트)합니다.

기본적으로 호스트는 재시작할 때 기존 빌드를 사용합니다. `PADUX_AUTO_UPDATE=1 ./start.sh`로 시작하거나 `PADUX_AUTO_UPDATE=1 ./install.sh --service`로 등록하면 호스트가 시작할 때마다 한 번 갱신을 시도하고 실패 시 기존 설치로 시작합니다. 자동 업데이트 도중 `./stop.sh`를 실행하면 다운로드나 빌드를 취소하고 미완성 릴리스 폴더를 정리한 뒤 종료합니다. 실행 중에는 서버를 자동으로 중단하지 않습니다.

iPad의 온라인 업데이트 확인은 호스트의 `/updates/github.json`에서 버전과 설치 파일 준비 상태만 받습니다. 호스트는 성공한 조회를 5분, 실패를 30초 보관합니다. 정적 호스팅이나 GitHub 장애 시에도 서명된 `/updates/stable.json`이 유효하면 기기를 업데이트할 수 있습니다.

## 빌드와 배포

### 서명키와 버전

SDK와 이미지의 버전 및 해시는 [scripts/pins.json](../scripts/pins.json), npm 패키지는 [package-lock.json](../package-lock.json)에 고정합니다. [첫 빌드](../scripts/assets.mjs)에서 커널과 두 배포판 이미지의 SHA-256을 확인합니다.

| 설정 | 용도 |
| --- | --- |
| `PADUX_KEY` | 준비해 둔 ECDSA P-256 PEM 개인키 경로입니다. 생략하면 첫 빌드에 `.local/dev.pem`을 생성합니다. 운영용 키는 저장소 밖에 보관하세요. |
| `PADUX_RELEASE` | 한 호스트에서 업데이트 순서를 정하는 양의 정수입니다. 기본값은 `scripts/pins.json`의 `release`입니다. 새 빌드를 직접 배포할 때는 직전보다 큰 값을 사용하세요. |
| `PADUX_EXPIRES` | 서명된 업데이트 목록의 만료 시각입니다. ISO 8601 형식으로 지정하며 기본값은 빌드 후 90일입니다. |
| `PADUX_SUMMARY` | 앱에 표시할 변경 요약입니다. 기본값은 제품 이름과 버전 또는 ‘개발용 빌드’입니다. |

**제품 버전**은 [정식 릴리스](#github-releases)에서 가져옵니다. 설정의 **업데이트** 항목에는 `v0.1.0`처럼 제품 버전이 표시됩니다. 저장소에서 직접 빌드하면 정식 버전 파일이 없어 **개발용 빌드**로 표시됩니다. 새 버전이나 호스트 업데이트가 있으면 해당 안내가 우선합니다.

설치한 앱은 첫 빌드의 공개키를 신뢰합니다. 이후에도 같은 서명키를 사용하세요. 예를 들어 서버를 처음 설치할 때 `PADUX_KEY=/secure/padux.pem ./install.sh`로 실행합니다. 개인키, `.local/`과 작업 디렉터리를 웹에 공개하지 마세요.

### 정적 호스팅

오프라인 부팅에는 정적 호스팅만으로 충분합니다. Linux에서 인터넷을 사용하려면 [개인 중계](relay.md)도 구성하세요. 예시는 기존 빌드 번호가 4이고 서명키가 `/secure/padux.pem`에 있을 때의 수동 배포입니다.

```sh
npm ci
PADUX_KEY=/secure/padux.pem PADUX_RELEASE=5 PADUX_SUMMARY="터미널 개선" npm run build
npm run stage
```

1. `npm run build`는 `dist/`에 한 빌드의 파일을 생성합니다. `npm run stage`는 서명과 해시를 검사하고 기존 버전 파일을 보존하면서 `bundle/`을 만듭니다. 기존 URL의 내용이 달라지면 중단합니다. 개발용과 배포용 `bundle/`은 분리하세요.
2. `bundle/`의 내용을 HTTPS 사이트 루트(`/`)에 배포합니다. 버전별 파일을 먼저, 진입점과 서비스 워커를 다음에, `/updates/stable.json`을 마지막에 게시하세요.
3. [라이선스 고지](license-review.md#웹-앱-고지-파일)는 빌드할 때 생성됩니다. 패키지를 교체했다면 `dist/licenses.txt`에서 버전, 저작권 표시와 라이선스 전문을 확인하세요. 다른 사람에게 커널이나 이미지를 제공할 때는 [대응 소스 제공 조건](license-review.md#다른-사람에게-빌드를-제공할-경우)도 확인하세요.

### Safari 첫 실행과 오프라인 부팅

[서버 응답 헤더](../public/_headers)는 서비스 워커 등록이 끝난 뒤에만 첫 화면에 교차 출처 격리를 적용하도록 구성합니다.

- `/`, `/index.html`, `/prepare.html`, `/sw.js`의 서버 응답에는 COOP와 COEP를 넣지 마세요. 등록 후 [서비스 워커](../src/sw.ts)가 설치 화면과 오프라인 문서에 COOP `same-origin`, COEP `require-corp`를 추가합니다.
- `/releases/*`와 `/assets/*`의 서버 응답에도 두 헤더를 적용하고 WASM은 `application/wasm`으로 응답하세요. 인증, Wisp, 업데이트 경로에는 SPA 대체 응답을 적용하지 마세요.
- 처음 받는 앱과 서비스 워커는 호스팅하는 HTTPS 출처를 신뢰합니다. 앱은 [서명된 목록](../scripts/release.mjs)의 만료 시각, 최고 수락 번호, 파일 크기와 해시를 확인합니다. 만료된 목록으로 새로 설치할 수 없지만 이미 설치한 빌드는 오프라인으로 부팅할 수 있습니다.

### 디스크와 업데이트

[unkernel](https://github.com/pithings/unkernel)의 WebAssembly 커널은 전용 Web Worker에서 실행됩니다. ARM64 프로그램은 내장 에뮬레이터가 실행합니다. 앱 파일은 Cache Storage에, 읽기 전용 기본 이미지와 배포판별 작업 디스크는 OPFS에 보관합니다. Web Locks로 여러 창에서 동시에 디스크를 쓰는 것을 막습니다.

[업데이트 적용](../src/core/upgrade.ts) 전에 설치된 배포판을 각각 시험 부팅합니다. SDK, 커널 또는 기본 이미지가 바뀐 배포판은 기존 디스크의 사본을 사용합니다. 화면만 바뀌었다면 임시 디스크로 시험한 뒤 원래 디스크를 계속 씁니다. 모든 시험을 통과하면 한 번의 IndexedDB 트랜잭션으로 활성 빌드와 디스크를 전환합니다. 현재 지원하는 저장 형식은 `v1`이며 별도 변환이 필요한 목록은 거부합니다.

## 테스트

소스 저장소에서 실행하세요. 정식 설치 파일과 달리 제품 버전을 지정하지 않은 개발 빌드를 기준으로 GitHub 업데이트 경로를 검증합니다.

```sh
npm ci
npx playwright install chromium --only-shell
npx playwright install webkit
npm audit --audit-level=moderate
npm run check
npm run stage
```

`npm run check`는 Node 통합 테스트, 타입 검사, 앱 빌드, 업데이트 시험 빌드, Playwright를 순서대로 실행합니다. [업데이트 시험 빌드](../scripts/fixture.mjs)는 앱의 내부 빌드 번호에 1을 더해 `.cache/next/`에 생성합니다. 이때 기본 개발용 환경 변수를 사용하고 테스트 중에는 `dist/`를 다시 빌드하지 마세요.

`npm run test:live`는 별도 네트워크 통합 테스트입니다. 수백 MiB를 다운로드하고 임시 Debian 게스트에서 APT, Git 커밋, Docker, Codex 버전과 샌드박스를 검사합니다. 네트워크를 제거하고 재부팅한 뒤 프로젝트와 컨테이너 볼륨을 다시 확인하고, [웹 미리보기](guide.md#웹-미리보기)에서 사용하는 HTTP 클라이언트로 BusyBox 컨테이너의 웹 서버 응답을 검사합니다. `PADUX_DISTRO=alpine npm run test:live`는 Alpine에서 APK, Git, Codex CLI와 샌드박스를 검증합니다. 두 시험 모두 사용자 OpenAI 계정을 사용하지 않습니다. CI 수동 실행 시에도 선택할 수 있습니다.

## GitHub Releases

[변경 이력](../CHANGELOG.md)을 확인하고 배포할 커밋을 대상으로 [GitHub에서 릴리스](https://github.com/movingwoo/padux/releases)를 게시합니다. 정식 릴리스의 제목은 `Padux vX.Y.Z`, 태그는 `vX.Y.Z` 형식으로 지정하세요.

- 정식 릴리스는 [제목과 태그의 버전](../scripts/github.ts)이 일치해야 합니다. 패키징할 때 두 압축 파일의 `scripts/release-version.txt`에 `v`를 뺀 버전 번호를 기록합니다. 호스트는 이 값을 포함한 업데이트 목록에 서명합니다.
- macOS용 `padux-macos.zip`과 Linux용 `padux-linux.tar.gz`에는 같은 커밋의 실행 가능한 `install.sh`, `start.sh`, `stop.sh`, `status.sh`, 소스, npm 잠금 파일, 문서와 라이선스가 들어 있습니다. 빌드 결과, 배포판 이미지, 의존성, 서명키와 중계 비밀번호는 포함하지 않습니다.
- 사전 릴리스도 설치 파일을 첨부하지만 정식 버전 파일을 넣지 않으며 호스트 업데이트 대상에서 제외합니다.

### GitHub Actions 실행 조건

| 이벤트 | 실행 내용 |
| --- | --- |
| 푸시 및 태그 푸시 | macOS에서 의존성 검사, 테스트, 빌드와 서명 검증을 실행합니다. |
| 풀 리퀘스트 | 기본 검증에 더해 macOS에서 ZIP, Ubuntu에서 tar.gz를 풀고 각각 설치, 시작, 상태 확인, 중지, 재시작, 중계 로그인 화면과 업데이트를 검사합니다. |
| 수동 실행 | 풀 리퀘스트와 같은 검사를 실행하고 두 파일을 실행 결과에 보관합니다. `live`를 선택하면 두 배포판의 네트워크 테스트도 실행합니다. |
| 릴리스 게시 | 정식 릴리스와 사전 릴리스 모두 검증과 두 설치 시험을 통과한 뒤 해당 릴리스에 두 파일을 첨부합니다. |

검증과 설치 파일 패키징은 저장소 읽기 권한만 사용합니다. [Actions](https://github.com/movingwoo/padux/actions/workflows/check.yml)의 `publish` 작업에만 `contents: write` 권한을 부여합니다. 초안 저장이나 태그 푸시만으로는 파일을 첨부하지 않습니다.

업로드가 중단되면 해당 실행에서 실패한 작업을 다시 실행하세요. 같은 이름과 SHA-256을 가진 파일은 건너뛰고 누락된 파일만 첨부합니다. 기존 파일의 해시가 다르면 덮어쓰지 않고 중단합니다.

## 의존성 자동 갱신

일반 npm 패키지는 [Renovate 설정](https://github.com/movingwoo/padux/blob/main/renovate.json)에 따라 변경을 제안합니다. unkernel과 wland는 커널과 배포판 해시도 맞춰야 하므로 별도로 관리합니다.

- [주간 검사](https://github.com/movingwoo/padux/actions/workflows/runtime.yml)는 매주 월요일 한국 시각 06:23에 실행되며 수동 실행도 가능합니다. npm의 최신 unkernel과 wland, 해당 unkernel GitHub 릴리스의 커널과 `distros.json`, Debian·Alpine의 파일 크기와 SHA-256을 대조합니다. 변경이 있으면 `npm run check`를 통과한 패치를 `runtime-update` 아티팩트로 남깁니다. 이 작업은 저장소 읽기 권한만 사용합니다.
- 직접 갱신하려면 깨끗한 작업 폴더에서 `npm run deps:update`를 실행하세요. `package.json`, `package-lock.json`, `scripts/pins.json`을 함께 검토하고 `npm ci`와 `npm run check`로 검증합니다. `npm run deps:update -- --check`는 파일을 바꾸지 않고 변경이 필요하면 실패합니다.
- 자동 PR을 사용하려면 관리자의 별도 환경에 Git, Node.js, npm, GitHub CLI를 준비하고 브랜치 푸시와 PR 생성 권한을 설정하세요. 아래 예시처럼 cron에서 `npm run deps:pr`을 실행합니다. 도구 경로가 cron의 `PATH`에 있어야 합니다. 프로그램은 임시 폴더에 `main`을 복제하고 같은 변경을 이미 제안했다면 건너뜁니다. 병합과 릴리스 게시는 관리자가 결정합니다.

```cron
23 7 * * 1 cd /path/to/padux && npm run deps:pr
```

확정된 조합은 다음 Padux 정식 릴리스에 포함됩니다. 이 작업은 사용자의 Linux 디스크에 설치한 패키지를 변경하지 않습니다.
