# Padux 설계서

2026-12-23 · 초안 · iPad Pro 12.9형 M2 512GB, iPadOS 27.3.1 기준 · 실기기 검증 전

**목표**는 홈 화면 아이콘 하나로 여는 개인용 Linux 작업 환경이다. iPad 안에서 Debian 한 대를 실행하고, 터미널과 Linux GUI 앱을 전체 화면 또는 좌우 두 칸에 놓는다. 예를 들어 왼쪽 Codex와 오른쪽 터미널의 Docker 명령이 같은 프로젝트를 사용한다.

[unkernel SDK][sdk]와 Debian 이미지를 재사용하고 Padux의 화면, 설치·복구, 파일 연동, 개인 중계 정책을 TypeScript로 작성한다. 공식 웹 앱 전체를 포크하지 않는다. 커널과 이미지 업데이트는 버전을 고정한 뒤 호환성 시험을 거쳐 받는다.

## 1. 실행 위치와 범위

| 위치 | 첫 버전의 역할 |
| --- | --- |
| iPad의 Safari 또는 홈 화면 웹 앱 | 한 번 설치한 정적 PWA, 창 배치, 입력, 파일 선택, 로컬 저장, 오프라인 부팅 |
| iPad의 전용 Web Worker | unkernel의 WebAssembly 커널, ARM64 Linux 프로그램 실행, 가상 디스크 |
| Debian 게스트 | 셸, Git, APT, Wayland 앱, Docker Engine과 CLI, Codex CLI |
| 개인 중계 | 본인 인증과 Wisp를 통한 게스트의 외부 TCP 연결. 배포처·도메인·로그인 제공자는 미정 |

설치 파일은 정적 HTTPS로 배포할 수 있다. **게스트의 인터넷 사용에는 별도의 Wisp 서비스가 필요하다.** 공식 중계, 해외 exit node, Tailscale 가입을 기본 경로로 삼지 않는다. 오프라인에서는 설치한 프로그램과 저장된 파일을 쓴다. 패키지 다운로드, 새 이미지 가져오기, Codex의 모델 호출에는 인터넷이 필요하다.

## 2. 재사용과 직접 개발

| 영역 | 가져다 쓸 구성 요소 | Padux가 직접 구현할 부분 |
| --- | --- | --- |
| 웹 앱 | TypeScript, React, Vite, Tailwind CSS, 웹 앱 매니페스트 | 앱 실행기, 최근 창, 전체 화면·분할, 상태 표시, 터치 조작 |
| 부팅 | [`unkernel`][options]의 `checkSupport`, `createKernel`, Worker, 커널과 Debian ARM64 이미지 | 자산 버전 고정, 부팅 순서, 자원 설정, 장애 안내, 안전한 종료 |
| 터미널 | [`@wterm/dom`][wterm]과 [`vm.spawn`, `vm.exec`][programs] | 세션별 PTY 연결, 화면 크기 조정, 한글 입력, 보조 키, 출력 관리 |
| Linux GUI | [`wland/client`와 이미지 내 `wlandr`][wayland], vsock, 공유 메모리 | 창과 화면 영역 연결, 포커스, 팝업 배치, 실행 중인 창 전환 |
| Linux 저장소 | [SDK 데이터 디스크][disk], OPFS, Web Locks, Storage API | 동시 쓰기 방지, 용량 표시, 백업·복원, 업데이트 실패 복구 |
| iPad 파일 | [폴더 선택][folder], File API, [SDK의 9p 마운트][mounts], [Web Share][share] | 선택 파일용 읽기 전용 `Fs`, 프로젝트 복사, 변경본 내보내기 |
| 의존성 관리 | [Renovate][renovate], 패키지 잠금 파일, CI의 빌드·보안 검사 | 함께 갱신할 라이브러리 지정, 호환성 시험, 검증한 버전 목록 발행 |
| 설치·업데이터 | Service Worker, Cache Storage, HTTP Range, IndexedDB, Web Crypto | 업데이트 알림, 변경 파일 다운로드, 서명 검증, 시험 부팅, 버전 전환과 복구 |
| 외부 통신 | [SDK Wisp 클라이언트][wisp-client], [Wisp v1][wisp] 호환 서버 후보 [`@mercuryworkshop/wisp-js/server`][wisp-server] | 본인 인증 계약, 접속 상태, 단일 주소 강제, 세션 만료와 재인증 처리 |
| 개발 도구 | Debian APT, [이미지의 Docker 설치 스크립트][docker], [공식 Codex CLI][cli] | 설치 전 검사, 버전 기록, 실행 바로가기, 앱별 호환성 진단 |

초기 조합은 [unkernel 릴리스][release] `0.3.0-261211-8c60aa6`와 [해당 웹 앱의 의존성][versions]인 `wland@0.1.0-261208-e72f4c9`, `@wterm/dom@0.5.10`으로 잡는다. 빌드 때 패키지 잠금 파일과 커널·이미지의 해시를 보관한다. `/usr/lib/kw/wlandr --version`과 클라이언트가 맞는지 확인한다. 런타임에서 외부 CDN이나 공식 웹 앱의 설정·배경·미러를 가져오지 않는다.

## 3. iPad 파일과 Linux 디스크

**기본 작업 위치는 `~/Projects`다.** 선택한 iPad 폴더는 `/mnt/ipad`에서 읽고, 작업할 파일만 프로젝트로 복사한다. 결과물은 사용자가 지정한 곳에 저장한다.

| 저장 위치 | Linux에서 보이는 모습 | 변경과 수명 |
| --- | --- | --- |
| Padux 전용 [OPFS][opfs] | ext4 데이터 디스크에 저장되는 루트 변경분, 홈, Docker 데이터 | 읽기·쓰기 가능. 정상 재부팅 후 유지. ‘파일’ 앱에서 직접 열 수 없음 |
| ‘파일’에서 선택한 폴더 | `/mnt/ipad/<선택한 폴더>/…` | 현재 세션에서 읽기 전용. 다시 열거나 외부 변경을 반영하려면 재선택 |
| ‘파일에 저장’으로 보낸 파일·묶음 | 내보낸 시점의 사본 | 사용자가 ‘나의 iPad’, iCloud Drive, [외장 SSD][ssd] 등 가능한 위치를 선택 |

iPadOS 27.3 계열 Safari는 [폴더 선택][dir-support]을 지원한다. [사용자 볼륨의 읽기·쓰기 핸들][picker]을 얻는 `showDirectoryPicker()`는 지원하지 않는다. 따라서 볼륨 전체 연결, 원본 자동 덮어쓰기, 양방향 동기화, 외장 SSD에 Docker 데이터 디스크 두기는 범위에서 제외한다. 실제로 고를 수 있는 항목은 파일 제공자와 다운로드 상태에 따라 달라진다.

### 파일을 여는 순서

1. **폴더 열기**에서 `<input type="file" webkitdirectory multiple>`로 선택한다. 지원하지 않는 제공자는 개별 파일 여러 개를 고르게 한다. 파일 수와 크기를 먼저 보여 주고, 선택 자료를 게스트 앱이 읽을 수 있음을 알린다.
2. `File.webkitRelativePath`로 트리를 만든다. 절대 경로, `..`, 중복 경로를 거부한다. [`Fs`][fs]의 `getattr`, `readdir`, `open`을 구현하고 `read(offset, length)`에서 `File.slice()`로 필요한 바이트만 읽는다. `vm.mount("/mnt/ipad", fs, { readOnly: true })`로 연결한다. 이 과정에서 Padux가 파일을 중계로 업로드하지 않는다.
3. **작업 사본 만들기**는 `~/Projects` 아래 새 폴더로 복사한다. 같은 이름이 있으면 새 이름을 제안한다. Docker 바인드 마운트와 Codex 작업 디렉터리는 이 사본을 가리킨다. Git 이력·실행 권한·심볼릭 링크가 중요하면 `git clone` 또는 tar 묶음을 사용한다.
4. **내보내기**에서 선택한 파일 또는 프로젝트 tar 묶음을 준비한다. 공유 가능한 형식은 `navigator.canShare({ files })` 확인 후 사용자 탭으로 공유하고, 나머지는 다운로드를 제공한다. 선택 목록과 민감 파일 포함 여부를 확인한다. 취소·용량 부족 시 작업 사본을 유지한다.
5. **연결 해제** 시 마운트를 해제하고 `File` 참조를 버린다. SSD 분리나 iCloud 읽기 실패는 해당 파일 경로와 함께 알린다. 재선택해도 기존 작업 사본을 바꾸지 않는다.

## 4. 부팅과 화면

### 부팅 순서

1. 홈 화면 앱에서 초기 설치를 진행한다. [Safari의 JSPI][jspi], `checkSupport()` 결과, Worker, OPFS, 저장 가능 공간을 확인한다. Safari 탭에서 준비한 데이터가 홈 화면 앱에도 존재한다고 가정하지 않는다.
2. 버전별 자산을 준비한 뒤 `navigator.locks`로 데이터 디스크의 쓰기 잠금을 얻는다. 이미 사용 중이면 두 번째 부팅을 중단한다. 기존 디스크 열기에 실패해도 새 빈 디스크로 바꾸지 않는다.
3. 온라인을 선택하고 인증에 성공하면 개인 Wisp만 설정한다. 오프라인 부팅은 `net` 옵션을 생략하며 인증 요청도 보내지 않는다. 이 상태에서 인터넷이 필요해지면 저장 후 온라인으로 재부팅한다.
4. 전용 Worker에서 커널을 실행한다. `vm.vsock`이 없으면 PTY·파일 연결·GUI를 쓸 수 없으므로 복구용 콘솔을 표시한다. `vm.distro`, `id -u`, `mountpoint -q /data`로 Debian, 일반 사용자, 영구 디스크를 확인한다. 기본 셸로 부팅됐거나 데이터 쓰기에 실패했다면 설치 작업을 막고 원인을 표시한다.
5. `vm.shm`이 있으면 `vm.vsock.listen(1023)`과 `createStreamLink`로 GUI 연결을 준비한다. 없으면 GUI를 비활성화한다. 로그인 셸을 열고 작업 화면을 표시한다.

초기 시험 설정은 다음과 같다. `createKernel`은 `unkernel/web`에서 가져오며 자산 경로와 디스크 이름, 인증 상태, 중계 주소는 Padux가 관리한다.

```ts
const vm = await createKernel({
  worker: true,
  kernel: assets.kernelUrl,
  distro: { kind: "http", url: assets.debianUrl, readOnly: true, cacheTurns: false },
  disks: [{ kind: "data", template: "bundled", backend: "opfs", name: activeDisk }],
  shm: true,
  cpus: 2,
  memoryMiB: 1536,
  memoryFallbackMiB: [1024],
  ...(authenticatedOnline ? {
    net: { kind: "net", backend: { kind: "wisp", servers: personalWispUrl } }
  } : {})
})
```

[Worker와 다중 CPU][worker]는 해당 릴리스에서 실험 단계다. HTTPS에서 `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`, WASM의 `Content-Type: application/wasm`을 적용한다. 오프라인 응답에도 해당 헤더를 보존한다. 실제 CPU 수와 제한 이유는 `vm.stats()`에서 확인한다. 1 CPU와 1024 MiB 설정도 각각 시험한다. 메모리 할당 재시도는 iPadOS가 앱을 종료한 경우에는 작동하지 않는다.

### 창과 입력

- **전체 화면**이 기본이다. 실행기에서 열린 세션을 고르거나 새 세션을 시작한다. 분할 시 현재 창을 왼쪽에 두고 오른쪽 앱을 고른다. 구분선으로 비율을 바꾸고 두 창의 위치를 교환할 수 있다.
- 탭한 창 하나만 키보드 입력을 받는다. 좁은 화면에서는 한 창만 표시하고 이전 두 창과 비율을 기억한다. 화면 회전, `visualViewport` 변화, 안전 영역에 맞춰 창 크기와 PTY 행·열을 갱신한다.
- 터미널마다 `vm.spawn()`으로 로그인 셸을 연다. 숨겨도 출력 스트림은 계속 읽고 스크롤 기록에는 상한을 둔다. `Ctrl`, `Esc`, `Tab`, 방향키를 화면에 제공한다. 웹 터미널의 한글 조합과 게스트 GUI의 입력기는 각각 검증한다.
- `wland <프로그램>`으로 Linux GUI를 실행한다. `createWland`의 `mount`, `onWindowsChange`로 창을 추적하고 Padux가 포커스와 배치를 관리한다. 파일 선택 대화상자 등은 부모 창 위에 표시한다. 실행 중인 창을 숨기는 동작과 프로세스 종료를 구분한다.

## 5. 개인 Wisp 연결·인증 규격

**확정 범위는 접속 규격까지다.** 기본안은 브라우저에서 보이는 앱 주소와 인증·중계 주소의 호스트를 같게 두는 방식이다. 정적 파일, 인증, 중계의 실제 실행 위치는 나중에 정한다. 정적 파일 서버만으로는 아래 인증과 WebSocket 처리를 제공할 수 없다.

| 인터페이스 | 요청과 응답 계약 |
| --- | --- |
| `GET /auth/session` | 인증 성공 시 `200`과 함께 `expiresAt`, 로그아웃용 CSRF 방어값을 반환한다. 세션 없음·만료는 `401`, 허용되지 않은 계정은 `403`이다. 세션 식별자는 본문에 싣지 않는다. |
| `GET /auth/login` | 대화형 로그인 후 등록된 소유자 한 명의 고정 식별자를 확인한다. 성공 시 새 서버 세션을 발급하고 앱 내부로 복귀한다. |
| `wss://<앱 호스트>/wisp/` | 허용한 `Origin`과 유효한 소유자 세션을 확인한 뒤에만 `101`로 전환한다. 이후 [Wisp v1][wisp] 바이너리 프레임을 사용한다. |
| `POST /auth/logout` | `Origin`과 CSRF 방어값을 확인한다. 세션을 폐기하고 연결된 소켓과 스트림을 닫은 뒤 쿠키를 삭제하고 `204`를 반환한다. |

- **자격 증명**은 `__Host-padux` 세션 쿠키로 전달한다. `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`를 지정하고 `Domain`은 두지 않는다. [브라우저 WebSocket][headers]은 임의의 인증 헤더를 설정할 수 없다. URL·정적 번들·`localStorage`에 비밀값을 넣지 않는다. 인증 응답은 `Cache-Control: no-store`로 보낸다.
- **연결 제한**은 서버에서 적용한다. 미인증은 `401`, 다른 계정·누락되거나 다른 `Origin`은 `403`으로 차단한다. 만료·폐기 시 열린 연결도 끊는다. 클라이언트는 연결 실패 때 세션을 다시 조회한다. 로그인에 성공해도 기존 TCP 연결은 복구되지 않으므로 앱에서 새 연결을 연다. 자동으로 명령을 재실행하지 않는다.
- **목적지**는 기본적으로 공인 주소의 TCP 443과 80만 허용한다. HTTP가 필요한 APT 저장소는 HTTPS 전환을 우선한다. SSH 22는 별도 선택 사항이다. 직접 입력한 IP와 DNS 조회 결과 모두에서 루프백, 사설망, 링크 로컬, 메타데이터 주소 등을 거부하고 검사한 주소로만 연결한다. [WebSocket 인증][ws-security]과 [목적지 검사][dest-security]를 중계 인수 조건으로 둔다.
- **우회 방지**를 위해 Wisp 주소 한 개만 넘긴다. 공식 프록시·공개 대체 서버·`fetchRoutes` 미러를 설정하지 않는다. 인증 또는 중계 실패 시 로컬 작업을 유지하고 연결 상태를 표시한다. 정적 앱은 서비스 워커의 자산 목록만 캐시한다. `/auth/*`와 `/wisp/`는 캐시 및 SPA 경로 처리에서 제외한다.
- **개인정보 경계**는 [SDK 네트워크 동작][network]을 따른다. 중계는 접속 호스트·포트·평문 HTTP를 볼 수 있다. 정상적인 종단 간 TLS의 본문은 읽지 못한다. 목적지·본문·쿠키·터미널 내용은 기본 로그에서 제외한다. 게스트 서비스에 대한 외부 인바운드 연결은 제공하지 않는다.

## 6. 설치, 저장과 복구

### 오프라인 설치

- **설치** 시 버전 목록에 있는 HTML, JS, CSS, 글꼴, Worker, WASM, 터미널·GUI 자산을 Cache Storage에 저장한다. Debian `.erofs` 이미지는 전체 파일을 받아 OPFS에 버전별로 저장한다. 길이와 해시가 모두 일치한 후에만 ‘오프라인 사용 가능’으로 표시한다.
- **부팅** 시 서비스 워커가 제어하는 페이지에서 SDK에 같은 출처의 버전별 이미지 URL을 전달한다. [SDK의 HTTP 디스크][disk]가 요청한 범위만 OPFS의 `File.slice()`로 읽는다. 서비스 워커는 `HEAD`, 전체 `200`, 단일 범위 `206`, 범위 오류 `416`을 처리하고 길이, `Content-Range`와 일관된 강한 `ETag`를 반환한다. 일부 블록만 받은 상태로 오프라인 설치를 완료하지 않는다.

### 데이터 보호

- iPad의 512GB 전체를 웹 앱에 할당할 수 없다. [WebKit 저장소 정책][quota]에 따라 `navigator.storage.estimate()`의 사이트 사용량·한도와 Linux `df -h /data`를 따로 표시한다. `persist()`를 요청해도 보관을 보장하지 않는다. 사이트 데이터 삭제, 앱 제거, 저장 공간 부족에 대비한다.
- 디스크 쓰기 오류는 즉시 표시하고 대용량 설치·복사를 중단한다. 명시적 저장 시 `vm.sync()`의 결과를 확인한다. 종료 시 게스트 `poweroff` 후 `vm.exited`를 기다린 다음 잠금을 해제한다. 백그라운드 전환 시 동기화는 최선의 시도다. 강제 종료 이후 프로세스나 미저장 입력의 복원은 보장하지 않는다.
- **프로젝트 내보내기**를 평소 백업으로 권장한다. **전체 백업**은 쓰기 작업과 Docker를 정리하고 동기화에 성공한 뒤 [`vm.exportDisk(0)`][backup]으로 첫 데이터 디스크를 `.kwsparse.gz`로 저장한다. 이미지 버전도 기록한다. 압축 파일에는 Codex 로그인 정보·SSH 개인 키 등이 포함될 수 있으며 압축 자체는 암호화가 아니다.
- **복원**은 VM을 종료하고 전용 Worker에서 [`importDataDisk`][restore]로 새 이름의 OPFS 디스크를 만든다. 기존 디스크를 보존한 채 호환 이미지로 시험 부팅하고, 사용자가 확인하면 활성 디스크 이름을 바꾼다. 대용량 백업의 메모리 한도는 실기기에서 별도로 측정한다.

## 7. 의존성 관리와 업데이터

**첫 버전부터 업데이트 확인은 자동으로, 설치는 사용자가 선택한 시점에 진행한다.** 개발 환경에서 외부 라이브러리의 새 버전을 추적하고, iPad에는 호환성을 확인한 Padux 릴리스 단위로 배포한다. 터미널만 바뀐 경우 커널과 Debian 이미지는 다시 받지 않는다.

### 구성 요소별 갱신 기준

| 대상 | 갱신 단위와 검증 기준 |
| --- | --- |
| Padux 화면과 터미널 | React, Vite, Tailwind CSS, `@wterm/dom`의 변경을 추적한다. 빌드, 한글 조합, PTY 크기 변경, 분할 화면을 검사한다. |
| Linux 실행 환경 | unkernel SDK·Worker·커널 WASM의 버전을 맞춘다. Debian 이미지와 `wlandr`·`wland/client`의 조합별로 부팅, GUI, 기존 디스크 읽기·쓰기를 검증한다. |
| 게스트에 설치한 도구 | APT 패키지, Docker Engine·컨테이너 이미지, Codex CLI는 별도 관리한다. Padux 설치 과정에서 자동 업그레이드하거나 덮어쓰지 않는다. 8절에 따라 호환성을 확인한다. |
| 개인 Wisp | 클라이언트가 요구하는 프로토콜과 인증 규격의 버전을 기록한다. 서버 배포는 별도로 관리한다. 호환되지 않으면 중계 연결만 중단하고 로컬 작업은 유지한다. |

### 빌드와 배포

1. 외부 패키지의 새 버전을 자동으로 추적한다. [Renovate][renovate]를 도구 후보로 두고 관련 패키지 변경을 묶어 검토한다. 잠금 파일에서 간접 의존성 변경도 비교한다. 보안 수정은 우선 검토하되 호환성 검사를 생략하지 않는다.
2. CI는 잠금 파일을 고정해 재설치하고 알려진 취약점, 타입, 빌드, 부팅, 이전 버전에서의 업그레이드를 검사한다. npm을 선택하면 [`npm ci`][npm-ci]와 [`npm audit`][npm-audit]를 사용한다. 커널·저장 형식·GUI가 바뀌면 대상 iPad에서 해당 경로까지 검증한 뒤 릴리스를 승인한다.
3. 버전별 자산을 먼저 올리고 마지막에 같은 출처의 서명된 `/updates/stable.json`을 게시한다. 목록에는 릴리스 번호, 만료일, 변경 요약, 구성 요소 버전, 지원 디스크 형식, 마이그레이션 필요 여부, 파일별 URL·크기·SHA-256을 넣는다. 기존 버전의 URL은 덮어쓰지 않는다.

### iPad에서 확인·설치·복구

1. **확인** · 온라인으로 앱을 열 때 하루 한 번, 또는 ‘설정 > 업데이트’에서 직접 확인한다. 확인 요청에는 캐시를 사용하지 않는다. 오프라인 모드에서는 요청을 보내지 않는다. 확인 실패가 기존 앱의 부팅을 막지 않는다.
2. **검증** · [서명된 업데이트 목록의 검증 원칙][update-metadata]에 따라 앱에 고정한 공개키로 서명을 확인한다. 서명이 잘못됐거나 만료된 목록, 이미 수락한 최고 번호보다 낮은 원격 목록은 거부한다. 서명용 개인키는 배포 파일에 포함하지 않는다.
3. **준비** · 현재·새 버전, 변경점, 다운로드 크기, 디스크 사본을 포함한 필요 공간, 재시작 여부를 표시한다. 사용자가 선택하면 해시가 다른 파일만 별도 공간에 받는다. 중단 후 검증이 끝난 파일은 재사용한다. 공간 부족이나 해시 불일치가 발생하면 기존 자산과 데이터를 보존하고 설치를 멈춘다.
4. **적용 대기** · VM 실행 중에는 새 버전을 적용하지 않는다. [서비스 워커의 대기 단계][sw-lifecycle]를 강제로 건너뛰거나 탭을 새로 고치지 않는다. 새 서비스 워커도 저장된 활성 버전을 계속 제공한다. 사용자가 ‘저장 후 재시작’을 선택하면 6절의 정상 종료를 완료하고 디스크 잠금을 확보한다. 다른 탭이 사용 중이면 적용을 미룬다.
5. **시험 부팅** · 후보 버전에서 Debian 부팅, PTY 응답, 디스크 쓰기·동기화, GUI 연결을 확인한다. 화면만 바뀌면 시험용 임시 디스크를 버리고 실제 전환 시 기존 작업 디스크를 그대로 연결한다. SDK·커널·기반 이미지·저장 형식이 바뀌면 종료한 데이터 디스크의 사본에만 변환을 적용하고 검증을 통과한 사본을 새 작업 디스크로 쓴다.
6. **전환과 복구** · 부팅에 필요한 파일과 디스크를 다시 확인한 뒤 [IndexedDB 트랜잭션][idb-tx] 하나로 활성 버전과 디스크의 식별자를 함께 바꾼다. 직전 정상 조합과 이에 필요한 파일을 남긴다. 시험 실패나 전환 전 강제 종료 시 다음 실행에서 기존 조합으로 부팅한다. 실패한 버전은 자동 재시도하지 않는다. 설치 후 사용자가 직접 되돌릴 때는 새 작업을 먼저 내보낼 수 있게 하고 새 디스크도 보존한다.

업데이트 화면에 마지막 확인 시각, 구성 요소별 버전, 설치 결과와 실패 단계, ‘다시 시도’와 ‘이전 버전으로 복구’를 제공한다. 설치 기록은 기기에만 저장하고 인증 정보와 작업 파일 경로는 제외한다.

## 8. 첫 버전의 앱 지원 기준

| 도구 | 준비와 실행 | 통과 조건 |
| --- | --- | --- |
| Linux·APT | 일반 사용자 셸에서 `uname -m`, `sudo apt update`, `sudo apt install git foot` 실행 | `aarch64` 확인. 프로젝트 생성, Git 커밋, 재부팅 후 패키지와 파일 유지 |
| GUI | 터미널 옆에 `wland foot` 실행 | Linux GUI 창과 웹 터미널을 동시에 표시. 키 입력, 크기 조정, 포커스, 창 닫기가 독립적으로 작동 |
| Docker | `/data`와 중계 상태를 확인하고 `docker info` 실행. [Debian 설치 스크립트][docker]가 필요한 패키지·`crun`·데몬을 준비 | `docker run --rm hello-world` 성공. ARM64 컨테이너에서 프로젝트 읽기·쓰기와 이름 있는 볼륨의 데이터 유지 확인. 재부팅 후 `docker run --rm --pull=never hello-world` 성공 |
| Codex CLI | [공식 ARM64 Linux 릴리스][codex-release]에서 버전·체크섬을 고정하고 필요한 보조 실행 파일을 포함한다. `codex --version`으로 확인 | 로그인, 대화형 터미널, 시험 저장소의 파일 읽기·수정, 승인 요청과 [샌드박스][sandbox] 동작을 모두 검증 |

**Docker**는 게스트 안에서 실행한다. `docker info`로 데이터 경로가 `/data/distros/debian/docker`인지 확인한다. 임시 메모리 디스크라면 이미지 설치를 중단하고 복구 방법을 표시한다. 컨테이너의 공개 포트를 iPad Safari의 `localhost`에서 곧바로 열 수 있다고 가정하지 않는다.

**Codex**는 게스트에서 실행하는 공식 CLI를 뜻한다. 계정에서 허용하면 [`codex login --device-auth`][auth]를 사용한다. 게스트와 Safari의 루프백 주소가 다르므로 브라우저의 로컬 콜백에 의존하지 않는다. 개인 Wisp 로그인과 OpenAI 인증은 독립적이다. 모델 요청에 포함된 코드와 입력은 OpenAI로 전송될 수 있다. 샌드박스가 작동하지 않으면 해당 시험을 실패로 기록하고 보호 기능을 임의로 끄지 않는다.

## 9. 구현 순서와 iPad 검증

**로컬 사전 확인** · 부팅 예제는 2절의 SDK 타입으로 TypeScript 검사를 통과했다. Node.js 26.15.1에서 같은 SDK의 Worker와 기본 Linux 셸을 실행하고 메모리에 만든 `File`을 연결했다. `/mnt/ipad/프로젝트/테스트.txt` 읽기, 원본 쓰기 거부, 별도 사본 수정, 마운트 해제를 확인했다. 실제 ‘파일’ 앱, OPFS, Debian, Docker, Codex는 이 시험에 포함되지 않았다.

다음 표는 iPad에서 진행할 구현 순서와 실기기 통과 조건이다.

| 순서 | 먼저 구현할 부분 | 다음 단계로 넘어갈 기준 |
| --- | --- | --- |
| 1 | 부팅, PTY 한 개, OPFS, GUI 연결 준비 | 홈 화면 앱에서 Debian 셸이 열리고 `wlandr` 버전을 확인할 수 있다. 동시 실행으로 디스크가 중복 연결되지 않는다. 재부팅 후 파일이 남는다. |
| 2 | iPad 폴더 연결, 작업 사본, 내보내기 | 로컬·iCloud·SSD별 지원 범위를 기록한다. 한글 경로, 중복 이름, 큰 파일, SSD 분리, 저장 취소 후에도 원본이 그대로다. |
| 3 | 개인 Wisp 인증과 앱 검증 | 미인증·잘못된 출처·만료된 세션은 차단된다. 정상 세션에서 8절의 시험을 통과하고 중계 장애 시 공개 서버로 접속하지 않는다. |
| 4 | 전체 화면·분할과 입력 | 왼쪽 Codex와 오른쪽 Docker 작업을 함께 유지한다. 회전, 소프트웨어 키보드, 외장 키보드, 한글 입력, 앱 전환 후 포커스를 확인한다. |
| 5 | 오프라인 설치와 복구 | 비행기 모드에서 앱을 완전히 닫고 다시 열어 저장된 프로젝트를 편집한다. 강제 종료와 새 디스크 복원까지 시험한다. |
| 6 | 의존성 갱신과 업데이터 | 터미널 변경 시 Debian을 다시 받지 않는다. 잘못된 서명·해시, 다운로드 중단, 공간 부족, 동시 실행, 변환 실패, 전환 직전 강제 종료를 각각 재현한다. 기존 프로젝트와 Docker 볼륨이 유지되고 정상 업데이트와 수동 복구가 모두 가능해야 한다. |

판정 기록에는 iPadOS 빌드, Safari 탭 또는 홈 화면 실행 여부, SDK·이미지 버전, 실제 CPU·메모리 설정, 저장공간 사용량과 실패한 단계를 남긴다. Docker와 Codex의 동시 실행 가능 여부는 이 시험으로 결정한다.

[sdk]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/docs/1.sdk/0.index.md
[options]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/docs/1.sdk/16.options.md
[wterm]: https://github.com/vercel-labs/wterm
[programs]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/docs/1.sdk/2.programs.md
[wayland]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/docs/1.sdk/13.wayland.md
[disk]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/docs/1.sdk/6.disks.md
[folder]: https://developer.mozilla.org/en-US/docs/Web/API/HTMLInputElement/webkitdirectory
[mounts]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/docs/1.sdk/7.mounts.md
[share]: https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share
[wisp-client]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/js/core/net-wisp.ts
[wisp-server]: https://github.com/MercuryWorkshop/wisp-js
[wisp]: https://github.com/MercuryWorkshop/wisp-protocol
[docker]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/guest/distro/debian/rootfs/usr/local/bin/docker
[cli]: https://developers.openai.com/codex/cli/
[release]: https://github.com/pithings/unkernel/releases/tag/v0.3.0-261211-8c60aa6
[versions]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/web/package.json
[opfs]: https://webkit.org/blog/12257/the-file-system-access-api-with-origin-private-file-system/
[ssd]: https://support.apple.com/ko-kr/guide/ipad/ipad75b7b23f/ipados
[dir-support]: https://caniuse.com/input-file-directory
[picker]: https://caniuse.com/native-filesystem-api
[fs]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/js/core/fs.ts
[jspi]: https://webkit.org/blog/17967/news-from-wwdc26-webkit-in-safari-27-beta/
[worker]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/docs/1.sdk/15.worker.md
[headers]: https://developer.mozilla.org/en-US/docs/Web/API/WebSocket/WebSocket
[ws-security]: https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html
[dest-security]: https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html
[network]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/docs/1.sdk/4.network.md
[quota]: https://webkit.org/blog/14403/updates-to-storage-policy/
[renovate]: https://docs.renovatebot.com/configuration-options/#groupname
[npm-ci]: https://docs.npmjs.com/cli/v11/commands/npm-ci/
[npm-audit]: https://docs.npmjs.com/cli/v11/commands/npm-audit/
[update-metadata]: https://theupdateframework.io/docs/metadata/
[sw-lifecycle]: https://web.dev/articles/service-worker-lifecycle
[idb-tx]: https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction
[backup]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/web/src/boot.ts#L548-L564
[restore]: https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/js/web/disk.ts#L644
[codex-release]: https://github.com/openai/codex/releases/tag/rust-v0.180.0
[sandbox]: https://developers.openai.com/codex/agent-approvals-security/
[auth]: https://developers.openai.com/codex/auth/
