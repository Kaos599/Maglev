---
title: "휴대폰에 이미 있는 파일"
description: "토렌트, 링크, 동영상의 파일이 다운로드 폴더에 이미 있을 때 Maglev가 무엇을 확인하고, 각 선택지가 어떤 동작을 하는지 설명합니다."
sidebar:
  order: 17
---

<div class="maglev-tldr">
  <strong>빠른 답변:</strong> 같은 이름의 파일이 폴더에 이미 있으면 Maglev가 먼저 보여 주고, 무언가를 바꾸기 전에 물어봅니다.
</div>

토렌트, 링크, 동영상을 추가할 때 폴더에 같은 이름의 파일이 이미 있으면 Maglev는 쓰기 전에 살펴봅니다. 처음 수치는 이름과 크기로 계산하며, 내용은 파일을 확인할 때만 읽습니다.

## “파일이 이미 있음” 시트

토렌트의 경우 시트에 **5 files already here**와 **4.2 GB of 21.4 GB** 같은 줄이 표시됩니다. 세 가지 선택지를 제공합니다:

- **Continue**는 이미 있는 파일을 확인하고 일치하는 부분을 모두 유지합니다.
- **New folder**는 토렌트를 다른 곳에 추가하고 기존 파일은 그대로 둡니다.
- **Not now**는 시트를 닫습니다. 토렌트는 **Needs your choice**로 표시된 채 기다리고, **Choose folder**를 누르면 시트가 다시 열립니다. 링크나 동영상은 카드에 **Already here · choose**가 표시된 채 기다립니다.

Maglev는 Android의 폴더 선택기를 통해 다른 앱의 파일에 접근합니다. 이전 설치에서 만든 파일은 다른 앱의 것이며, Android 11 이상에서는 폴더를 허용해야 합니다. **Continue**를 누르면 선택기가 열립니다(이미 허용한 폴더가 해당 폴더를 포함하면 열리지 않습니다). Maglev는 그 권한으로 각 파일을 읽고, 복사하고, 복사본을 확인한 뒤 바꿔 넣습니다. 이전 설치가 만든 파일은 그대로 남으므로 Maglev가 다른 폴더를 요청합니다.

## 파일 확인

페이지에 **Checking files**와 **2.6 GB of 4.2 GB checked** 같은 진행률이 표시됩니다. 이미 있던 각 파일은 **Ready**, **Different**, **Checking**, **Waiting** 중 하나의 행이 됩니다. 한 행은 **Not here**인 파일 수를 셉니다. **Cancel**은 진행 중인 복사를 취소하고 원본은 그대로 두며, 이미 넘겨받은 파일은 유지합니다.

복사본이 공간에 맞지 않으면 Maglev가 **Can't use these files**와 이유(예: **Not enough space · 3.1 GB more**)를 보여 주고 **New folder** 또는 **Not now**를 제공합니다.

## 파일이 다를 때

파일이 있었지만 아무것도 일치하지 않으면 시트에 목록이 나오고 **2 files are different**라고 표시됩니다. 다음 중 고르세요:

- **Skip them**은 파일을 그대로 두고 **Skip**으로 표시합니다. 나머지는 모두 다운로드됩니다.
- **Replace**는 휴대폰에서 파일을 삭제하고 다시 다운로드합니다.
- **New folder**는 토렌트를 다른 폴더에 추가합니다.

다른 파일은 답을 하지 않으면 덮어쓰거나 삭제되지 않습니다. Maglev가 방금 넘겨받은 이름으로 다른 앱이 파일을 다시 만들면, Maglev는 자기 복사본을 옆에 저장하고 시트에 **Maglev's copy is saved as ...**라고 표시합니다.

링크나 동영상도 같습니다: **Already downloaded** 또는 **Same name already here**에는 **Keep file** 또는 **Download again**, **Part already here**에는 **Continue** 또는 **Start over**. **Download again**은 새 이름으로 복사본을 저장합니다.

## 파일 우선순위: First, Normal, Skip

토렌트의 Files 탭에서 파일을 선택하거나 완료되지 않은 파일을 눌러 **First**, **Normal**, **Skip**을 고르세요.

- **First**는 다른 파일보다 먼저 받습니다. 더 빠른 속도가 아니라 순서가 먼저입니다.
- **Normal**은 나머지와 함께 토렌트 순서대로 다운로드합니다.
- **Skip**은 파일을 휴대폰에 남기고 다운로드만 멈춥니다. **Remove**는 삭제합니다.

변경은 즉시 적용됩니다. 완료된 파일은 건너뛸 수 없으며, Maglev가 그렇게 안내하고 **Remove**를 가리킵니다. 파일은 최소 하나는 포함해야 합니다.

## 파일 제거

선택 막대의 **Remove** 또는 파일 시트의 **Remove file**은 먼저 **Remove 2 files?**와 **Deletes 1.4 GB from your phone and stops downloading them. Other files keep going.**를 표시하며 묻습니다. 데이터가 삭제되고 되돌릴 수 없습니다. 토렌트는 해당 파일을 건너뛴 채 Transfers에 남습니다.

다운로드 전체 제거는 별개입니다. 완료된 다운로드는 **Remove (keep file)** 또는 **Remove and delete file**을 제공한 뒤 **Delete the file?**로 다시 묻고, 토렌트는 **Remove from list** 또는 **Delete with files**를 제공합니다.

## 다시 확인

완료된 토렌트의 파일이 디스크에서 바뀌면 Maglev는 토렌트를 보류하고 **Files were changed after downloading. Recheck before sharing them?**와 **Recheck**, **Stop sharing**을 표시합니다. **Recheck**는 모든 조각을 다시 확인합니다. 더 이상 일치하지 않는 조각은 다시 다운로드되고 보류가 풀립니다. Maglev 밖에서 파일을 삭제한 경우에도 이 방법이 해결책이며, 사라진 파일은 다시 다운로드됩니다. **More options** → **Fix problems…** → **Recheck files**에서도 찾을 수 있습니다. 확인이 실행 중이거나, 파일이 이동 중이거나, SD 카드가 없을 때는 꺼져 있습니다.
