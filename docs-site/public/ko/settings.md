# Maglev 설정 참조

_Android용 Maglev의 39개 Settings 화면과 245개 옵션을 쉬운 설명과 기본값과 함께 모두 정리한 전체 색인입니다. 찾는 설정을 바로 찾을 수 있습니다._

Maglev의 **Settings** 탭 맨 위 검색 상자를 이용하면 원하는 옵션으로 바로 이동해 강조 표시할 수 있습니다. 이 페이지는 39개 화면에 걸쳐 245개 옵션을 모두 나열합니다.

## About

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Help and guides | General | 브라우저에서 Maglev 사용자 안내서를 엽니다. |
| Report a bug | General | 앱 버전과 휴대폰 정보가 채워진 GitHub 버그 양식을 엽니다. 가능하면 디버그 로그나 충돌 보고서를 함께 첨부하세요. |
| Export debug log | General | 파일 이름과 웹사이트 주소가 포함될 수 있다는 경고 후 디버그 로그를 만들고 공유 시트를 엽니다. 버그를 신고할 때 사용하고, 신뢰하는 사람에게만 공유하세요. |
| Built by Kaos | General | 개발자 Kaos를 소개하고 GitHub에서 Maglev 소스 코드를 엽니다. |
| Reddit community | General | Reddit의 Maglev 커뮤니티 r/MaglevDownloader를 엽니다. |
| Support Maglev | General | Maglev를 후원하는 방법을 엽니다: GitHub Sponsors, Ko-fi, UPI. Maglev를 무료이고 광고 없이 유지하는 데 돕고 싶을 때 사용하세요. |
| Clear crash log | General | 이 휴대폰에 저장된 충돌 로그를 삭제합니다. 충돌 로그가 있을 때만 표시됩니다. |
| Website | General | 브라우저에서 Maglev 웹사이트를 엽니다. 빌드에 웹사이트 주소가 포함된 경우에만 표시됩니다. |
| Privacy policy | General | 브라우저에서 개인정보 처리방침을 엽니다. 빌드에 개인정보 처리방침 주소가 포함된 경우에만 표시됩니다. |
| Open-source license | General | GPL-3.0을 보여 주고 라이선스 페이지를 엽니다. |
| Source code on GitHub | General | GitHub에서 Maglev 소스 코드를 엽니다. |
| Copy crash report | General | 버그 보고서에 붙여넣을 수 있도록 충돌 보고서를 복사합니다. 충돌 로그가 있을 때만 표시됩니다. |
| Clear slow start notes | General | 기록된 느린 시작 노트를 제거합니다. |
| Copy slow start report | General | 느린 시작 보고서를 클립보드에 복사해 버그 보고서에 붙여넣을 수 있게 합니다. |

## Adding and finishing

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Close when done | When downloads finish | 마지막 다운로드가 끝나면 Maglev를 닫습니다. 기본값: Off. |
| Resume after restart | When downloads finish | 휴대폰이 재시작되거나 Maglev가 업데이트된 뒤 다운로드를 이어갑니다. 기본값: On. |
| Start shared links right away | Adding downloads | 공유된 마그넷 링크, 토렌트 파일, 파일 링크를 카드 없이 모든 파일과 함께 바로 시작합니다. 기본값: Off. 파일 관리자에서 연 토렌트 파일은 여전히 어떤 파일을 받을지 묻고, 웹 페이지는 여전히 카드를 표시합니다. |
| Ask about copied links | Adding downloads | Maglev를 열 때 클립보드에 있는 링크를 다운로드할지 묻습니다. 기본값: On. Maglev가 클립보드를 읽으면 Android가 안내를 표시합니다. |
| Parts per download | Link downloads | 새로 설치하면 Auto가 연결 수를 조절합니다. 수동으로 최대 32개까지 선택할 수 있습니다. 업데이트 시 이전 값을 최대 32개까지 유지하며, 선택한 적이 없으면 8개를 유지합니다. |
| Video stream parts at once | Link downloads | 동영상 스트림의 조각을 동시에 몇 개 가져올지 정합니다. 기본값: 6. 빠른 연결에서는 더 빠를 수 있고 메모리를 더 씁니다. |
| Retry failed downloads | Link downloads | 실패한 링크 다운로드가 스스로 다시 시도하기 전까지 기다릴 시간을 1~1440분 또는 Off로 정합니다. 기본값: 5 min. 잘못된 연결이나 바쁜 서버 때문에 실패한 다운로드만 다시 시도합니다. |
| Retry with no limit | Link downloads | 실패한 다운로드를 세 번 시도 후 멈추지 않고 같은 간격으로 계속 재시도합니다. 기본값: Off. Retry failed downloads가 Off가 아닐 때만 표시됩니다. |

## Advanced network

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Incoming port | Connection | 피어의 수신 연결을 받는 포트로 1024~65535입니다. 기본값: 6881. |
| UPnP | Connection | 라우터에 수신 포트를 자동으로 열도록 요청합니다. 기본값: On. |
| DHT | Connection | 분산 해시 테이블을 통해 트래커 없이 피어를 찾습니다. 기본값: On. |
| Local peer discovery | Connection | 로컬 네트워크에서 같은 토렌트의 피어를 찾습니다. 기본값: On. |
| SOCKS5 proxy | Proxy | 피어와 웹 트래픽을 SOCKS5 프록시로 보냅니다. 기본값: Off. |
| Host | Proxy | SOCKS5 프록시의 주소입니다. 기본값: 127.0.0.1. |
| Port | Proxy | SOCKS5 프록시가 수신하는 포트입니다. 기본값: 1080. |
| Username | Proxy | 로그인이 필요한 프록시의 사용자 이름입니다. 기본값: None. |
| Password | Proxy | 로그인이 필요한 프록시의 비밀번호입니다. 기본값: None. |
| Encrypt peer connections | Encryption | 피어 연결을 가능할 때, 항상, 또는 절대 암호화할지 고릅니다. 기본값: When possible. |
| Block bad addresses | IP blocklist | 고른 차단 목록 파일에 주소가 있는 피어를 차단합니다. 기본값: Off. |

## Appearance

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Mode | General | 앱 모양을 정합니다: OLED, Dim, Light, System. 기본값: OLED. 휴대폰의 다크·라이트 설정을 따르려면 System을 고르세요. |
| Accent | General | 버튼, 활성 상태, 진행률에 쓰는 강조 색을 고릅니다. 기본값: Lime. |
| Font | General | 인터페이스 글꼴 스타일을 Clean, Retro, Mono 중에서 고릅니다. 기본값: Clean. 고르는 즉시 적용됩니다. |
| Download page look | General | 다운로드 페이지에 각 다운로드가 얼마나 자세히 표시될지 Compact 또는 Detailed로 고릅니다. 기본값: Compact. Detailed는 용량, 연결, 시간 정보를 더합니다. |
| Transfer name lines | General | 카드에서 긴 전송 이름이 사용할 줄 수를 정하거나 Full name으로 전부 표시합니다. 기본값: 2. |
| File name lines | General | 토렌트 파일 목록에서 긴 파일·폴더 이름이 사용할 줄 수를 정하거나 Full name으로 전부 표시합니다. 기본값: 2. |
| Speed totals | General | 다운로드와 업로드 전체 속도를 Pause all과 함께 전송 목록 위에 표시합니다. 기본값: Off. |
| Tabs | General | 막대에 표시할 탭과 순서를 고릅니다. Transfers와 Settings는 항상 표시됩니다. 기본값: Feeds는 숨김. Assistant 탭은 Settings에서 Assistant가 켜져 있을 때만 나타납니다. |
| Reorder tabs | General | 탭을 위아래로 움직여 순서를 바꾸는 시트를 엽니다. |
| App icon | General | 홈 화면에서 Maglev가 쓰는 런처 아이콘을 고릅니다. 기본값: Teal. Android 전용이며, Maglev를 나가면 변경이 나타납니다. |
| Swipe to pause or remove | General | 다운로드를 오른쪽으로 밀어 일시정지·이어받기, 왼쪽으로 밀어 목록에서 제거할 수 있습니다. 기본값: On. 목록에서 제거해도 파일은 남습니다. |
| Vibration | General | 탭할 때, 다운로드가 시작될 때, 끝날 때의 짧은 진동을 켜거나 끕니다. 기본값: On. 알림 진동은 대신 Android 설정에서 정합니다. |
| Show file type icons in Transfers | General | Transfers의 각 다운로드에 파일 종류 아이콘을 표시합니다. 기본값: On. |

## Assistant

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Assistant | General | Assistant 탭을 추가합니다. 끄면 탭이 숨겨지고 어디로도 아무것도 전송되지 않습니다. 기본값: Off. |
| Tokens used | General | 이 휴대폰에서 Assistant가 주고받은 토큰 수이며 둘째 줄에 입력과 출력이 표시됩니다. 처음 사용한 뒤에만 나타납니다. |
| Show the usage notice again | General | 다음에 Assistant 탭을 열 때 사용 안내를 다시 보여 줍니다. 안내를 한 번 수락한 뒤에만 표시됩니다. |
| Address | Provider | Ollama처럼 직접 운영하는 OpenAI 호환 서버가 실행 중인 컴퓨터의 주소입니다. Custom 제공자에서 나타나며, 사설 주소에서는 http가 허용됩니다. |
| Use another provider or paste a key | Provider | 제공자 폼을 열어 제공자를 고르고 API 키를 붙여넣고 모델을 골라 테스트합니다. 키는 보안 저장소에 보관됩니다. |

## Auto-download

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Download new items automatically | General | 백그라운드에서 피드를 확인하고 조건에 맞는 토렌트를 추가합니다. 기본값: Off. |
| Check every | General | 자동 다운로드가 켜져 있을 때 백그라운드 확인 주기입니다. 기본값: 30 min. |
| Add rule | Rules | 어떤 새 피드 항목을 어느 피드에서 다운로드할지 고르는 규칙 편집기를 엽니다. |
| Check now | Status | 다음 확인을 기다리지 않고 바로 피드를 확인합니다. 위의 상태가 찾은 내용을 보여 줍니다. |
| Open Feeds | Rules | 피드를 구독하는 Feeds 탭을 엽니다. 하나를 구독하기 전까지 Add rule 자리를 대신합니다. |
| Skip episodes I already have | Rules | 같은 에피소드의 다른 화질이 나타나도 각 에피소드를 한 번만 추가합니다. 끄면 조건에 맞는 모든 항목을 추가합니다. 기본값: On. |
| Start paused | Rules | 추가된 토렌트가 일시정지된 상태로 기다립니다. 기본값: Off. |
| Rule is on | Rules | 이 규칙의 실행 여부입니다. 끄면 목록에 남지만 아무것도 추가하지 않습니다. 기본값: On. |

## Backup and restore

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Export backup | General | 설정, 북마크, 목록, 토렌트, 다운로드를 비밀번호·API 키·토큰 없이 백업 파일 하나로 저장합니다. 휴대폰을 바꾸기 전이나 원하는 대로 설정한 뒤 실행하세요. |
| Restore from backup | General | 백업 파일을 열어 담긴 내용을 보여 주므로 복원할 항목을 고를 수 있습니다. |
| Settings | What to restore | 설정, 브라우저 환경설정, 북마크, 업데이트와 목록 선택을 복원합니다. 확인 후 이 휴대폰의 설정을 대체합니다. |
| Search sources | What to restore | 검색 소스와 켜 둔 소스를 복원합니다. |
| Feeds, rules and watched titles | What to restore | 피드, 자동 다운로드 규칙, 감시 중인 제목을 복원합니다. |
| Schedule | What to restore | 예약 다운로드와 해당 규칙을 복원합니다. |
| Assistant | What to restore | 어시스턴트 환경설정을 복원합니다. |
| Torrents | What to restore | 백업의 토렌트를 일시정지 상태로 다시 추가합니다. 파일은 백업에 없으므로 Maglev가 먼저 저장 폴더를 확인합니다. |
| Downloads | What to restore | 백업의 다운로드를 일시정지 상태로 다시 추가합니다. 파일은 백업에 없으므로 Maglev가 먼저 저장 폴더를 확인합니다. |
| Include stats | General | 다운로드 통계를 백업에 추가하며, 다운로드한 것의 이름과 출처 사이트도 포함됩니다. 기본값: Off. |
| Stats | What to restore | 백업 파일에 저장된 통계를 복원합니다. 파일에 통계가 있을 때만 표시됩니다. |

## Browser

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Bookmarks | Your pages | 저장한 페이지를 열어 검색, 이름 변경, 제거할 수 있습니다. |
| Import bookmarks | Your pages | HTML 파일이나 Safari ZIP에서 북마크를 가져옵니다. |
| Export bookmarks | Your pages | 북마크를 다른 브라우저가 가져올 수 있는 HTML 파일로 저장합니다. |
| History | Your pages | 방문한 페이지를 날짜별로 묶어 엽니다. |
| General | Browsing | 검색 엔진, 글자 크기, 페이지, 링크, 탭 같은 브라우저 일반 설정을 엽니다. |
| Start page | Browsing | 자주 방문하는 사이트와 북마크를 위한 시작 페이지 설정을 엽니다. |
| Privacy and site data | Privacy and safety | 시크릿 모드, 방문 기록, 쿠키, 데이터 지우기 설정을 엽니다. |
| Ads and pop-ups | Privacy and safety | 광고 차단, 필터 목록, 허용 사이트, 팝업 설정을 엽니다. |
| Found files and security | More | 찾은 파일과 보안 스위치를 엽니다. |

## Browser · Ads and pop-ups

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Ad blocking | Ads | 여는 페이지에서 광고와 추적기를 차단합니다. 기본값: On. 차단 때문에 사이트가 작동하지 않을 때만 끄세요. |
| Allowed sites | Ads | 차단이 꺼져 있어 광고와 추적기가 로드되는 사이트입니다. 여기서 사이트를 제거하면 다시 차단됩니다. |
| Ask me | Pop-ups and redirects | 팝업이 열리기 전에 카드로 묻습니다. 이것이 기본값입니다. |
| Always block | Pop-ups and redirects | 묻지 않고 팝업과 리디렉션을 차단합니다. |
| Always allow | Pop-ups and redirects | 묻지 않고 새 탭에서 팝업을 열게 합니다. |
| Sites with their own setting | Pop-ups and redirects | 해당 사이트만을 위해 팝업이나 리디렉션 규칙을 정한 모든 사이트입니다. |
| Filter lists | Ads | 무엇을 차단할지 정하는 목록을 각각의 스위치와 함께 엽니다. 목록을 켜거나 끄거나 업데이트하려면 여세요. |
| Blocked pop-ups | Pop-ups and redirects | 사이트별로 차단된 팝업을 나열하며, 여기서 차단을 풀거나 대신 허용할 수 있습니다. |

## Browser · Allowed sites

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Search sites | General | 주소 일부를 입력하면 허용 사이트를 필터링합니다. |
| Blocking on this site | General | Blocking on this site가 꺼져 있어 광고가 로드되는 사이트입니다. 페이지의 ⋮ 메뉴에서 사이트의 차단을 끄고, 여기서 제거하면 다시 차단됩니다. |

## Browser · Blocked pop-ups

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Search sites | General | 사이트나 차단된 링크 주소로 차단된 팝업 목록을 필터링합니다. |

## Browser · Filter lists

| 옵션 | 섹션 | 참고 |
|---|---|---|
| EasyList | Built in | 대부분의 웹사이트에서 광고를 차단합니다. 기본값: On. |
| uBlock Origin filters | Built in | EasyList가 놓치는 광고와 팝업을 더 차단합니다. 기본값: On. |
| EasyPrivacy | Built in | 사이트를 옮겨 다닐 때 따라오는 추적기를 차단합니다. 기본값: On. |
| uBlock Origin privacy | Built in | 링크에 추가된 추적을 포함해 추적기를 더 차단합니다. 기본값: On. |
| uBlock Origin badware | Built in | 사기와 악성 코드로 알려진 사이트를 차단합니다. 기본값: On. |
| uBlock Origin unbreak | Built in | 페이지가 계속 작동하도록 사이트에 필요한 것은 통과시킵니다. 기본값: On. |
| uBlock Origin quick fixes | Built in | 다른 목록이 망가뜨린 사이트를 위한 당일 수정을 적용합니다. 기본값: On. |
| Adblock Warning Removal List | Built in | 일부 사이트가 보여 주는 “광고 차단기를 끄세요” 차단 벽을 없앱니다. 기본값: On. |
| Maglev fixes | Built in | 다른 목록이 놓치는 로그인 팝업과 앱에서 열기 배너를 잡아냅니다. 기본값: On. |
| HaGeZi Pro: trackers and telemetry | Built in | DNS 차단기가 잡는 추적, 텔레메트리, 광고 서버를 차단합니다. 기본값: Off. 기본 목록보다 넓은 범위가 필요하면 켜세요. |
| StevenBlack hosts | Built in | 광고와 악성 코드 주소의 방대한 hosts 목록을 추가합니다. 기본값: Off. 기본 목록보다 넓은 범위가 필요하면 켜세요. |
| Malware | Malware | 사기, 피싱, 악성 다운로드를 퍼뜨리는 사이트를 위한 uBlock Origin 목록의 Malware 그룹입니다. |
| Multipurpose | Multipurpose | 광고와 추적 서버를 차단하는 일반 hosts 목록의 Multipurpose 그룹입니다. |
| Annoyances | Annoyances | 쿠키 안내, 소셜 위젯, 팝업 오버레이를 숨기는 목록의 Annoyances 그룹입니다. |
| Regions | Regions | 언어와 국가별 목록과 켜진 목록 수를 보여 줍니다. |
| Add list address | Built in | 직접 가진 hosts 또는 필터 목록을 https 주소로 추가합니다. 사이트나 지인이 링크로 준 목록에 사용하세요. |
| Update now | General | 켜진 모든 목록의 최신 버전을 다운로드합니다. 목록이 오래된 것 같거나 차단이 뭔가를 놓치면 누르세요. |

## Browser · Found files and security

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Hide small files in Find videos | Found files | 찾은 파일 목록에서 1 MB 미만의 동영상·오디오와 50 KB 미만의 이미지를 숨깁니다. 기본값: On. |
| Name found files after the page | Found files | 사이트가 의미 없는 이름을 줄 때 찾은 파일을 페이지 이름으로 짓습니다. 기본값: On. |
| Show Found button | Found files | 웹 페이지 위에 Found 버튼을 표시합니다. 길게 눌러 끌면 옮길 수 있으며, Found는 페이지 ⋮ 메뉴에도 항상 있습니다. 기본값: On. |
| Use https when possible | Security | 일반 http 주소보다 보안 https 주소를 먼저 시도합니다. 기본값: On. |

## Browser · General

| 옵션 | 섹션 | 참고 |
|---|---|---|
| DuckDuckGo | Search engine | 기본 엔진으로, 주소 대신 단어를 입력하면 DuckDuckGo로 검색합니다. |
| Add search engine | Search engine | 검색어가 들어갈 자리에 %s를 둔 직접 만든 검색 엔진을 최대 여덟 개까지 추가합니다. SearXNG나 Kagi처럼 목록에 없는 엔진에 사용하세요. |
| Google | Search engine | 주소 대신 단어를 입력하면 Google로 검색합니다. |
| Bing | Search engine | 주소 대신 단어를 입력하면 Bing으로 검색합니다. |
| Brave | Search engine | 주소 대신 단어를 입력하면 Brave로 검색합니다. |
| Open links from other apps | Links from other apps | 다른 앱이 여는 링크에 대해 Maglev를 기본 브라우저로 만듭니다. 기본값: On. 끄면 Android가 다른 브라우저를 쓰거나 매번 물어보게 합니다. |
| Desktop site by default | Pages | 기본적으로 사이트에 데스크톱 버전을 요청합니다. 기본값: Off. |
| Text size | Text size | 페이지 글자 크기를 50%~200%로 정합니다. 기본값: 100%. 작은 페이지에서 글씨가 읽기 어려우면 올리세요. |
| Open links in this group | Tabs | 탭이 연 링크를 그 탭의 그룹에 넣습니다. 기본값: Off. 탭을 그룹으로 관리한다면 켜세요. |
| Dark pages | Pages | Maglev가 어두울 때 밝은 모양만 있는 페이지를 어둡게 바꿉니다. 기본값: On. |

## Browser · Privacy and site data

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Clear browsing data | Cookies and site data | 방문 기록, 쿠키, 사이트 데이터, 캐시된 페이지를 각각의 체크박스와 함께 지웁니다. 사이트에서 로그아웃하거나 공간을 확보할 때 사용하세요. |
| Private browsing | History | 방문 기록과 열린 탭을 남기지 않고, 브라우저를 나갈 때 쿠키와 캐시된 페이지를 지웁니다. 기본값: Off. 저장하고 싶지 않은 탐색을 위해 켜세요. |
| Keep pop-up and ad choices from private tabs | History | 시크릿 모드가 끝난 뒤에도 시크릿 탭에서 고른 팝업·광고 선택을 유지합니다. 기본값: Off. 그 선택이 계속 남길 원하면 켜세요. |
| Save history | History | 이 휴대폰에서 연 페이지를 보관합니다. 기본값: On. |
| Suggest from history | History | 입력하는 동안 주소 표시줄 아래에 일치하는 페이지를 보여 줍니다. 기본값: On. |
| Clear history when Maglev closes | History | Maglev가 닫힐 때와 다음에 시작될 때 방문 기록을 지웁니다. 기본값: Off. |
| Clear history | History | 최근 한 시간부터 전체까지 원하는 범위의 저장된 방문 기록을 제거합니다. |
| Block cookies from other sites | Cookies and site data | 주소 표시줄에 있는 사이트가 아닌 다른 사이트가 설정한 쿠키를 거부합니다. 기본값: On. |
| Ask sites not to sell or share my data | Cookies and site data | 사이트에 데이터를 판매하거나 공유하지 말라고 요청하는 Global Privacy Control 신호를 보냅니다. 기본값: On. |

## Browser · Sites with their own setting

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Block automatic redirects | General | 이 사이트가 스스로 다른 사이트로 이동하지 못하게 막습니다. 기본값: Off. 계속 다른 곳으로 리디렉션하는 사이트에 켜세요. |
| Add destination | General | 이 사이트가 스스로 리디렉션할 수 있는 주소를 추가합니다. |
| Pop-ups | General | 이 사이트의 팝업을 정합니다: 브라우저 기본값, 항상 허용, 항상 차단. 기본값: Use browser default. |
| Add site | General | 주소를 입력한 뒤 해당 사이트의 자체 설정을 엽니다. 한 사이트에 자체 팝업·리디렉션 규칙이 필요할 때 사용하세요. |
| Search sites | General | 주소 일부를 입력하면 사이트 목록을 필터링합니다. |

## Browser · Start page

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Show often visited sites | On a blank tab | 빈 탭에서 방문 기록을 바탕으로 가장 자주 여는 사이트를 보여 줍니다. 기본값: On. |
| Show bookmarks | On a blank tab | 빈 탭에서 북마크를 타일로 보여 줍니다. 기본값: On. |

## Debrid services

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Debrid services | General | 자체 서버에서 토렌트를 다운로드하고 직접 링크로 파일을 보내 주는 유료 debrid 서비스를 연결합니다. Maglev는 debrid 없이도 똑같이 작동합니다. |
| Use debrid | General | 토렌트를 추가할 때 Direct 또는 Debrid 선택을 보여 줍니다. 기본값: Off. |
| TorBox | Services | TorBox 시트를 열어 코드로 로그인하거나 API 키를 붙여넣고 연결을 해제합니다. Free 요금제는 앱에서 사용할 수 없으므로 유료 요금제가 필요합니다. |
| AllDebrid | Services | AllDebrid 시트를 열어 PIN으로 로그인하거나 API 키를 붙여넣고 연결을 해제합니다. 실험적 기능이며 유료 요금제가 필요합니다. |
| Real-Debrid | Services | Real-Debrid 시트를 열어 코드로 로그인하거나 API 토큰을 붙여넣고 연결을 해제합니다. 실험적 기능이며 유료 요금제가 필요합니다. |
| Offcloud | Services | Offcloud 시트를 열어 API 키를 붙여넣고 연결을 해제합니다. 실험적 기능이며 유료 요금제가 필요합니다. |
| Default for new torrents | Adding torrents | Add torrent가 처음에 고르는 값을 Direct 또는 연결된 서비스로 정합니다. 기본값: Direct. |
| If the service doesn't have it | Adding torrents | 서비스가 토렌트를 캐시하지 않았을 때 할 일을 고릅니다: 묻기, 서비스에서 가져오기, 직접 다운로드. 기본값: Ask. |
| Remove from the service after download | Adding torrents | 파일이 휴대폰에 도착하면 debrid 계정에서 토렌트를 제거해 공간을 비웁니다. 기본값: On. |

## Languages

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Your languages | Your languages | Maglev가 시도할 언어를 순서대로 보여 주며, 화살표로 순서를 바꾸고 닫기 버튼으로 각 언어를 제거합니다. 기본값: 비어 있음, 휴대폰 설정을 따름. |
| All languages | All languages | 모든 언어를 검색하고 하나를 눌러 목록에 추가합니다. |

## Licenses

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Read the license | General | GitHub에서 Maglev가 사용하는 라이선스인 GNU General Public License v3.0 전체 문구를 엽니다. |
| Built with | General | Maglev가 기반으로 쓰는 오픈소스 프로젝트를 각각의 라이선스와 함께 보여 주며, 하나를 누르면 해당 페이지가 열립니다. |

## Network

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Wi-Fi only | General | 모바일 데이터에 연결된 동안 다운로드를 일시정지합니다. 기본값: Off. |
| Share on mobile data | General | 완료된 토렌트가 모바일 데이터에서 업로드를 계속하게 합니다. 끄면 공유가 Wi-Fi를 기다립니다. 기본값: Off. |
| Only download over a VPN | General | VPN이 연결되어 있지 않으면 다운로드를 일시정지합니다. 기본값: Off. |
| Advanced | General | 포트, 피어 찾기, 프록시, 암호화, IP 차단 목록을 위한 고급 네트워크 설정을 엽니다. |

## Notifications

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Finished-download alerts | General | 완료 알림의 소리와 배너를 고르는 Android 설정을 엽니다. |
| Live progress in status bar | General | Android 16 이상에서 화면 맨 위에 다운로드 진행률을 표시합니다. 이 행은 Maglev를 위한 Android의 라이브 업데이트 설정을 엽니다. |
| How downloads look in notifications | General | 다운로드가 요약 알림 하나를 공유할지, 최대 다섯 개까지 각자 알림을 받을지 고릅니다. 기본값: One summary. |
| Own notification for big downloads | General | 요약 알림을 쓰는 동안 1 GB가 넘는 다운로드에 별도 알림을 줍니다. 기본값: Off. 다운로드가 요약 알림을 쓸 때만 표시됩니다. |

## OpenSubtitles

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Use OpenSubtitles | General | 파일 지문과 제목으로 OpenSubtitles를 검색합니다. 기본값: API 키를 추가하기 전까지 Off. |
| Use for automatic subtitles | Today's allowance | 새 동영상의 자동 자막 검색이 일일 한도 내에서 OpenSubtitles 다운로드를 사용하게 합니다. 기본값: Off. |

## Power

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Charging only | General | 휴대폰이 전원에 연결되어 있을 때만 다운로드합니다. 기본값: Off. |
| Pause below | General | 배터리가 이 비율 아래로 떨어지면 다운로드를 일시정지합니다. 기본값: 20%. 어떤 배터리 잔량에서도 다운로드하게 하려면 Off로 설정하세요. |

## Release notes

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Release notes | General | 설치한 버전의 릴리즈 노트를 제목별 카드로 보여 줍니다. 업데이트 후 무엇이 바뀌었는지 보려면 여세요. |

## Scheduling

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Use a schedule | General | 일정을 켜서 정한 시간에 규칙이 다운로드를 일시정지하거나 느리게 합니다. 기본값: Off. 아래 줄에 활성 규칙이나 다음 변경 시각이 표시됩니다. |
| Only download at night | General | 07:00부터 01:00까지 다운로드를 일시정지해 01:00~07:00에만 실행하는 규칙을 추가합니다. 해당 규칙이 생기면 버튼이 사라집니다. |
| Add rule | Rules | 요일, 시간, 다운로드를 일시정지할지 속도를 제한할지 고르는 새 규칙을 엽니다. 시트는 매일 09:00~17:00 Pause로 열리며, 저장하기 전에 바꿀 수 있습니다. |

## Search sources

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Show adult sources | What sources to show | 성인 소스를 껐다 켤 수 있도록 Off로 나열하며, 끄면 모두 꺼지고 Adult 카테고리가 사라집니다. 기본값: Off. |
| Include adult results in All | What sources to show | 성인 소스가 켜져 있을 때 그 결과를 All에도 섞습니다. 끄면 Adult 칩 아래에만 남습니다. 기본값: Off. |
| Warn about risky sources | What sources to show | 가짜나 유해한 업로드로 알려진 소스의 결과에 표시를 붙입니다. 기본값: On. |
| Clear robot-check passes | What sources to show | 사이트별로 저장된 로봇 확인 통과 기록을 잊어 다시 확인받게 합니다. 한 번 통과한 뒤에만 나타납니다. |
| Wait for slow sources | How search behaves | 검색에서 느린 소스를 포기하기 전까지 얼마나 기다릴지 정합니다. 기본값: 8 s. |
| Results per source | How search behaves | 한 번의 검색에서 각 소스에서 가져올 최대 결과 수입니다. 기본값: 50. |
| Trusted uploaders only | How search behaves | Pirate Bay의 일반 회원 업로드를 숨깁니다. 기본값: On. |
| Hide dead torrents | How search behaves | 아무도 공유하지 않는 결과를 뺍니다. 기본값: On. |
| Show sources for | Show sources for | On/Off 목록을 Movies나 TV 같은 콘텐츠 종류별 소스로 필터링합니다. 기본값: All. |
| Result name lines | Results | Search에서 긴 결과 이름이 사용할 줄 수입니다. Full name은 전부 표시합니다. 기본값: 2 lines. |
| Connect Jackett or Prowlarr | Your own indexer | 이미 운영 중인 Jackett 또는 Prowlarr 서버를 Torznab 소스로 추가해 비공개 트래커까지 검색할 수 있습니다. |

## Settings

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Stop Maglev | General | 확인 후 모든 다운로드를 멈추고 Maglev를 닫습니다. Maglev를 다시 열 때까지 다운로드는 멈춘 상태로 남습니다. |

## Sites that use your account

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Add a site | General | Maglev가 다운로드에 로그인을 사용할 사이트를 추가합니다. youtube.com 같은 주소를 입력하세요. |
| Use a cookies file | General | 쿠키 파일 가져오기를 펼칩니다. 컴퓨터에서 cookies.txt를 내보내고 휴대폰으로 보낸 뒤, Maglev 브라우저에서 로그인되지 않는 사이트를 위해 여기서 가져오세요. 파일은 이 휴대폰에 암호화되어 보관되며 백업되지 않습니다. |

## Speed and sharing

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Boost mode | Boost | Wi-Fi와 모바일 데이터를 함께 사용해 다운로드를 빠르게 합니다. 기본값: Off. 배터리와 모바일 데이터를 더 쓰며, 한도에 닿거나 로밍 중이거나 VPN이 켜져 있으면 멈춥니다. |
| Mobile data limit | Boost mode | Boost mode가 멈추기 전까지 쓸 수 있는 모바일 데이터 양을 정합니다. 기본값: 1 GB. 50 MB~1 TB에서 고르거나 한도를 꺼서 No limit으로 두세요. |
| Count data used | Boost mode | 모바일 데이터 한도를 하루 또는 한 달 단위로 셀지 고릅니다. 기본값: Per day. 한도가 설정된 경우에만 표시됩니다. |
| Month starts on | Boost mode | 요금제가 갱신되는 날을 정해 월별 집계가 그날 초기화되게 합니다. 기본값: 1. 한도가 월 단위일 때만 표시됩니다. |
| Only while charging | Boost mode | 휴대폰이 충전 중이 아닐 때 Boost mode를 일시정지합니다. 기본값: Off. |
| Download limit | Speed | 다운로드 속도를 제한하거나 No limit으로 둡니다. 기본값: No limit. |
| Upload limit | Speed | 공유에 쓰는 업로드 속도를 제한하거나 No limit으로 둡니다. 기본값: No limit. |
| Connections per torrent | Speed | 토렌트 하나가 사용할 수 있는 피어 연결 수를 정합니다. 기본값: 60. 10~500 사이의 정수를 입력하세요. |
| Active downloads | Queue | 동시에 다운로드할 토렌트 수를 정합니다. 초과한 토렌트는 대기열에서 기다립니다. 기본값: 3. 1~100 사이의 수를 입력하세요. |
| Stop a stuck torrent after | Queue | 아무도 찾지 못한 토렌트를 이 시간이 지나면 멈추고 대기열의 자리를 비웁니다. 기본값: 10 min. Never를 고르면 시간 제한 없이 기다립니다. |
| Sharing at once | Queue | 동시에 공유할 완료 토렌트 수를 정합니다. 기본값: 3. 1~100 사이의 수를 입력하세요. |
| Stop when done | Queue | 완료된 토렌트를 공유하지 않고 멈춥니다. 기본값: Off. 아래 두 한도는 자체 옵션에서 계속 공유하도록 설정한 토렌트에 여전히 적용됩니다. |
| Share until I have uploaded this many times the size | Queue | 토렌트 크기의 이 배수만큼 업로드한 뒤 공유를 멈춥니다. 기본값: ×1.5. Unlimited는 비율 한도를 끄고, 1은 한 번 전체를 공유한다는 뜻입니다. |
| Share for at most | Queue | 이 시간이 지나면 토렌트 공유를 멈춥니다. 기본값: 6 hours. Unlimited는 시간 한도를 끕니다. |

## Stats

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Stats | App | Stats를 엽니다: 주·월·연·전체 기간에 다운로드한 양을 Overview, Cargo, Saved, Speed, Blocker, Records로 보여 줍니다. |
| Forget Stats history | App | Stats에서 기록된 모든 다운로드, 일별·월별 합계를 제거합니다. 다운로드한 파일은 남습니다. 되돌릴 수 없습니다. |
| Year in review | App | 12월 1일부터 1월 31일까지 제공되는 Year in review 카드로, 표시할 내용을 고르고 공유합니다. 그해에 완료된 다운로드가 하나 이상 필요합니다. |
| Share year card | App | 표시할 내용을 고른 뒤 Android 공유 시트로 연간 카드를 이미지로 공유합니다. |
| Keep stats | App | 이 휴대폰에서 새 다운로드를 Stats에 계속 집계합니다. 끄면 새 집계를 멈추고, 보관된 것은 잊기 전까지 남습니다. 기본값: On. |

## Storage

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Download folder | General | 완료된 다운로드가 저장되는 위치를 보여 줍니다. 기본값: Download/Maglev. |
| Change folder | General | Android의 폴더 선택기를 열어 다른 다운로드 폴더를 고릅니다. 새 다운로드는 그곳으로 가고 이미 저장된 파일은 그대로 남습니다. |
| Use default folder | General | 기본 다운로드 폴더로 되돌립니다. 직접 고른 폴더가 있을 때만 표시됩니다. |
| Sort by type | General | 새 다운로드를 Videos나 Music 같은 유형별 폴더에 넣습니다. 기본값: On. |
| Type folders | Type folders | 유형별 폴더 이름을 바꿀 수 있습니다: Videos, Music, Documents, Archives, Apps, Images, Other. Sort by type이 꺼져 있으면 행이 비활성화됩니다. |
| Saved folders | General | 다운로드 하나에 고른 폴더를 Save to 카드에 준비해 둡니다. 하나를 제거해도 파일은 있던 자리에 남습니다. 하나를 다시 고르거나 목록을 비우세요. |
| Hide from gallery | General | Maglev의 다운로드를 휴대폰의 사진·동영상 앱에서 숨깁니다. 기본값: Off. |

## Storage · Saved folders

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Clear all | General | 확인 후 저장된 폴더 목록을 비웁니다. 파일은 있던 자리에 남습니다. |

## Subtitle sources

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Subtitle sources | General | 각 자막 소스를 스위치, 찾는 언어, Maglev가 끈 경우의 안내와 함께 보여 줍니다. |

## Subtitles

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Subtitles | General | 동영상에서 Find subtitles를 표시합니다. 끄면 아래의 모든 옵션이 흐려지고 조회가 멈춥니다. 기본값: On. |
| Get subtitles for new videos | General | Maglev가 열려 있는 동안 새 동영상의 자막을 설정한 언어로 가져옵니다. 켜면 먼저 묻는데, 동영상 이름이 소스로 전송되기 때문입니다. 기본값: Off. |
| Languages | Looking for | Languages 화면에서 Maglev가 찾을 언어를 순서대로 정합니다. 기본값: 비어 있음, 휴대폰 설정을 따름. |
| Hearing impaired | Looking for | 소리를 설명하는 자막을 다른 자막 옆에 보여 줄지, 선호할지, 피할지 고릅니다. 기본값: Show both. |
| Subtitle sources | Where from | 자막 소스 목록을 열어 각 소스를 켜거나 끕니다. |
| OpenSubtitles | Where from | OpenSubtitles를 열어 API 키를 추가하고 일일 다운로드 한도를 높이기 위해 로그인할 수 있습니다. |
| Subtitle privacy | General | 자막 조회가 동영상 파일 이름과 파일 지문을 사용하는 소스로 전송하며, Find subtitles를 누르기 전에는 아무것도 전송되지 않는다는 안내입니다. |

## Tips

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Tips | App | Tips 모음을 엽니다: 주제별 짧은 사용법 카드를 하나씩 보여 주고 멈춘 곳을 기억합니다. |

## Updates

| 옵션 | 섹션 | 참고 |
|---|---|---|
| App version | App | 이 휴대폰의 Maglev 버전을 보여 주며, 새 버전이 있으면 Update available 배지가 붙습니다. |
| Check for updates | App | GitHub에서 지금 새 버전을 확인하고 결과를 행 아래에 보여 줍니다. 매일 확인을 기다리고 싶지 않을 때 사용하세요. |
| When an update is found | App | 새 버전을 찾았을 때 할 일을 고릅니다: 알려 주기, Wi-Fi에서 다운로드 후 묻기, 자동 설치. 기본값: Download on Wi-Fi, then ask. |
| Check for updates another way | App | 일반적인 서명 확인이 실패하면 GitHub 릴리즈 목록을 직접 확인합니다. 평소 확인이 실패했을 때만 사용하세요. Maglev가 먼저 묻고 찾은 내용을 기억하지 않습니다. |
| Check automatically | App | 하루에 한 번 GitHub에 최신 버전을 묻습니다. 기본값: On. |
| Update lists automatically | Lists | 필터 목록, 검색 소스, 트래커를 하루에 한 번 업데이트합니다. 기본값: On. |
| Filter lists | Lists | 광고·추적기 필터 목록이 마지막으로 업데이트된 시각과 Check now 버튼을 보여 줍니다. 광고가 통과하거나 페이지가 깨져 보이면 Check now를 누르세요. |
| Search sources and trackers | Lists | 검색 소스와 트래커 목록이 마지막으로 업데이트된 시각과 Check now 버튼을 보여 줍니다. 검색에서 소스가 빠지거나 토렌트가 피어를 찾지 못하면 Check now를 누르세요. |
| Show new features after updates | App | 업데이트 후 새 기능에 대한 짧은 카드를 보여 줍니다. 기본값: On. |

## Video sites

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Update automatically | Video support | Wi-Fi에서 하루에 한 번 백그라운드로 동영상 사이트 리더를 업데이트합니다. 기본값: On. 리더가 오래되면 일부 사이트가 작동을 멈춥니다. |
| Update on mobile data | Video support | 매일 리더 업데이트가 Wi-Fi뿐 아니라 모바일 데이터도 사용하게 합니다. 기본값: Off. 업데이트를 Wi-Fi로 제한하려면 끄세요. |
| Video reader | Video support | 리더의 버전과 마지막 확인 시각을 Check now 버튼과 함께 보여 줍니다. 아래 줄은 마지막 확인이 업데이트하지 못한 이유를 알려 줍니다. |
| When you share a link | General | 동영상 링크를 공유했을 때 할 일을 고릅니다: 카드 보여 주기 또는 바로 다운로드. 기본값: Show the card. Ask each time for video quality가 켜져 있으면 동영상 링크는 여전히 카드를 엽니다. |
| Save as | General | 동영상 링크를 Video 또는 Audio로 저장할지 고릅니다. 기본값: Video. 음악 사이트 링크는 항상 Audio로 시작합니다. |
| Audio quality | General | Maglev가 받을 최고 오디오 비트레이트를 정합니다. 양끝은 Best와 Smallest입니다. 기본값: Best. |
| Audio format | General | 오디오 저장 방식을 정합니다: Best quality, Original, Opus, M4A, MP3. 기본값: Best quality. |
| MP3 bitrate | General | MP3 저장의 비트레이트 또는 소리에 맞추는 Variable을 정합니다. 기본값: Variable. 오디오 형식이 MP3일 때만 표시됩니다. |
| Lyrics | General | 찾을 수 있으면 노래 가사를 오디오 파일 옆과 파일 안에 저장합니다. 기본값: On. 사이트에 가사가 없으면 노래 제목, 아티스트, 앨범, 길이를 LRCLIB로 보내며, 비공개 동영상은 절대 보내지 않습니다. |
| Video quality | General | Maglev가 받을 최대 동영상 높이 또는 Ask each time을 정합니다. 기본값: 1080p. 이 높이나 그보다 가까운 낮은 높이를 고르며, HDR 버전은 자동으로 고르지 않습니다. |
| Sound language | General | 음성이 여러 개인 동영상의 음성 트랙을 Original 또는 휴대폰 언어로 고릅니다. 기본값: Original. 휴대폰 언어 트랙이 없으면 원본을 받습니다. |
| Save extras in the video | General | 저장한 동영상 안에 제목, 채널, 날짜, 커버, 챕터, 선택한 자막을 넣습니다. 기본값: On. 자막은 별도 파일로도 저장됩니다. |
| Playlists get their own folder | General | 재생 목록이나 앨범을 이름이 같은 폴더에 저장합니다. 기본값: On. |
| Number files in playlist order | General | 각 파일을 01 - Title처럼 재생 목록에서의 순번으로 시작합니다. 기본값: On. |
| Sites that use your account | General | 로그인한 사이트를 열어, 계정이 필요한 동영상에 Maglev가 계정을 사용할 수 있게 합니다. |
| Video sites | General | 동영상·음악 사이트 링크의 기본값으로, 공유와 화질부터 재생 목록과 리더까지 다룹니다. |

## Watches

| 옵션 | 섹션 | 참고 |
|---|---|---|
| Download from risky sources | General | 위험한 소스에만 있는 새 사본에 대해 워치 알림이 Download를 제공하게 합니다. 끄면 그 사본의 경고가 붙은 Search가 대신 열리며, Warn about risky sources가 켜져 있지 않으면 스위치가 비활성화됩니다. |
| Use mobile data | General | 이 워치가 모바일 데이터로 확인하게 합니다. 끄면 Wi-Fi만 사용합니다. 기본값: Off. |
| Check every | General | 이 워치가 새 사본을 확인하는 주기입니다. 기본값: 6 hours. |
| Watches | General | 내 워치 목록으로, 각각 필터, 마지막 확인, 마지막 새 사본, Pause·Delete가 함께 표시됩니다. 제목을 검색하고 Watch를 눌러 추가하세요. |
