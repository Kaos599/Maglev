# One search check page

Inside one open sheet in [Search site checks](../search-site-checks/), each finished check page counts once. A normal page resets the count. The fourth consecutive check or 60 seconds stops the WebView. A stopped attempt cannot pass from a late reply. Only Try again starts another attempt. Close and Open site leave the sheet without reporting success.

The sheet implements Report and Normal in onMessage, Timeout in the opening effect, Pass in check, Retry in retry and Leave in close or openSite. The search contract exercises these callbacks with native calls stubbed.
