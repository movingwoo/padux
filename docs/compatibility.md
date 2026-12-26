# Padux 호환성

## 운영체제와 브라우저

최소 버전은 [unkernel의 브라우저 호환성 표](https://github.com/pithings/unkernel/blob/v0.3.0-261211-8c60aa6/README.md?plain=1#L201-L206)를 따릅니다. 마지막 열에는 Padux에서 [Debian과 Alpine을 모두 부팅해 본 환경](verification.md#결과-요약)을 표시했습니다.

| 운영체제 | 브라우저 최소 버전 | 부팅 확인 |
| --- | --- | --- |
| iPadOS 27+ | Safari 27 | [시뮬레이터](verification.md#ipad-시뮬레이터) |
| Windows, Linux | Chrome 137, Edge 137, Firefox 153 | 미검증 |
| macOS | Safari 27, Chrome 137, Edge 137, Firefox 153 | [Chrome, Firefox](verification.md#브라우저별-부팅-시험) |
| Android | Chrome 137, Edge 137 | 미검증 |
| iOS 27+ | Safari 27 | 미검증 |

PC에서는 사이트 데이터 저장을 허용한 일반 창에서 Padux의 HTTPS 주소를 열고 [설치할 배포판을 선택](../README.md#설치)하세요. Node.js와 npm은 [서버를 직접 실행](../README.md#padux-서버)할 때만 필요합니다.

## 기기 사양과 저장 공간

ARM64 CPU가 없는 기기에서도 실행할 수 있습니다. 기기의 최소 CPU·RAM 사양은 아직 확인하지 않았습니다.

[Linux 기본 할당량](guide.md#cpu-ram과-디스크)은 가상 CPU 2개, RAM 1.5 GiB, 디스크 4 GiB입니다. 실제 저장 공간 사용량은 데이터를 쓸 때 늘어나며, 기기의 여유 공간과 브라우저의 사이트별 저장 한도에 따라 달라집니다.

## 브라우저에서 필요한 기능

Linux를 실행하려면 WebAssembly JSPI가 필요합니다. [Chrome 137](https://developer.chrome.com/release-notes/137), [Firefox 153](https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases/153), [Safari 27](https://webkit.org/blog/18325/webkit-features-for-safari-27-0/)부터 이 기능을 지원합니다. Padux는 설치 전에 [브라우저 저장소, 서비스 워커, 교차 출처 격리 등](../src/guest/linux.ts)도 확인합니다.
