# 다운로드한 파일의 저장 위치

_Download/Maglev에서 저장된 파일을 찾고, Android에서 폴더나 SD 카드를 선택하고, 완료 후 복사 방식을 이해하고, FAT32 4GB 파일 크기 제한을 피하는 방법입니다._

**빠른 답변:** 기본적으로 Maglev는 휴대폰의 Download/Maglev 안에 모든 것을 저장하므로 파일 관리자와 갤러리 앱에서 바로 볼 수 있습니다.

## 다운로드는 어디에 저장되었나요?

완료된 다운로드는 폴더를 바꾸지 않았거나 해당 다운로드에 폴더를 따로 선택하지 않았다면 `Download/Maglev`에 있습니다. **Sort by type**이 켜져 있으면 한 단계 더 들어간 **Videos**, **Music**, **Documents**, **Archives**, **Apps**, **Images**, **Other**에 있습니다. **Transfers**에서 항목을 열고 **Open folder**를 누르면 확인할 수 있습니다.

거기에 없다면:

- **아직 다운로드 중:** 아직 폴더가 아니라 **Transfers**에 있습니다. 완료된 토렌트는 제자리로 옮겨지는 동안 **Moving files**를 표시할 수 있습니다.
- **폴더를 직접 선택함:** 다운로드 하나에 선택한 폴더는 유형 폴더 없이 그대로 사용됩니다.
- **폴더 접근 권한을 잃음:** Maglev가 앱 저장 공간에 저장하며 Storage 페이지에도 그렇게 표시됩니다. 폴더를 다시 선택하세요.
- **Maglev 밖에서 파일이 삭제됨:** 항목에 **File deleted outside Maglev**가 표시되고 **Download again**을 제공합니다.

**Settings → Storage**는 현재 Download 폴더와 유형 폴더 이름을 보여 줍니다.

  ![저장 공간 설정: Download/Maglev, Change folder, Sort by type 켜짐, 그리고 Videos, Music, Documents, Archives, Apps, Images, Other 유형 폴더.](/maglev/docs/screens/storage-and-folders-01.webp)

## 기본 폴더

다운로드는 내부 저장 공간의 `Download/Maglev`에 저장됩니다. 새로 설치하면 **Sort by type**도 켜져 있어 완료된 파일이 종류별 폴더(**Videos**, **Music**, **Documents**, **Archives**, **Apps**, **Images**, **Other**)에도 들어갑니다. **Settings → Storage**에서 이 기능을 끄거나 폴더 이름을 바꿀 수 있습니다.

## 다른 폴더 선택하기

1. **Settings → Storage**를 엽니다.
2. **Change folder**를 누릅니다.
3. Android의 폴더 선택기로 폴더를 고르고 접근을 허용합니다.

다운로드 하나에 선택한 폴더는 유형 폴더 없이 그대로 사용됩니다.

## 공간 확보하기

Maglev는 여유 공간을 확인하고 휴대폰이 가득 차기 전에 다운로드를 일시정지합니다. 그러면 저장 공간 알림에서 **Free up space**를 제공합니다. 토렌트 페이지에서도 같은 화면이 열립니다. 이 화면에는 현재 여유 공간, Maglev가 휴대폰을 위해 남겨 두는 공간, 완료된 다운로드가 큰 것부터 표시되므로 더 이상 필요 없는 것을 지울 수 있습니다. 다운로드를 제거하면 해당 파일이 삭제되며, 화면에서 먼저 전체 크기를 확인합니다.

## SD 카드에 저장할 수 없는 이유는 무엇인가요?

**FAT32**로 포맷된 SD 카드는 **4GB**보다 큰 파일 하나를 저장할 수 없습니다. Maglev는 다운로드를 시작할 때 더 큰 파일을 거부하지 않으므로 뒤늦게 알게 됩니다. 대부분의 카드에는 다운로드가 끝날 때 파일을 복사하는데, 이 복사가 실패하면 Maglev는 완료된 파일을 휴대폰에 보관하고 **Couldn't save to your folder**를 표시하며, 폴더를 다시 선택하거나 Maglev가 다시 시작될 때 복사를 다시 시도합니다. Maglev가 카드에 직접 쓰는 경우에는 다운로드가 4GB에서 **File is too large for this storage**와 함께 멈춥니다. 큰 파일은 내부 저장 공간(`Download/Maglev`)에 저장하거나 exFAT로 포맷한 카드를 사용하세요. Android가 카드에서 선택한 폴더에 대한 Maglev의 접근 권한을 여전히 주는지도 확인하세요.

- **파일이 4GB를 넘음:** 제한은 카드 전체가 아니라 파일 하나에 적용됩니다. 내부 저장 공간이나 exFAT로 포맷한 카드를 사용하세요.
- **카드가 제거되었거나 접근 권한이 사라짐:** Maglev가 다운로드를 일시정지하고 **Pick folder again**을 제공합니다.
- **폴더가 읽기 전용이거나 직접 쓸 수 없음:** **Settings → Storage → Change folder**에서 다른 폴더를 선택하세요.
- **카드가 가득 참:** 저장 공간 알림에서 공간을 확보하거나 완료된 다운로드를 삭제하세요.

Maglev는 Android가 허용한 폴더에만 씁니다. Android 선택기로 카드의 폴더를 고르고 접근을 허용하세요. 그러면 Maglev가 가능할 때는 그곳에 직접 쓰고, 그렇지 않으면 각 파일을 다운로드가 끝날 때 복사합니다.

## 막힌 문제 풀기

[저장 공간 오류 메시지](/maglev/docs/errors/storage)에서 `DISK_FULL`, `PERMISSION`, `STORAGE_UNAVAILABLE`, `FILE_TOO_LARGE` 같은 코드를 찾아보세요.
