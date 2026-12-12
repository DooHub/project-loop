# Project Loop

Codex와 Claude Code의 작업 시간·입력/출력 토큰·사람의 준비/검토 시간을 프로젝트별로 기록합니다. 응답이 끝나면 기본 MP3와 Windows 확인창으로 알리고 HTML 보고서를 갱신합니다.

로컬 Windows, Node.js 24 이상, Windows PowerShell 5.1을 사용합니다. Claude Code의 중단 기록은 2.1.335 이상을 대상으로 합니다. 외부 npm 패키지가 필요하지 않습니다.

## GitHub에서 스킬로 사용

배포할 스킬은 이 저장소의 **loop 폴더 전체**입니다. 실행 코드·설치기·음원·사용법이 함께 들어 있습니다.

- Codex CLI 또는 VS Code에서 $skill-installer를 호출해 이 저장소의 loop 경로를 project-loop 이름으로 설치하도록 요청합니다. 사용자 스킬은 기본적으로 %USERPROFILE%\.codex\skills\project-loop에 저장됩니다.
- Claude Code에서는 GitHub에서 받은 loop 폴더 전체를 %USERPROFILE%\.claude\skills\project-loop에 배치합니다. 그 폴더 바로 아래에 SKILL.md가 있어야 합니다.

Codex에서는 $project-loop, Claude Code에서는 /project-loop를 호출하고 현재 프로젝트에 기록을 설치하도록 요청합니다. 프로젝트 초기 설정과 훅 승인을 마치면 매 요청을 자동 기록합니다. 사용자 수준 스킬과 프로젝트 수준 스킬을 모두 설치하면 선택 목록에 같은 이름이 두 번 보일 수 있습니다.

## 프로젝트 초기 설정

저장소에서 받은 loop 폴더를 대상 프로젝트에 복사했다면 해당 프로젝트 터미널에서 실행합니다. PowerShell과 CMD 모두 지원합니다.

~~~sh
node --version
node loop/install.cjs --project "." --agent both
~~~

사용자 스킬로 설치했다면 해당 스킬의 install.cjs를 실행합니다. 아래 경로는 실제 경로로 바꿉니다.

~~~sh
node "C:/Tools/project-loop/install.cjs" --project "D:/Projects/MyProject" --agent both
~~~

--agent는 codex, claude, both를 받으며 기본값은 codex입니다. --project를 생략하면 현재 터미널 폴더를 사용합니다. loop 폴더 안에서는 --project ".."를 지정하세요.

설치기는 다음을 준비합니다.

| 도구 | 프로젝트 훅 | 프로젝트 스킬 |
| --- | --- | --- |
| Codex | .codex/hooks.json | .agents/skills/project-loop |
| Claude Code | .claude/settings.local.json | .claude/skills/project-loop |

프로젝트 스킬에는 실행 파일과 MP3도 복사합니다. 원본 다운로드를 옮겨도 프로젝트 훅은 계속 작동합니다. 기존의 다른 훅과 개인 설정을 유지하며 Project Loop 등록을 갱신합니다. 프로젝트를 옮겼다면 새 위치에서 다시 설치하세요.

Codex에서 프로젝트를 신뢰하고 /hooks로 네 훅을 승인하세요. Claude Code에서는 프로젝트를 신뢰하고 새 세션의 /hooks에서 다섯 훅을 확인하세요. VS Code는 창을 다시 로드하고 새 로컬 채팅을 사용하세요. [Codex 훅 문서](https://developers.openai.com/codex/hooks/), [Claude Code 훅 문서](https://code.claude.com/docs/en/hooks)

## 기록과 완료음

첫 기록 프로그램 실행에 프로젝트 최상위의 loop-data.sqlite를 만들고, 훅 처리 후 Project_report.html을 작성합니다. 브라우저에서 보고서를 새로고침하세요. 기존 DB에는 에이전트 구분을 추가하며 기록과 작업 번호를 유지합니다.

기본 완료음은 loop/Sound/Everything_Aligned.mp3입니다. 설치 후에는 프로젝트 스킬에 복사된 음원을 사용합니다. 개인 설정은 .project-loop/settings.local.json에 저장하며 기존 loop/settings.local.json은 최초 설정 때 가져옵니다.

~~~json
{
  "notification": {
    "soundPath": "Sound/Everything_Aligned.mp3"
  }
}
~~~

null도 기본 MP3를 선택합니다. "system"은 Windows 경고음, 절대 경로는 개인 음원입니다. 상대 경로는 실행 중인 스킬 폴더 기준입니다. 재생 실패 시 Windows 경고음으로 대체합니다.

## 수동 명령과 테스트

~~~sh
node loop/main.cjs report --project "."
node loop/main.cjs review 1 4 --project "."
node loop/test.cjs
~~~

첫 명령은 보고서를 갱신하고 두 번째 명령은 1번 작업에 검토 4분을 저장합니다. 별도 위치의 스킬을 사용하면 loop/main.cjs 대신 그 스킬의 main.cjs 절대 경로를 사용하세요.

테스트는 임시 폴더에서 신규·반복 설치, 두 에이전트, 프로젝트 분리, 기존 DB 이전, 취소·중단·오류, 중복·지연 토큰, 동시 보고서 갱신을 검사합니다.

## 토큰 집계

Codex는 PostModelRequest가 제공한 사용량을 합산합니다. Claude는 transcript_path의 로컬 JSONL에서 주 에이전트의 assistant 메시지 ID별 사용량을 중복 제거합니다. 입력에는 캐시 읽기와 생성도 포함합니다. 하위 에이전트의 별도 대화 기록은 합산하지 않습니다. 토큰을 받지 못하면 미제공, 일부만 받으면 부분으로 표시합니다.

Claude 대화 기록은 비동기로 저장되므로 다음 훅이나 report 명령에서 지연된 사용량을 다시 수집합니다. 대화 기록 내부 형식은 Claude 버전에 따라 달라질 수 있습니다. 현재 어댑터는 message.id와 message.usage를 가진 JSONL 형식을 처리합니다. [Claude Code 모니터링 문서](https://code.claude.com/docs/en/monitoring-usage)

자세한 승인 순서, 경로 대소문자와 권한 문제 해결은 [Manual.html](loop/Manual.html)을 참고하세요.

## License

이 저장소의 소스 코드와 문서는 MIT License로 제공합니다.
자세한 내용은 [LICENSE](LICENSE)를 참고하세요.

## Audio

`loop/Sound/Everything_Aligned.mp3`는 Google Gemini를 이용해
생성한 완료 알림 음원입니다.

이 음원은 위 MIT License 적용 범위에서 제외됩니다.
