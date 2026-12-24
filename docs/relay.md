# 개인 중계 연결 규격 v1

[설계서 5절](DESIGN.md)의 앱과 서버 사이 계약입니다. [브라우저 연결 코드](../src/core/auth.ts)와 [Node 인수 시험용 어댑터](../relay/contract.ts)가 같은 규격을 사용합니다. 운영 도메인, 호스팅, 로그인 제공자는 아직 정하지 않았습니다. 로컬 미리보기는 정적 파일만 제공합니다.

## 호스트 구성

하나의 HTTPS 출처에서 앱을 열고 같은 호스트의 서버로 인증 경로와 WebSocket 업그레이드를 전달합니다. 앱은 현재 호스트의 `wss://<호스트>/wisp/` 한 곳만 사용합니다. 서비스 워커와 정적 서버의 대체 응답에서 아래 경로를 제외합니다. 인증 응답은 모두 `Cache-Control: no-store`입니다.

| 경로 | 요청과 정상 응답 | 실패 처리 |
| --- | --- | --- |
| `GET /auth/login` | 대화형 로그인 후 소유자 확인, 새 세션 쿠키 발급, `303`으로 `/` 복귀 | 신원 확인 실패 `401`, 다른 계정 `403` |
| `GET /auth/session` | `200 application/json`, `expiresAt`은 Unix 시각 밀리초, `csrf`는 세션별 임의 문자열 | 세션 없음·만료 `401`, 허용되지 않은 계정 `403` |
| `GET /wisp/` | WebSocket 요청의 정확한 Origin과 세션 확인 후 `101`, [Wisp v1](https://github.com/MercuryWorkshop/wisp-protocol) 바이너리 프레임 | 세션 없음 `401`, Origin 누락·불일치 `403`, 세션당 소켓 한도 초과 `429` |
| `POST /auth/logout` | 같은 Origin과 `X-CSRF-Token` 확인, 서버 세션 폐기, 소켓 종료와 쿠키 삭제 후 `204` | 세션 없음 `401`, Origin 또는 CSRF 값 오류 `403` |

쿠키 이름은 `__Host-padux`이며 `Secure; HttpOnly; SameSite=Lax; Path=/`를 지정합니다. Domain 속성은 생략합니다. 세션 식별자는 응답 본문, URL, 번들, 브라우저 스토리지에 복사하지 않습니다. 로그인과 OpenAI 계정 인증은 독립적입니다.

## 인수 시험용 어댑터

[Padux 어댑터 소스](../relay/contract.ts)에는 [MIT 라이선스](../LICENSE)를 적용합니다. npm으로 설치하는 `@mercuryworkshop/wisp-js`는 LGPL-3.0-or-later를 따릅니다. [중계 의존성](license-review.md#개인-중계)은 웹 앱 빌드에 포함되지 않습니다.

- `contract({origin, owner, identify, ttlMs})`에 경로나 끝 슬래시가 없는 HTTPS 출처, 소유자의 고정 식별자, 서버 측 로그인 검증 함수를 전달합니다. `identify(req, res)`는 제공자의 로그인 흐름을 시작하면서 응답을 끝내거나 검증된 식별자를 반환합니다. 제공자에 맞게 발급자, 요청 상태, 대상 서비스와 서명을 확인하세요. 요청자가 보낸 임의의 사용자 이름을 식별자로 쓰면 안 됩니다.
- HTTP 인증 경로에 `handle`, 업그레이드 이벤트에 `upgrade`, 서버 종료 시 `close`를 연결합니다. 어댑터는 세션을 단일 프로세스 메모리에 보관합니다. 기본 수명은 1시간이며 세션당 최대 4개 소켓을 허용합니다. 운영 환경의 TLS, 로그인 제공자 연동, 접속량 제한, 장애 복구는 배포처에서 준비해야 합니다.
- 공인 주소로 향하는 TCP 443과 80만 허용합니다. IP 직접 입력과 DNS 결과의 모든 주소를 확인하고, 허용된 주소 하나로 연결합니다. 사설망, 루프백, 링크 로컬, 메타데이터 주소, 혼합 DNS 응답, UDP와 SSH는 거부합니다. 게스트의 수신 포트를 외부에 노출하지 않습니다.
- 중계에서 접속 대상과 평문 HTTP 내용을 볼 수 있습니다. 기본 로그에서 목적지, 쿠키, 본문, 터미널 입출력을 제외하며 앞단 프록시도 같은 방식으로 설정합니다. 운영 점검에는 OWASP의 [WebSocket 지침](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html)과 [목적지 검사 지침](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)을 참고하세요.
- 만료나 로그아웃 시 기존 연결을 종료합니다. 다시 로그인해도 끊긴 TCP 연결은 새로 열어야 합니다. 작업을 저장한 뒤 온라인으로 다시 시작하고 실패한 명령의 결과를 먼저 확인하세요. 앱은 명령을 자동 재실행하지 않습니다.

## 검증

`node --test tests/relay.test.ts`가 루프백에서 신원 판정, 쿠키 속성, Origin, 만료, 로그아웃, CSRF, 연결 종료와 목적지 차단을 확인합니다. [시험 코드](../tests/relay.test.ts)의 가상 신원 제공자는 테스트 전용입니다. `npm run test:live`는 별도의 일회용 로컬 중계를 사용해 실제 Debian 게스트에서 외부 패키지를 받습니다. 두 시험 모두 운영 로그인 제공자나 운영 세션이 필요하지 않습니다.
