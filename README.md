# Padux

Padux는 **iPad의 브라우저에서 ARM64 Linux를 실행하는 웹 앱**입니다.  

![Padux의 Debian 분할 화면. 왼쪽 터미널에서 셸 스크립트를 실행하고 오른쪽에서 htop으로 프로세스를 확인하는 모습](docs/workspace.png)

- **분할 터미널**을 열면 한쪽에서 셸 스크립트를 실행하면서 다른 쪽에서 `htop`으로 자원 사용량을 확인할 수 있습니다.
- **iPad 파일**을 읽기 전용으로 연결하고 Linux에서 사본을 편집한 뒤 다시 내보낼 수 있습니다.
- **Debian과 Alpine**을 함께 설치해 번갈아 쓸 수 있습니다. 배포판마다 별도 디스크를 사용하며 CPU, RAM, 디스크 용량도 따로 설정합니다.

[배포판 선택 화면](docs/setup.png) · [실시간 자원 사용량](docs/usage.png) · [좁은 화면](docs/compact.png)

## 구동 방식

Padux는 [unkernel](https://github.com/pithings/unkernel#-how-it-works)을 사용해 iPad 안에서 Linux를 부팅합니다.  
WebAssembly로 컴파일된 Linux 커널은 브라우저의 별도 작업 스레드(Web Worker)에서 동작합니다.  
`htop` 같은 ARM64 프로그램은 unkernel에 내장된 에뮬레이터가 실행합니다.

Debian과 Alpine의 기본 이미지는 읽기 전용입니다.  
설치한 패키지와 작업 파일은 브라우저 저장소에 있는 배포판별 가상 디스크에 기록합니다.

## iPad에 처음 설치하기

Padux가 배포된 HTTPS 주소가 필요합니다.  
직접 호스팅하려면 [서버에서 `./install.sh`를 실행](docs/development.md#http-서버-실행)하고 HTTPS 주소를 연결하세요.
배포 전에도 [컴퓨터에서 먼저 실행](#컴퓨터에서-먼저-실행하기)해 볼 수 있습니다.

| 배포판 | 첫 설치 | 추천 용도 |
| --- | ---: | --- |
| **Debian** | 약 92 MiB | APT 기반 개발 환경, Docker, Wayland 앱 |
| **Alpine** | 약 21 MiB | 가벼운 셸, 파일 관리, 스크립트 실행 |

1. 인터넷에 연결하고 Safari에서 Padux의 HTTPS 주소를 엽니다.
2. **공유 > 홈 화면에 추가**를 누른 뒤 **홈 화면의 Padux 아이콘**으로 다시 엽니다. Safari 탭과 홈 화면 앱의 저장 공간이 다를 수 있습니다.
3. 배포판을 고릅니다. 처음에는 기본값인 CPU 2개, RAM 1.5 GiB, 디스크 4 GiB로 시작해 보세요.
4. **오프라인**을 선택하고 **설치하고 시작**을 누릅니다. 터미널에 `~/Projects`가 보이면 설치가 끝납니다.

**오프라인**을 선택해도 첫 설치에는 배포판을 내려받기 위해 인터넷 연결이 필요합니다.  
`./install.sh`로 설치하면 Linux의 인터넷 연결을 담당하는 [Wisp 개인 중계](docs/relay.md)도 함께 실행됩니다.
패키지를 받거나 Git·Codex를 사용하려면 [온라인으로 부팅](docs/guide.md#개인-중계와-도구)하세요.

작업을 마치면 전원 메뉴에서 **저장 후 종료**를 누르세요.  
다음에는 **시작하기**로 열 수 있습니다.  
사이트 데이터를 지우면 작업 파일도 사라질 수 있으니 중요한 프로젝트는 [별도로 백업](docs/guide.md#디스크와-복구)하세요.

## 컴퓨터에서 먼저 실행하기

서버에 Node.js 26과 npm을 준비합니다. [GitHub Releases](https://github.com/movingwoo/padux/releases)에서
macOS는 `padux-macos.zip`, Linux는 `padux-linux.tar.gz`를 받아 압축을 풉니다.
압축을 푼 `padux` 폴더 또는 저장소를 내려받은 폴더에서 실행합니다.

```sh
./install.sh
```

첫 빌드에서는 Debian과 Alpine 이미지를 모두 내려받습니다.  
같은 컴퓨터의 브라우저에서 [http://127.0.0.1:8080](http://127.0.0.1:8080/)을 열고 위 3단계부터 진행하세요.
서버를 종료하려면 터미널에서 `Ctrl+C`를 누르세요.

[사용법과 백업](docs/guide.md) · [개발과 배포](docs/development.md) · [검증 기록](docs/verification.md) · [변경 이력](CHANGELOG.md)

## 라이선스

Padux 자체 코드와 문서는 [MIT 라이선스](LICENSE)를 따릅니다.  
외부 라이브러리, 글꼴, 커널, 배포판 이미지에는 [각 구성 요소의 라이선스](docs/license-review.md)가 적용됩니다.
