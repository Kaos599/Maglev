---
title: "Android용 Maglev 일반 FAQ"
description: "Maglev의 가격, 안전성, 광고, 오픈소스 코드, 지원하는 Android 버전, iPhone용 앱 여부, 앱 업데이트, 새 휴대폰으로 이전하는 방법에 대한 답변입니다."
sidebar:
  order: 1
---

## Maglev는 무료인가요? 광고나 추적이 있나요?

Maglev는 GPL-3.0 라이선스의 무료 오픈소스입니다. Maglev에는 광고와 분석 도구가 없으며 계정도 필요하지 않습니다.

## Maglev iPhone 버전이 있나요?

Maglev는 휴대폰, 태블릿, Chromebook, 에뮬레이터에서 실행되는 Android 앱이며 Android 7.0 이상이 필요합니다. Android 앱이 유일한 공식 Maglev입니다.

## Maglev는 어떤 Android 버전을 지원하나요?

Maglev는 Android 7.0 이상에서 실행됩니다.

## 어떤 APK 파일을 다운로드해야 하나요?

대부분의 최신 휴대폰은 `arm64-v8a`를 사용합니다. 구형 32비트 휴대폰은 `armeabi-v7a`, Chromebook과 에뮬레이터는 `x86_64`를 사용하며, `universal`은 모든 Android 기기에서 작동합니다. [Maglev 설치](/maglev/docs/start/install)를 참고하세요.

## Maglev를 설치해도 안전한가요?

Maglev는 GitHub에 공개된 오픈소스이며, 모든 공식 APK가 동일한 인증서로 서명되므로 [Maglev 설치](/maglev/docs/start/install)에서 SHA-256 지문과 `SHA256SUMS`를 확인할 수 있습니다.

## Maglev 설정을 새 휴대폰으로 옮길 수 있나요?

Maglev에는 설정을 내보내 새 휴대폰으로 옮길 수 있는 **Settings → Backup and restore**가 있습니다. API 키는 백업에 절대 포함되지 않습니다.

## Maglev는 다른 다운로더와 무엇이 다른가요?

[harshdayal.dev/maglev/compare](https://harshdayal.dev/maglev/compare)에서 Maglev를 다른 Android 다운로더와 나란히 비교해 보세요.

## Maglev를 어떻게 지원할 수 있나요?

GitHub에서 프로젝트에 스타를 남기고, 명확한 버그를 보고하고, [harshdayal.dev/maglev/sponsor](https://harshdayal.dev/maglev/sponsor)를 방문해 주세요.
