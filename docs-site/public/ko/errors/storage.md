# 저장 공간 오류 메시지

_여유 공간 부족, SD 카드의 FAT32 4GB 제한, 없는 폴더, 읽기 전용 경로, Android 권한에 관한 Maglev의 저장 공간 오류를 해결하세요._

파일 저장, 여유 공간, SD 카드, 폴더 권한에 관한 메시지입니다.

관련: [파일 저장 위치](/maglev/docs/guides/storage-and-folders)

## 메시지

### Storage full

휴대폰에 이 다운로드를 저장할 여유 공간이 부족합니다.

**해야 할 일:** 저장 공간 알림에서 공간을 확보하거나 오래된 파일을 삭제한 뒤 이어받으세요.

관련: [파일 저장 위치](/maglev/docs/guides/storage-and-folders)

Code: DISK_FULL

### Can't save to this folder

Android가 선택한 다운로드 폴더에 대한 Maglev의 접근 권한을 회수했습니다.

**해야 할 일:** **Pick folder again**을 누르고 폴더를 선택하세요.

관련: [파일 저장 위치](/maglev/docs/guides/storage-and-folders)

Code: PERMISSION

### Storage isn't available

선택한 폴더나 SD 카드가 마운트 해제되었거나 연결이 끊어졌습니다.

**해야 할 일:** SD 카드를 다시 넣거나 **Pick folder again**을 눌러 `Download/Maglev`로 돌아가세요.

관련: [파일 저장 위치](/maglev/docs/guides/storage-and-folders)

Code: STORAGE_UNAVAILABLE

### File is too large for this storage

구형 FAT32 SD 카드는 4GB보다 큰 파일 하나를 저장할 수 없습니다.

**해야 할 일:** 대신 내부 저장 공간(`Download/Maglev`)에 다운로드하세요.

관련: [파일 저장 위치](/maglev/docs/guides/storage-and-folders)

Code: FILE_TOO_LARGE

### Couldn't copy file to your folder

Maglev가 다운로드는 끝냈지만 선택한 폴더로 옮기지 못했습니다.

**해야 할 일:** 여유 공간과 폴더 권한을 확인한 뒤 **Retry**를 누르세요.

Code: COPY_FAILED
