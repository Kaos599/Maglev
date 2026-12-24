---
title: "Maglev 문서에 기여하기"
description: "Maglev Docs의 오류를 신고하고, Markdown 또는 MDX 페이지를 편집하고, 생성기와 문체 검사를 실행하고, 문서 사이트를 로컬에서 빌드하는 방법입니다."
sidebar:
  order: 2
---

Maglev 문서는 [Maglev 저장소](https://github.com/Kaos599/Maglev)의 `docs-site/`에 있습니다. Markdown과 MDX로 작성하고 Astro와 Starlight로 빌드하며 [harshdayal.dev/maglev/docs](https://harshdayal.dev/maglev/docs)에 게시합니다.

## 오류 신고하기

[GitHub](https://github.com/Kaos599/Maglev/issues)에 페이지 주소, 잘못된 문장, 기대한 내용을 적어 이슈를 여세요. 스크린샷이 있으면 도움이 됩니다. 수정 방법을 이미 알고 있다면 바로 풀 리퀘스트를 보내도 됩니다.

## 페이지 편집하기

모든 페이지에는 GitHub에서 여는 **Edit page** 링크가 있습니다. 그곳에서 파일을 고치고 `dev`를 대상으로 풀 리퀘스트를 여세요. 검토하기 쉽도록 한 페이지에 한 가지 이유의 변경만 담으세요.

## 생성된 페이지는 편집하지 마세요

일부 페이지는 생성되며, 어떤 스크립트가 작성하는지 알려 주는 주석으로 시작합니다. 직접 편집한 내용은 다음 `npm run gen`에서 덮어써집니다. 대신 원본을 편집하세요:

- Settings 설명, 기본값, 팁은 `docs-site/data/settings-notes.yaml`
- 오류 메시지와 해결 방법은 `docs-site/data/error-notes.yaml`
- 지원 사이트 참고는 `docs-site/data/sites-extra.yaml`

다른 생성 페이지는 앱의 설정, 오류 코드, 지원 호스트, 팁, 릴리즈 노트를 따릅니다. 앱이 바뀌면 `npm run gen`을 실행하고 결과를 커밋하세요.

## 문체와 스타일

한 사람에게 말하듯 평범하고 차분한 영어로, 현재 시제로 쓰세요. 버튼과 설정 이름은 화면에 보이는 그대로 **굵게** 적으세요. 문장은 짧게, 한 문장에 한 생각만 담으세요. 무슨 일이 일어났고 다음에 무엇을 할지 쓰세요. 느낌표, 마케팅 표현, 군더더기, 엔진 내부나 사용자 페이지의 원시 해시 같은 전문 용어는 쓰지 마세요. 법적 표현은 중립적으로 유지하세요: Maglev는 아무것도 호스팅하지 않으며, 다운로드의 합법성은 콘텐츠와 거주 국가에 따라 다릅니다.

## 로컬에서 빌드하고 확인하기

Node 22.23.4 이상이 필요합니다. 저장소 루트에서:

```bash
cd docs-site
npm ci
npm run gen
npm run lint:voice
npm run build
```

- `npm ci`는 고정된 의존성을 설치합니다.
- `npm run gen`은 생성 페이지를 다시 만듭니다. 노트 파일을 바꾼 뒤 다시 실행하세요.
- `npm run lint:voice`는 손으로 쓴 페이지에서 금지 단어와 문체 규칙을 검사합니다.
- `npm run build`는 생성 페이지가 최신인지 확인하고, 문체 검사를 실행한 뒤 사이트와 링크를 빌드합니다.

`npm run dev`는 작성 중 사이트를 제공하고 `npm run preview`는 빌드된 복사본을 제공합니다. 문장만 바꿨다면 `npm run lint:voice`가 빠른 확인입니다.

## 앱에 기여하기

Maglev 자체의 코드 변경은 [CONTRIBUTING.md](https://github.com/Kaos599/Maglev/blob/dev/CONTRIBUTING.md)와 공개 핸드북([handbook/README.md](https://github.com/Kaos599/Maglev/blob/dev/handbook/README.md)부터)을 읽어 보세요. 아키텍처, 테스트, 상태 기계, 병합하기 쉬운 풀 리퀘스트의 조건을 다룹니다.
