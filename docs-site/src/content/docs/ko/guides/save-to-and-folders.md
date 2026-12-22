---
title: "저장 위치와 저장된 폴더"
description: "Maglev에서 다운로드 하나에 저장 폴더를 선택하고, 저장된 폴더를 고정해 재사용하며, Android 휴대폰의 기본 다운로드 위치를 바꾸는 방법입니다."
sidebar:
  order: 8
---

<div class="maglev-tldr">
  <strong>빠른 답변:</strong> 추가 화면의 <strong>Save to</strong>에서 이 다운로드가 갈 곳을 고릅니다. 저장된 폴더는 자주 쓰는 폴더를 기억해 둡니다.
</div>

모든 추가 화면과 브라우저의 다운로드 카드에는 **Save to** 카드가 표시됩니다. 이 페이지에서는 카드의 선택지, Maglev가 기억하는 폴더, 그리고 이들이 **Sort by type**과 어떻게 맞물리는지 설명합니다.

## Save to 카드

제목 아래 줄은 이 다운로드의 정확한 대상 경로입니다(예: `Download/Maglev/Videos`).

그 아래에는 칩이 있습니다: **Default**, Maglev가 파일에서 읽은 유형 폴더(예: **Videos**), 최근에 저장한 폴더 세 개, **More**. **Default**는 파일을 다운로드 폴더에 바로 저장하고, 유형 칩은 해당 유형 폴더로, 저장된 폴더 칩은 그 폴더로 보냅니다.

**More**를 누르면 한 시트에서 모든 선택지를 볼 수 있습니다: **Default folder**, 모든 **Type folders**, 그리고 **Your folders** 아래의 내 폴더들. 시트 하단에는 폴더를 추가하는 두 가지 방법이 있습니다:

- **New folder**는 다운로드 폴더 안에 새 폴더를 만듭니다. 이름을 입력하고 **Use folder**를 누르세요. 같은 이름의 폴더가 이미 있으면 Maglev가 그 폴더를 사용합니다.
- **Choose from phone**은 Android의 폴더 선택기를 엽니다.

선택한 폴더는 이 다운로드에만 적용됩니다. 그러면 카드에 **Only for this download**가 표시되고 기본 폴더는 그대로 유지됩니다.

## 저장된 폴더

폴더를 선택하거나 이름을 지었고 Maglev가 그 폴더에 쓸 수 있으면, 폴더가 저장 목록에 추가됩니다. Maglev는 최근 20개를 최신순으로 유지하므로 새 폴더가 추가되면 가장 오래된 폴더가 밀려납니다. 다운로드 폴더와 유형 폴더는 이미 각자의 칩이 있으므로 목록에 들어가지 않습니다. 사용한 폴더는 다운로드를 추가한 뒤 맨 앞으로 이동합니다.

목록을 확인하거나 정리하려면 **Settings → Storage → Saved folders**를 여세요. 각 행에는 폴더의 짧은 이름과 경로가 표시됩니다. 휴지통 아이콘을 눌러 하나를 제거하세요. 몇 초 동안 **Undo**가 있는 알림이 나타나며, 그동안 다시 추가하지 않았다면 **Undo**가 폴더를 원래 자리로 되돌립니다. **Clear all**은 확인 후 목록을 비웁니다.

폴더를 제거해도 목록에서만 빠질 뿐, 파일은 있던 자리에 그대로 남습니다.

## Sort by type과 직접 고른 폴더

**Sort by type**이 켜져 있고 아무것도 선택하지 않으면 Maglev가 다운로드를 유형 폴더로 정리합니다. 내 폴더를 직접 고르면 Maglev가 그 폴더를 그대로 사용합니다. 파일이 해당 폴더에 바로 저장됩니다.

다운로드 폴더를 고르면 카드가 **Default**를 선택합니다. 유형 폴더 중 하나를 고르면 중복으로 저장하지 않고 해당 유형을 선택합니다.

## 유형 폴더

유형 폴더는 **Videos**, **Music**, **Documents**, **Archives**, **Apps**, **Images**, **Other**입니다. 새로 설치하면 정리가 켜져 있고, 이전 버전의 설정을 이어받은 설치에서는 직접 켤 때까지 꺼져 있습니다. **Settings → Storage → Type folders**에서 유형 폴더의 이름을 바꿀 수 있습니다. 각 이름은 대소문자를 구분하지 않고 고유해야 합니다.

## Android 선택기에서 고른 폴더

Android 선택기로 폴더를 고르면 Android가 Storage Access Framework(SAF)를 통해 접근 권한을 부여합니다. Maglev는 일반 경로로 접근할 수 있는 폴더에는 직접 씁니다. 그렇지 않은 폴더에는 먼저 자체 저장 공간에 다운로드하고, 다운로드가 끝나면 파일을 폴더로 복사합니다. **Settings → Storage**의 **Download folder** 아래 설명에 어떤 경우인지 표시됩니다: **Files are saved straight to this folder** 또는 **Files are copied there when they finish**.

저장된 폴더가 이동하거나 삭제되었거나 접근 권한이 사라졌다면, 카드에 **Maglev can't save to**와 폴더 이름이 표시되고 **Pick again**을 제공합니다. 작동하는 폴더를 고를 때까지 Start와 Add to queue가 대기합니다.

## 기본 폴더 바꾸기

**Settings → Storage**를 연 뒤 **Change folder**를 누르고 Android 선택기에서 폴더를 고르세요. `Download/Maglev`로 돌아가려면 **Use default folder**를 누르세요.
