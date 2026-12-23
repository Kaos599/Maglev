---
title: "Maglev가 사용하는 Android 권한"
description: "Maglev가 선언하는 모든 Android 권한, 각 권한이 필요한 정확한 기능, 나중에 끄는 방법, 그리고 Maglev가 절대 요청하지 않는 민감한 권한을 정리합니다."
sidebar:
  order: 4
---

Maglev는 다운로더에 필요한 권한만 요청합니다. 대부분은 Android가 설치 시 별도 창 없이 부여하는 일반 권한입니다. 확인 창은 알림(Android 13 이상), 저장 공간(Android 10 이하), 그리고 첫 실행 중 **Allow**를 눌렀을 때의 배터리 예외 설정에만 표시됩니다.

## Maglev가 선언하는 권한

| 권한 | Maglev가 사용하는 이유 |
| --- | --- |
| `INTERNET` | 파일과 토렌트를 다운로드하고, 동영상 페이지를 열고, 새 버전을 확인합니다. |
| `ACCESS_NETWORK_STATE` | 온라인 상태인지, 연결이 Wi-Fi인지 모바일 데이터인지 읽어 Wi-Fi only와 다른 네트워크 규칙을 적용할 수 있게 합니다. |
| `CHANGE_NETWORK_STATE` | 다운로드가 Wi-Fi를 사용하는 동시에 Boost가 모바일 데이터 연결을 요청할 수 있어 둘이 함께 작동합니다. |
| `ACCESS_WIFI_STATE` | Wi-Fi에 연결되어 있는지 읽어 Wi-Fi only에 사용하고, 다운로드 중에는 Wi-Fi 잠금을 유지합니다. 네트워크 이름은 읽지 않습니다. |
| `WAKE_LOCK` | 다운로드가 실행되는 동안 프로세서와 Wi-Fi를 깨어 있게 유지해 화면이 꺼져도 중단되지 않게 합니다. |
| `FOREGROUND_SERVICE` | 알림과 함께 포그라운드 서비스에서 다운로드를 실행해 앱을 나가도 Android가 중단하지 않게 합니다. |
| `FOREGROUND_SERVICE_DATA_SYNC` | 백그라운드에서 데이터를 전송하는 서비스 유형을 선언합니다. |
| `FOREGROUND_SERVICE_SPECIAL_USE` | Android 14 이상에서 6시간 제한이 없는 피어 간 전송을 위한 서비스 유형을 선언합니다. |
| `POST_NOTIFICATIONS` | 다운로드 진행률, 완료 알림, 서비스 알림을 표시합니다. Android 13 이상에서는 Maglev가 알림을 표시하기 전에 Android가 허용을 요청합니다. |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | 첫 실행에서 배터리 설정 화면을 열어 Maglev가 계속 실행되도록 허용할 수 있게 합니다. 확인은 Android가 직접 표시합니다. |
| `WRITE_EXTERNAL_STORAGE` | Android 10 이하에서 완료된 파일을 Download/Maglev에 저장합니다. 해당 버전에만 제한되므로 최신 Android는 이 권한을 요청하지 않습니다. |

엔진 모듈도 두 가지 일반 권한을 선언합니다. `RECEIVE_BOOT_COMPLETED`는 재부팅이나 앱 업데이트 후 미완료 다운로드를 다시 시작하고, `POST_PROMOTED_NOTIFICATIONS`는 Android 16 이상에서 다운로드 알림이 Live Update로 표시될 수 있게 합니다.

## 업데이터 권한

앱 내 업데이터는 매니페스트에 다음 권한을 추가합니다. 스토어용 빌드는 스토어가 업데이트를 직접 설치하므로 업데이터와 이 권한들을 제거합니다.

| 권한 | 업데이터가 사용하는 이유 |
| --- | --- |
| `REQUEST_INSTALL_PACKAGES` | 다운로드한 Maglev APK를 Android 설치 프로그램에 넘깁니다. |
| `UPDATE_PACKAGES_WITHOUT_USER_ACTION` | Android 12 이상에서 같은 설치 프로그램의 업데이트가 확인 화면을 건너뛰게 합니다. |
| `ENFORCE_UPDATE_OWNERSHIP` | Android 14 이상에서 업데이터가 업데이트의 소유권을 주장할 수 있어 Android가 이를 허용합니다. |

## Maglev가 요청하지 않는 권한

Maglev는 위치 권한을 절대 요청하지 않습니다. 연락처, 카메라, 마이크, 전화, SMS, 오버레이 권한도 요청하지 않습니다. 오버레이(`SYSTEM_ALERT_WINDOW`), 생체 인식(`USE_BIOMETRIC`), 지문(`USE_FINGERPRINT`) 권한은 명시적으로 차단되어 있어, 라이브러리가 요청하더라도 앱에 포함되지 않습니다. Maglev는 이 중 어느 것도 사용하지 않습니다.
