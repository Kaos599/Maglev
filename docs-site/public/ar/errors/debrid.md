# رسائل أخطاء Debrid

_إصلاح رسائل الخطأ عند إرسال التورنتات عبر TorBox أو AllDebrid أو Real-Debrid أو Offcloud، بما في ذلك مفاتيح API والخطط المنتهية والمهام الفاشلة._

رسائل تظهر عندما توقف خدمة Debrid تورنتًا أو ترفضه. ويمكن لكل مهمة متوقفة الرجوع إلى التنزيل المباشر. وتستخدم الرسائل TorBox كخدمة مثال؛ وتظهر خدمتك باسمها.

ذات صلة: [خدمات Debrid](/maglev/docs/guides/debrid)

## الرسائل

### TorBox signed you out

سجّلت TorBox خروجك. سجّل الدخول مجددًا للمتابعة.

الرمز: DEBRID_SIGN_IN

### TorBox wants to confirm this sign-in

افتح البريد الذي أرسلته TorBox، ثم حاول مجددًا.

الرمز: DEBRID_CONFIRM

### TorBox has closed this account

افصل الحساب، أو نزّل الملف مباشرة بدلًا من ذلك.

الرمز: DEBRID_ACCOUNT_CLOSED

### Your TorBox plan doesn't allow this

نزّله مباشرة بدلًا من ذلك.

الرمز: DEBRID_PLAN

### Your TorBox plan can't be used from apps

نزّله مباشرة، أو انتقل إلى خطة TorBox مدفوعة.

الرمز: DEBRID_PLAN_NO_APPS

### Too big for your TorBox plan

يتجاوز هذا التورنت حدّ الحجم في خطة TorBox لديك. نزّله مباشرة بدلًا من ذلك.

الرمز: DEBRID_TOO_LARGE

### Your TorBox account is full

كل تنزيلاتها النشطة قيد الاستخدام. حاول مجددًا عند اكتمال أحدها.

الرمز: DEBRID_LIMIT

### You've used today's TorBox download allowance

حاول لاحقًا، أو نزّله مباشرة.

الرمز: DEBRID_QUOTA

### TorBox isn't answering

سيحاول Maglev مجددًا من تلقاء نفسه.

الرمز: DEBRID_UNAVAILABLE

### TorBox couldn't fetch this torrent

ربما لا يوجد من يشاركه.

الرمز: DEBRID_FAILED

### TorBox refused this torrent

نزّله مباشرة بدلًا من ذلك.

الرمز: DEBRID_REFUSED

### TorBox doesn't allow this network

أوقف VPN أو جرّب شبكة أخرى.

الرمز: DEBRID_NETWORK_REFUSED

### This torrent is no longer on TorBox

أُزيل هناك.

الرمز: DEBRID_GONE

### This was sent with another TorBox account

أرسله مجددًا بالحساب الذي تستخدمه الآن.

الرمز: DEBRID_OTHER_ACCOUNT

### TorBox had a problem

حدث خطأ ما. حاول مجددًا، أو نزّله مباشرة.

الرمز: DEBRID_UNKNOWN
