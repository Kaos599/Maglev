---
title: "Maglev와 동영상 지원 업데이트"
description: "Maglev Android 앱을 업데이트하고, yt-dlp 동영상 지원과 필터·소스 목록을 새로 고치고, 서명된 릴리스를 확인하고, 자동 업데이트 확인을 제어하는 방법입니다."
sidebar:
  order: 25
---

<div class="maglev-tldr">
  <strong>빠른 답변:</strong> <strong>Settings → Updates</strong>에 앱 업데이트, 동영상 지원, 목록이 모여 있습니다. 지금 확인하거나 Maglev가 하루에 한 번 확인하게 두세요.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/updates-01-app.webp" alt="업데이트 설정: 앱 버전 1.7, Check for updates(최신 상태), Download on Wi-Fi가 선택된 세 가지 업데이트 모드, 자동 확인 스위치." width="540" height="1200" loading="lazy" />
</figure>

Maglev는 세 가지 방식으로 따로 업데이트됩니다. 각 방식은 **Settings → Updates**에 별도의 행이 있습니다.

## 앱

- **App version**은 현재 실행 중인 버전을 보여 줍니다.
- **Check for updates**는 지금 새 릴리스를 찾습니다.
- **When an update is found**는 다음에 할 일을 고릅니다: **Tell me**, **Download on Wi-Fi, then ask**, **Install automatically**.
- **Check automatically**는 앱이 닫혀 있어도 Maglev가 하루에 한 번 확인하게 합니다.
- **Check for updates another way**는 서명된 업데이트 정보를 확인할 수 없을 때 GitHub를 직접 사용합니다. Maglev는 설치 전에 파일을 확인하며, 설치도 직접 확인합니다.
- **Show new features after updates**는 업데이트 후 표시되는 짧은 What's new 창을 켜거나 끕니다.

업데이트는 서명되고 검증됩니다. Android가 Maglev에서 앱 설치를 허용할지 물으면 이 출처에 대해 허용하세요. Maglev는 직접 다운로드하고 확인한 것만 설치합니다.

Maglev는 [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) 또는 [harshdayal.dev/maglev](https://harshdayal.dev/maglev)에서만 설치하세요. 다른 사람이 빌드한 복사본은 스스로 업데이트할 수 없으며, Updates 페이지에도 GitHub 링크와 함께 그렇게 안내됩니다.

## 동영상 지원

동영상 사이트는 페이지를 수시로 바꾸므로 Maglev는 동영상 지원(yt-dlp)을 따로 업데이트합니다:

1. **Settings → Video sites**를 엽니다.
2. **Check now**는 더 새로운 동영상 지원을 찾고, **Update now**는 그것을 설치합니다.

자동 업데이트는 Wi-Fi만 사용합니다. **Update on mobile data**를 켜면 데이터 요금제도 사용할 수 있고, 직접 실행한 Update now는 요청한 것이므로 모바일 데이터를 사용할 수 있습니다.

## 목록

광고 차단 목록, 검색 소스, 트래커는 다운로드되는 파일이므로 앱을 업데이트하지 않아도 갱신됩니다:

- **Update lists automatically**는 매일 확인할지 켜고 끕니다.
- **Filter lists**는 마지막 업데이트 시각을 보여 줍니다. **Update now**는 목록을 새로 고칩니다.
- **Search sources and trackers**는 토렌트 검색에 대해 같은 일을 합니다.

다운로드할 수 없는 목록은 나중에 다시 시도하며, 망가진 목록은 절대 적용하지 않습니다. Maglev는 마지막으로 정상이던 목록을 유지합니다.
