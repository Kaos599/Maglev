---
title: "다운로더가 시작되지 않을 때"
description: "Android에서 Maglev에 The downloader didn't start 오류가 표시될 때 해결하세요. 저장 공간 부족, 잘못된 업데이트, 권한, 공식 APK를 단계별로 확인합니다."
sidebar:
  order: 4
---

Maglev는 내장 다운로더를 불러오거나 시작할 수 없을 때 **The downloader didn't start**를 표시합니다. 이때 Maglev는 가짜 다운로드 진행률을 절대 표시하지 않습니다.

## 해 볼 일

1. 화면에서 **Start the downloader**(또는 **Retry**)를 누르세요.
2. 오류에 저장 공간이나 권한이 언급되면 **Pick folder again**을 누르고 `Download/Maglev` 또는 쓸 수 있는 다른 폴더를 선택하세요.
3. 휴대폰을 다시 시작한 뒤 Maglev를 다시 여세요.
4. [GitHub Releases](https://github.com/Kaos599/Maglev/releases/latest)에서 휴대폰에 맞는 최신 APK를 다시 설치하세요(대부분의 휴대폰은 `arm64-v8a`, 구형 32비트 휴대폰은 `armeabi-v7a`, 또는 `universal`).

그래도 실패하면 표시되는 경우 **Copy details**를 누르고 [버그 신고](/maglev/docs/troubleshooting/report-a-bug)를 따르세요.
