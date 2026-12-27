# Padux

Padux는 iPad에서 리눅스를 구동하기 위해 시작된 프로젝트입니다.  
[unkernel](https://github.com/pithings/unkernel)을 이용해 **브라우저에서 ARM64 Linux를 실행**합니다.

![Debian 분할 화면. 왼쪽 터미널에서 셸 스크립트로 커널과 CPU를 확인하고 오른쪽에서 htop을 실행한 모습](docs/workspace.png)

- 터미널 화면을 분할하거나 [웹 미리보기](docs/web-preview.png) 가능
- 로컬 기기 파일을 읽기 전용으로 연결하고 Linux에서 [작업 사본](docs/files.png)을 편집한 뒤 내보내기 가능
- Debian 또는 Alpine 지원, 실시간 [CPU·RAM·디스크 사용량](docs/usage.png)을 확인 가능

## 설치

iPad에서는 **iPadOS 27 이상과 Safari 27 이상**을 사용합니다.  
다른 운영체제와 브라우저는 [호환성 문서](docs/compatibility.md)를 참고합니다.

[서버를 실행](#padux-서버)하고 [HTTPS를 연결](docs/relay.md#https-연결)합니다.

| 배포판 | 첫 다운로드 | 추천 용도 |
| --- | ---: | --- |
| Debian | 약 92 MiB | APT, Docker, Wayland |
| Alpine | 약 21 MiB | 가벼운 셸과 스크립트 |

1. 브라우저에서 Padux의 HTTPS 주소를 엽니다.
2. iPad에서 홈 화면 앱으로 사용하려면 배포판 설치 전에 Safari의 **공유 > 홈 화면에 추가**를 누르고 새 아이콘으로 Padux를 엽니다. Safari 탭과 홈 화면 앱은 [저장 공간이 다를 수 있습니다](docs/guide.md#문제가-생겼을-때).
3. [설치 화면](docs/setup.png)에서 배포판을 고르고 **오프라인**을 선택한 뒤 **설치하고 시작**을 누릅니다.

터미널에 `~/Projects`가 보이면 설치 완료입니다.  
**오프라인**을 선택해도 첫 설치와 배포판 추가 시에는 Padux 서버에 연결해 파일을 받아야 합니다.  
Linux에서 패키지를 받거나 Git 원격 저장소 등 네트워크를 사용하려면 [개인 중계로 온라인 부팅](docs/guide.md#개인-중계와-도구)을 설정합니다.

작업을 마치면 열린 파일을 저장한 뒤 전원 메뉴에서 **저장 후 종료**를 합니다.  
브라우저 데이터를 지우거나 앱을 삭제하면 디스크도 사라질 수 있으니 [중요한 파일은 따로 백업](docs/guide.md#디스크와-복구)합니다.

## Padux 서버

[Node.js 24.20 이상](docs/development.md#padux-개발과-배포)과 npm이 필요합니다.  
운영용 서버라면 첫 실행 전에 [서명키 설정](docs/development.md#빌드와-배포)을 확인합니다.

[GitHub Releases](https://github.com/movingwoo/padux/releases)에서 운영체제에 맞는 파일을 받아 압축을 풉니다.  
압축을 푼 `padux` 폴더로 이동해 다음 명령을 순서대로 실행합니다.

```sh
./install.sh
./start.sh
./status.sh
```

첫 설치 시 [개인 중계 비밀번호](docs/relay.md#중계-로그인)를 입력해야 합니다.  

설치가 끝나면 `./start.sh`로 HTTP 서버와 개인 중계를 백그라운드에서 시작하고 `./stop.sh`로 중지합니다.  
자동으로 시작하려면 [사용자 서비스 등록](docs/development.md#사용자-서비스-등록)을 확인하여 서비스에 등록할 수 있습니다.

같은 컴퓨터에서는 [http://127.0.0.1:8484/](http://127.0.0.1:8484/)에서 오프라인 모드로 설치해 볼 수 있습니다.  
[포트 변경](docs/development.md#서버-포트)은 설치 폴더의 `padux.config.json`에서 변경합니다.  
다른 기기에서 접속하거나 개인 중계에 로그인할 때는 [HTTPS 주소](docs/relay.md#https-연결)를 사용합니다.

[사용법과 백업](docs/guide.md) · [개발과 배포](docs/development.md) · [검증 기록](docs/verification.md) · [변경 이력](CHANGELOG.md)

## 라이선스

Padux 코드와 문서는 [MIT 라이선스](LICENSE)를 따릅니다.  
외부 라이브러리, 글꼴, 커널, 배포판 이미지에는 [각 구성 요소의 라이선스](docs/license-review.md)가 적용됩니다.
