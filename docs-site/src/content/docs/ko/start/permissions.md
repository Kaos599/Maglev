---
title: "권한과 첫 실행: 알림, 폴더, 배터리"
description: "Android에서 Maglev의 첫 실행 권한 화면이 무엇을 요청하는지, 각 항목을 허용하거나 건너뛰면 어떻게 되는지, 나중에 어디서 바꾸는지 알아보세요."
sidebar:
  order: 2
---

Maglev를 처음 열면 몇 개의 짧은 화면에서 알림, 다운로드 폴더, 백그라운드 실행, 모바일 데이터를 설정합니다. 각 항목을 수락하거나 그냥 넘어갈 수 있으며, 모든 선택은 나중에 바꿀 수 있습니다.

## 단계 순서

1. **Welcome.** **Get started**를 누르면 다음 단계로 이동합니다. **Skip setup**은 설정을 바로 끝내고 기본 설정을 유지합니다.

2. **Notifications**(Android 13 이상만 해당). Maglev는 다운로드가 완료되면 알려 주고 진행 상황을 표시하려고 알림 권한을 요청합니다. **Allow**를 누르면 Android의 알림 요청 창이 열립니다. **Not now**를 누르면 알림 없이 넘어갑니다. Android 12 이하에서는 이 단계가 표시되지 않습니다. 해당 버전에는 요청할 알림 권한이 없기 때문입니다.

3. **Download folder.** 완료된 파일이 저장될 위치를 보여 주며, 기본값은 `Download/Maglev`입니다. **Use this folder**를 누르면 이 폴더를 사용합니다. **Choose another…**를 누르면 Android의 폴더 선택기가 열립니다. **Skip**을 누르면 현재 폴더를 유지합니다. Android 10 이하에서는 **Use this folder**를 누를 때 저장 공간 접근 권한도 요청합니다. 공용 폴더에 저장하려면 이 권한이 필요하기 때문입니다. 거부하면 이 단계에 경고가 표시되고 화면이 닫히지 않습니다. 선택한 폴더에 직접 쓸 수 없으면 Maglev는 파일이 완료될 때마다 해당 폴더로 복사하며, 화면에도 그렇게 안내됩니다.

4. **Keep running.** Android는 배터리를 절약하려고 다운로드를 중단할 수 있습니다. **Allow**를 누르면 Maglev를 예외로 지정하라는 요청과 함께 Android의 배터리 설정이 열리고, 다운로드가 백그라운드에서 계속될 수 있습니다. **Skip**을 누르면 설정이 그대로 유지됩니다.

5. **Mobile data.** **Wi-Fi only** 또는 **Wi-Fi and mobile data**를 선택한 뒤 **Continue**를 누릅니다. 처음에는 **Wi-Fi and mobile data**가 선택되어 있습니다. **Wi-Fi only**를 선택하면 Wi-Fi에 연결될 때까지 다운로드가 기다립니다. **Continue**를 누르면 선택이 저장되고 설정이 끝납니다.

## 화면 미리보기

<div class="maglev-shots">
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-01-welcome.webp" alt="첫 실행 화면: 'Download almost any link' 문구와 Get started, Skip setup 버튼." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-02-notifications.webp" alt="알림 단계: 'Know when it is done' 문구와 Allow, Not now 버튼." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-03-folder.webp" alt="다운로드 폴더 단계: Download/Maglev 경로와 Use this folder, Choose another…, Skip 버튼." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-04-background.webp" alt="백그라운드 실행 단계: 'Keep running' 문구와 Allow, Skip 버튼." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-05-mobile-data.webp" alt="모바일 데이터 단계: Wi-Fi only 또는 Wi-Fi and mobile data 선택지와 Continue 버튼." width="540" height="1200" loading="lazy" />
  </figure>
</div>

## Not now 또는 Skip을 눌렀을 때

- 알림: Maglev는 다운로드 진행률이나 완료 알림을 표시할 수 없고, Android도 다운로드 서비스 알림을 표시하지 않습니다. 앱이 열려 있는 동안에는 다운로드가 계속되지만, 백그라운드에서는 Android가 다운로드를 중단할 가능성이 더 큽니다.
- 다운로드 폴더: 화면에 이미 표시된 폴더를 그대로 사용합니다.
- Keep running: 아무것도 바뀌지 않으며, 휴대폰이 대기 상태일 때 Android가 다운로드를 중단할 수 있습니다.
- Welcome 화면의 **Skip setup**: 모바일 데이터 다운로드를 포함해 모든 기본 설정이 적용됩니다.

## 나중에 선택 바꾸기

- 알림: Android 설정 → 앱 → Maglev → 알림.
- 배터리: Android 설정 → 앱 → Maglev → 배터리에서 제한 없는 백그라운드 사용을 허용하세요. 정확한 항목 이름은 Android 버전에 따라 다릅니다.
- 다운로드 폴더: Maglev에서 Settings → Storage.
- 모바일 데이터: Maglev에서 Settings → Network → Wi-Fi only.
- Android 10 이하의 저장 공간 접근: Android 설정 → 앱 → Maglev → 권한 → 저장 공간.
