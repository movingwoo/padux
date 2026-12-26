# Padux 변경 이력

## Unreleased

- 처음 설치할 때 개인 중계 비밀번호를 직접 설정합니다. 한글과 특수문자를 사용할 수 있으며 기존 비밀번호는 첫 실행 시 Argon2id 해시로 변환합니다. 서버를 중지한 뒤 `./install.sh --password`로 변경할 수 있습니다.
- 서버 기본 포트를 8080에서 8484로 변경했습니다. 설치 폴더의 `padux.config.json`에서 포트를 변경하거나 8080으로 유지할 수 있습니다.
- `./install.sh`는 설치만 합니다. `./start.sh`, `./stop.sh`, `./status.sh`로 서버를 시작하고 중지하거나 실행 상태를 확인할 수 있습니다.
- `./install.sh --service`를 선택하면 Linux의 systemd 또는 macOS의 launchd에 사용자 서비스를 등록합니다. `./install.sh --unregister`로 등록을 해제할 수 있습니다.

## v0.1.0 — 최초 릴리스

Padux는 iPad 브라우저에서 ARM64 Linux를 실행합니다.
