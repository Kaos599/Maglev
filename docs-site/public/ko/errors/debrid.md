# Debrid 오류 메시지

_TorBox, AllDebrid, Real-Debrid, Offcloud로 토렌트를 보낼 때 표시되는 오류 메시지를 해결하세요. API 키, 만료된 요금제, 실패한 작업을 다룹니다._

debrid 서비스가 토렌트를 중단하거나 거부할 때 표시되는 메시지입니다. 중단된 작업은 모두 직접 다운로드로 대체할 수 있습니다. 메시지는 TorBox를 예로 들며, 사용 중인 서비스에서는 해당 서비스의 이름이 표시됩니다.

관련: [debrid 서비스](/maglev/docs/guides/debrid)

## 메시지

### TorBox signed you out

계속하려면 다시 로그인하세요.

Code: DEBRID_SIGN_IN

### TorBox wants to confirm this sign-in

TorBox에서 보낸 이메일을 연 뒤 다시 시도하세요.

Code: DEBRID_CONFIRM

### TorBox has closed this account

연결을 해제하거나, 대신 직접 다운로드하세요.

Code: DEBRID_ACCOUNT_CLOSED

### Your TorBox plan doesn't allow this

대신 직접 다운로드하세요.

Code: DEBRID_PLAN

### Your TorBox plan can't be used from apps

직접 다운로드하거나 유료 TorBox 요금제로 바꾸세요.

Code: DEBRID_PLAN_NO_APPS

### Too big for your TorBox plan

이 토렌트는 TorBox 요금제의 크기 제한을 넘습니다. 대신 직접 다운로드하세요.

Code: DEBRID_TOO_LARGE

### Your TorBox account is full

활성 다운로드가 모두 사용 중입니다. 하나가 끝나면 다시 시도하세요.

Code: DEBRID_LIMIT

### You've used today's TorBox download allowance

나중에 다시 시도하거나 직접 다운로드하세요.

Code: DEBRID_QUOTA

### TorBox isn't answering

Maglev가 자동으로 다시 시도합니다.

Code: DEBRID_UNAVAILABLE

### TorBox couldn't fetch this torrent

공유하는 사람이 없는 것일 수 있습니다.

Code: DEBRID_FAILED

### TorBox refused this torrent

대신 직접 다운로드하세요.

Code: DEBRID_REFUSED

### TorBox doesn't allow this network

VPN을 끄거나 다른 네트워크에서 시도하세요.

Code: DEBRID_NETWORK_REFUSED

### This torrent is no longer on TorBox

해당 서비스에서 삭제되었습니다.

Code: DEBRID_GONE

### This was sent with another TorBox account

지금 사용하는 계정으로 다시 보내세요.

Code: DEBRID_OTHER_ACCOUNT

### TorBox had a problem

문제가 발생했습니다. 다시 시도하거나 직접 다운로드하세요.

Code: DEBRID_UNKNOWN
