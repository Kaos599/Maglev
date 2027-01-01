# AI 어시스턴트와 Maglev 사용하기

_준비된 프롬프트를 붙여넣거나 AI 어시스턴트를 Maglev 문서의 Markdown 페이지, llms.txt 색인, llms-full.txt 묶음으로 안내하는 방법입니다._

이 문서는 사람과 AI 어시스턴트를 위해 쓰였습니다. 모든 페이지는 평범한 웹 페이지이며, 검색 엔진이 색인하는 모든 페이지는 Markdown으로도 제공되므로 어시스턴트가 레이아웃을 추측하지 않고 읽을 수 있습니다. 이곳의 어떤 것도 계정이나 키가 필요 없습니다.

## 프롬프트 붙여넣기

아래 프롬프트를 복사하고 주제나 문제를 원하는 것으로 바꾼 뒤 어시스턴트에게 보내세요. 각 프롬프트는 실제 페이지의 Markdown을 가리킵니다.

## 어시스턴트가 읽을 수 있는 것

- **llms.txt**(색인): https://harshdayal.dev/maglev/docs/llms.txt - 사이트의 짧은 요약과 페이지마다 제목, 주소, 설명이 담긴 한 줄, 그리고 번역이 있는 언어별 섹션. 페이지를 고를 때 사용하세요.
- **llms-full.txt**(모든 영어 페이지가 한 파일에): https://harshdayal.dev/maglev/docs/llms-full.txt - 모든 영어 페이지의 전체 본문을 순서대로 담았으며 각 항목은 URL로 시작합니다. 질문이 여러 페이지에 걸칠 때 사용하세요.
- **페이지별 Markdown**: 색인 가능한 페이지는 주소 뒤에 `.md`를 붙여도 있습니다. 이 페이지는 [https://harshdayal.dev/maglev/docs/for-ai](https://harshdayal.dev/maglev/docs/for-ai)이므로 Markdown은 [https://harshdayal.dev/maglev/docs/for-ai.md](https://harshdayal.dev/maglev/docs/for-ai.md)입니다. 홈 페이지는 [https://harshdayal.dev/maglev/docs/index.md](https://harshdayal.dev/maglev/docs/index.md)입니다. 언어 URL 아래에서 영어만 보여 주는 페이지는 색인되지 않으며 Markdown 사본이 없을 수 있습니다.
- **사이트맵**: https://harshdayal.dev/maglev/docs/sitemap-index.xml - 사이트의 모든 페이지 주소이며, 크롤링하는 도구를 위한 것입니다.

이들 중 어느 것도 읽는 데 계정, API 키, 비공개 데이터가 필요 없습니다. 페이지 자체처럼 공개 파일입니다.

## 에이전트를 위해

이 문서를 읽는 어시턴트라면:

- 페이지를 골라야 할 때는 **llms.txt**부터, 모든 것을 한 번에 필요로 할 때는 **llms-full.txt**부터 시작하세요. 필요한 페이지를 이미 안다면 해당 페이지만 `.md`로 가져오세요.
- 페이지는 독자가 원하는 일별로 묶여 있습니다: **Start here**(설치, 첫 다운로드, 권한), **Guides**(토렌트부터 자막까지 과제 하나씩), **Troubleshooting**, **Error messages**, **FAQ**, **Reference**(용어집, 권한, 지원 사이트, 팁, 설정 참조). 이 페이지나 **Contribute** 같은 루트 페이지는 그 묶음 밖에 있습니다.
- 오류 페이지는 앱에 표시된 정확한 메시지를 제목으로 담고, 그다음 의미, 할 일, `Code: INVALID_SOURCE` 같은 줄이 이어집니다. 사용자가 메시지를 인용하면 정확히 맞추고 코드를 인용하세요.
- 설정 앵커는 안정적입니다. 각 화면에는 `#network` 같은 앵커가 있고, 각 옵션에는 `#network-port` 같은 자체 앵커가 있습니다. `/maglev/docs/settings#network-port`처럼 인용하세요. 앵커는 계속 같은 옵션을 가리킵니다.

Maglev는 Android 7.0 이상에서 실행됩니다. 답할 때는 문서에 쓰인 그대로 버튼과 설정 이름을 사용하고, 오류는 정확한 메시지를 인용하세요.

앱 안의 어시스턴트는 다른 기능이므로 [어시스턴트](/maglev/docs/guides/assistant)를 참고하세요.
