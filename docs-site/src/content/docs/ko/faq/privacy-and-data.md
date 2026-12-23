---
title: "Maglev 개인정보 보호 및 데이터 FAQ"
description: "Maglev가 Android 휴대폰에 로컬로 저장하는 항목, 기기에서 나가는 네트워크 요청, 백업과 로그, 선택 사항인 서비스의 동작 방식을 알아보세요."
sidebar:
  order: 3
---

전체 개인정보 보호 정책은 [harshdayal.dev/maglev/privacy](https://harshdayal.dev/maglev/privacy)에서 확인하세요.

## Maglev는 나를 추적하거나 광고를 포함하나요?

Maglev에는 분석 도구, 광고, 제3자 크래시 보고, 사용자 계정이 없습니다.

## 휴대폰에 남는 것은 무엇인가요?

Maglev는 내보내거나 공유하지 않는 한 다운로드, 기록, 북마크, 설정, 디버그 로그를 기기에 로컬로 저장합니다.

## 백업에는 무엇이 저장되나요?

**Settings → Backup and restore**에서 만든 백업은 설정과 환경 설정을 저장합니다. API 키(debrid나 assistant 키 등)는 백업에 절대 포함되지 않습니다.

## 디버그 로그에는 무엇이 들어 있나요?

디버그 로그는 **Settings → About → Export debug log**를 눌렀을 때만 내보내집니다. 디버그 로그에는 파일 이름과 웹사이트 주소가 포함될 수 있으므로 공유하기 전에 직접 확인하세요.
