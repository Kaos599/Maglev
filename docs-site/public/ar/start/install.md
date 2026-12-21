# تثبيت Maglev على Android

_ثبّت Maglev على Android 7.0 أو أحدث في أقل من دقيقة، واختر ملف APK المناسب لمعمارية هاتفك، وتحقق من مفتاح التوقيع، وابقَ محدّثًا._

**إجابة سريعة:** نزّل Maglev-v1.7-universal.apk (يعمل على أي هاتف بنظام Android 7.0 أو أحدث)، وافتحه، واضغط على **Install**. مجاني ومفتوح المصدر ولا يحتاج إلى حساب.

## التثبيت في 4 خطوات

1. افتح [صفحة تنزيل Maglev](https://harshdayal.dev/maglev#install) أو [أحدث إصدار على GitHub](https://github.com/Kaos599/Maglev/releases/latest).
2. نزّل ملف APK الموصى به لهاتفك (تستخدم معظم الهواتف `arm64-v8a`؛ وإذا لم تكن متأكدًا فاختر `universal`).
3. افتح الملف الذي نزّلته واضغط على **Install**. إذا طلب Android ذلك، فاسمح لمتصفحك أو مدير الملفات بتثبيت التطبيقات من هذا المصدر.
4. افتح **Maglev** واتبع شاشات التشغيل الأولى للسماح بالإشعارات واختيار مجلد التنزيل.

## اعتمد على المصادر الرسمية فقط

ثبّت Maglev فقط من [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) أو [harshdayal.dev/maglev](https://harshdayal.dev/maglev).

Maglev تطبيق Android للهواتف والأجهزة اللوحية وأجهزة Chromebook والمحاكيات، على Android 7.0 أو أحدث. تطبيق Android هو Maglev الرسمي الوحيد.

## التحديثات

افتح **Settings → Updates → Check for updates** داخل Maglev لتثبيت الإصدارات الجديدة. يُحدَّث دعم الفيديو ⁦(yt-dlp)⁩ بشكل منفصل على Wi-Fi من **Settings → Video sites**.

## خيارات متقدمة

  ### أي ملف APK أختار؟ (تنزيلات أصغر)

يتضمن كل إصدار على GitHub أربعة ملفات. الإصدار الحالي: **1.7**.

        الملف
        اختر هذا من أجل

      - `Maglev-v1.7-arm64-v8a.apk`: Most phones from the last six years
- `Maglev-v1.7-armeabi-v7a.apk`: Older 32-bit phones
- `Maglev-v1.7-x86_64.apk`: Chromebooks and emulators
- `Maglev-v1.7-universal.apk`: Any device, if you are not sure

  ### التحديث التلقائي باستخدام Obtainium

إذا كنت تستخدم Obtainium، فأضف عنوان هذا المستودع لتتبع الإصدارات تلقائيًا:

  ```
https://github.com/Kaos599/Maglev
```

  ### تأكد من أن الملف أصلي (بصمة SHA-256)

كل ملف APK رسمي من Maglev موقّع بالشهادة نفسها. بصمة SHA-256 الخاصة به هي:

  ```
c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4
```

يمكنك أيضًا مقارنة تجزئة الملف بقيمة SHA256SUMS في صفحة الإصدار على GitHub، أو تشغيل apksigner verify --print-certs &lt;file.apk&gt;.
