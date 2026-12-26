# Padux 라이선스와 서드파티 고지

Padux에서 직접 작성한 웹 앱, [중계 어댑터](../relay/contract.ts), 빌드 스크립트, 테스트와 문서에는 [MIT 라이선스](../LICENSE)를 적용합니다. 소프트웨어의 복사본이나 상당 부분을 재배포할 때는 저작권 표시와 허가 문구를 포함하세요. [MIT 원문](https://opensource.org/license/mit)에 따라 상업적 이용과 수정도 허용됩니다.

외부 코드, 아이콘, 글꼴, 이미지와 화면 캡처에 표시된 제3자 자료에는 각 권리자의 조건이 적용됩니다. 이 문서는 [v0.1.0](../CHANGELOG.md)의 [Linux 구성 요소](../scripts/pins.json)와 [npm 잠금 파일](../package-lock.json)을 기준으로 합니다.

| 확인 대상 | 확인할 곳 |
| --- | --- |
| macOS·Linux 설치 파일 | [소스와 포함 파일](#소스-저장소와-개인-사용), [개인 중계 의존성](#개인-중계) |
| 브라우저로 전달되는 앱 | [빌드별 `licenses.txt`](#웹-앱-고지-파일) |
| Linux 기본 이미지 | [패키지 목록](guest-packages.csv), [조사 범위와 누락 항목](#커널과-배포판-이미지) |
| 다른 사람에게 제공하는 빌드 | [추가 고지와 대응 소스](#다른-사람에게-빌드를-제공할-경우) |

## 소스 저장소와 개인 사용

- [GitHub Releases](development.md#github-releases)의 `padux-macos.zip`과 `padux-linux.tar.gz`에는 설치 스크립트, 소스, npm 잠금 파일, 문서와 MIT 라이선스가 들어 있습니다. `node_modules/`, `.cache/`, `.local/`, `dist/`, `bundle/`은 제외합니다.
- `npm ci`가 커널을 포함한 npm 패키지를 설치합니다. [빌드 스크립트](../scripts/assets.mjs)는 [unkernel 릴리스](https://github.com/pithings/unkernel/releases/tag/v0.3.0-261211-8c60aa6)에서 Debian과 Alpine 이미지를 받아 커널과 두 이미지의 해시를 검사합니다. 설치 기기는 선택한 배포판의 이미지만 받습니다.
- 본인만 사용하는 VPN 내부 서버에서 본인 기기로 실행하는 것만으로 GPL 대응 소스를 일반에 공개할 의무가 생기지는 않습니다. [GPLv2 §0](https://opensource.org/license/gpl-2.0)과 [GPLv3 §2](https://opensource.org/license/gpl-3-0)를 참고하세요.

## 개인 중계

앱과 중계 어댑터의 소스를 같은 저장소에 둡니다. [어댑터](../relay/contract.ts)는 npm으로 설치한 `@mercuryworkshop/wisp-js` 0.5.4(LGPL-3.0-or-later), `ws` 8.23.4(MIT), `ipaddr.js` 2.5.0(MIT)를 사용합니다. 이 세 패키지는 브라우저에 제공하는 빌드에서 제외됩니다. 라이브러리를 포함한 서버 프로그램을 배포한다면 [LGPLv3 §4](https://opensource.org/license/lgpl-3-0)의 사용 고지, GPL·LGPL 전문 제공과 라이브러리 교체 조건을 확인하세요.

## 웹 앱 고지 파일

`npm run build`가 `dist/licenses.txt`를 만듭니다. [고지 생성 코드](../scripts/licenses.mjs)는 Padux의 MIT 전문, Vite가 확인한 JavaScript 패키지의 라이선스, 스타일·글꼴과 일부 내장 코드의 별도 고지를 모읍니다. [릴리스 생성 코드](../scripts/release.mjs)는 이 파일의 크기와 SHA-256을 서명 목록에 포함합니다.

- `npm run stage` 실행 후 `bundle/licenses.txt`에서 최신 빌드의 고지를 확인할 수 있습니다.
- 웹 서버에서 최신 고지는 `/licenses.txt`, 설치한 빌드의 고지는 `/releases/<빌드 번호>/licenses.txt`로 엽니다. 예를 들어 **설정 > 업데이트**에 `Padux v0.1.0 #4`가 표시되면 `/releases/4/licenses.txt`를 사용합니다. 설치 후 빌드별 경로는 오프라인에서도 열립니다.
- 패키지를 교체할 때는 Vite가 수집하지 않는 Worker 전용 모듈, WASM 내부 코드, 글꼴, 스타일 및 추가 고지 파일도 확인하세요.

| 구성 요소 | 라이선스와 고지 |
| --- | --- |
| React, React DOM, Scheduler, Vite 모듈 로더, Tailwind CSS, hash-wasm | [MIT](https://opensource.org/license/mit) 전문을 포함합니다. hash-wasm이 사용하는 `src/sha256.c`의 고지도 함께 포함합니다. |
| Lucide React, JetBrains Mono | 아이콘의 [ISC](https://opensource.org/license/isc)와 Feather 유래 아이콘의 MIT 고지, 글꼴의 저작권 표시와 [OFL 1.1](https://openfontlicense.org/open-font-license-official-text/)을 포함합니다. |
| @wterm/dom, @wterm/core | 인라인 WASM을 포함한 두 패키지의 [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) 전문을 제공합니다. 버전 변경 시 §4에 해당하는 NOTICE와 수정 고지가 있는지 확인하세요. |
| unkernel | JavaScript SDK의 MIT 전문, GPLv2 전문과 [상위 프로젝트 고지](https://raw.githubusercontent.com/pithings/unkernel/v0.3.0-261211-8c60aa6/THIRD-PARTY.md)를 포함합니다. Linux 커널은 GPL-2.0-only, `virgl.mjs`·`virgl.wasm`·`kwvk-naga.wasm`은 GPL-2.0-or-later를 따릅니다. 내부 구성 요소는 개별 고지를 참고하세요. |
| wland | [상위 프로젝트 라이선스](https://raw.githubusercontent.com/pithings/wland/v0.1.0-261208-e72f4c9/LICENSE)에 따라 JavaScript에는 MIT, `wland.wasm`과 Debian 이미지의 `wlandr`에는 MPL-2.0이 적용됩니다. 두 라이선스 전문을 포함합니다. |

## 커널과 배포판 이미지

[게스트 패키지 목록](guest-packages.csv)은 2026-12-24에 두 이미지를 각각 네트워크 없이 새 디스크에서 부팅해 조사한 기록입니다. 커널에 내장된 [busybox-static 1.37.0-r32](https://raw.githubusercontent.com/pithings/unkernel/v0.3.0-261211-8c60aa6/guest/base/pins.sh)와 Alpine 이미지의 BusyBox 1.37.0-r31은 서로 다른 빌드입니다.

- Debian 13.7의 151개 패키지는 `dpkg-query`와 `/usr/share/doc/*/copyright`에서 조사했습니다. CSV의 `license_labels`에는 값이 있는 `License:` 행을 모았습니다. 22개 패키지는 이 형식의 표기가 없어 본문 확인이 필요합니다.
- Alpine 3.24.4의 18개 패키지는 `/lib/apk/db/installed`에서 조사했습니다. 패키지 메타데이터만으로 모든 개별 파일의 허가 조건을 판정할 수 없습니다.
- 패키지 관리자 밖에서 추가된 파일은 CSV에서 빠집니다. 두 이미지의 `/usr/share/licenses/unkernel`에 [별도 고지](https://raw.githubusercontent.com/pithings/unkernel/v0.3.0-261211-8c60aa6/guest/base/rootfs/usr/share/licenses/unkernel)가 있습니다. [Debian 이미지 구성](https://raw.githubusercontent.com/pithings/unkernel/v0.3.0-261211-8c60aa6/guest/distro/debian/pins.sh)에는 `wlandr`와 Fedora의 `xwayland-satellite` 0.8.3-1.fc43도 포함됩니다.

## 다른 사람에게 빌드를 제공할 경우

PWA 설치 주소를 공유하면 브라우저로 실행 파일이 전송됩니다. 현재 `licenses.txt`는 게스트 패키지별 전체 고지와 대응 소스를 포함하지 않습니다. 빌드를 다른 사람에게 제공하기 전에는 다음 항목을 별도로 검토하세요.

1. 커널, BusyBox, 그래픽 모듈, 배포판별 패키지와 추가 도구에 필요한 고지 및 정확히 대응하는 소스를 확보합니다. [Linux 7.3.8과 패치](https://github.com/pithings/unkernel/tree/v0.3.0-261211-8c60aa6/kernel), 빌드 설정과 스크립트도 확인합니다. [도구 설치 코드](../src/guest/programs.ts)로 받는 Git, Foot, Docker 엔진, Codex CLI를 사전 설치해 제공하면 검토 범위에 추가합니다.
2. GPLv2 바이너리의 온라인 배포에는 같은 곳에서 전체 대응 소스를 받을 수 있게 하는 방법이 있습니다. 원본 프로젝트 홈페이지 링크만으로 충족됐다고 단정할 수 없습니다. GPLv3의 경우 별도 서버를 이용할 때의 안내와 소스 가용성 조건도 확인하세요. [GPLv2 §3](https://opensource.org/license/gpl-2.0)과 [GPLv3 §6(d)](https://opensource.org/license/gpl-3-0)를 참고하세요.
3. `wland.wasm`, `wlandr`와 `xwayland-satellite`에는 [MPL-2.0 §§3.1–3.4](https://www.mozilla.org/en-US/MPL/2.0/)에 따라 해당 버전의 소스와 입수 방법을 제공합니다.
