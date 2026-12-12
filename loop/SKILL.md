---
name: project-loop
description: Codex와 Claude Code의 프로젝트별 작업 시간·토큰 기록과 완료 알림을 설치하거나, 보고서를 조회하고 사용자가 제공한 검토 시간을 저장한다.
---

이 파일이 있는 폴더에 실행 코드와 기본 완료음이 함께 있다. 호스트가 제공한 이 스킬의 실제 경로에서 스크립트를 찾고, 대상 프로젝트의 절대 경로를 `--project`로 전달한다. 실행 코드의 위치와 기록 저장 위치가 다를 수 있다.

설치를 요청받으면 다음 명령의 경로와 에이전트를 실제 값으로 바꿔 실행한다. `--agent`는 `codex`, `claude`, `both`를 받는다. 기본값은 `codex`이며 두 도구를 요청하면 `both`를 사용한다.

```sh
node "<skill-directory>/install.cjs" --project "<project-directory>" --agent both
```

프로젝트에 훅과 자체 실행 파일을 포함한 스킬을 설치한다. Codex의 프로젝트 신뢰와 `/hooks` 승인은 사용자가 진행해야 한다. Claude Code는 작업공간을 신뢰한 뒤 새 세션에서 `/hooks`로 설치된 명령을 확인한다. 스킬을 호출한 것만으로 모든 요청이 자동 기록되는 것은 아니며 프로젝트 초기 설정과 훅 승인이 필요하다.

보고서 조회와 검토 시간 기록에도 같은 대상 프로젝트를 지정한다.

```sh
node "<skill-directory>/main.cjs" report --project "<project-directory>"
node "<skill-directory>/main.cjs" review <task-id> <minutes> --project "<project-directory>"
```

보고서는 프로젝트 최상위의 `Project_report.html`, 기록은 `loop-data.sqlite`이다. 보고서의 작업 번호와 사용자가 제공한 분 값으로 검토 시간을 저장한다. 준비·검토 시간은 추정하지 않는다. 기존 기록의 번호는 에이전트가 달라도 프로젝트 안에서 공유한다.

기본 완료음은 이 스킬 폴더의 `Sound/Everything_Aligned.mp3`이다. 개인 설정은 대상 프로젝트의 `.project-loop/settings.local.json`에 저장한다. `notification.soundPath`가 `null`이면 기본 MP3, `"system"`이면 Windows 기본음, 절대 경로이면 해당 음원을 사용한다.

로컬 Windows, Node.js 24 이상, Windows PowerShell 5.1을 사용한다. Claude Code의 중단 훅은 2.1.335 이상을 대상으로 한다. Claude 토큰은 로컬 대화 기록의 assistant 메시지별 사용량을 중복 제거해 집계한다. 캐시 읽기·생성도 입력에 포함한다. 대화 기록이 늦게 쓰이면 다음 훅이나 `report` 명령에서 재수집한다. 토큰이 없으면 미제공으로 표시하며 추정하지 않는다. 이 대화 기록 형식은 Claude 버전별 확인이 필요하다.

사용자용 설치·승인·문제 해결 안내는 함께 있는 [Manual.html](Manual.html)을 참고한다.
