---
title: "الإشعارات والعمل في الخلفية"
description: "أبقِ التنزيلات مستمرة والشاشة مغلقة، واختر شكل الإشعارات، واستخدم أدوات التحكم من الإشعار ومن لوحة الإعدادات السريعة في Android."
sidebar:
  order: 20
---

يشغّل Maglev التنزيلات في خدمة أمامية مع إشعار دائم. ويطلب Android ذلك الإشعار لاستمرار العمل عند مغادرة التطبيق أو إطفاء الشاشة.

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/notifications-and-background-01.webp" alt="إعدادات الإشعارات: معاينة إشعار الملخص مع Pause all وStop Maglev، واختيار One summary وOne per download، وOwn notification for big downloads، وFinished-download alerts، وLive progress in status bar." width="540" height="1200" loading="lazy" />
</figure>
## اختيار شكل الإشعارات

افتح **Settings → Notifications**:

- **How downloads look in notifications**: **One summary** يضع كل شيء في إشعار واحد بشريط تقدم واحد. و**One per download** يمنح كل تنزيل شريطه الخاص، مع Pause وCancel، حتى خمسة تنزيلات.
- **Own notification for big downloads**: التنزيلات التي تتجاوز 1 GB تحصل على إشعار خاص بها عندما تستخدم One summary.
- **Finished-download alerts**: يفتح إعدادات إشعارات Android لصوت الانتهاء ولافتته.
- **Live progress in status bar** (Android 16 فأحدث): يفتح إعدادات Live Updates في Android.

تعرض المعاينة على الشاشة كل اختيار كما سيبدو.

## أدوات التحكم في الإشعار

يحمل الإشعار الدائم حتى ثلاثة إجراءات:

- **Pause all** يوقف كل تنزيل جارٍ.
- **Resume all** يبدأ التنزيلات التي أوقفها Pause all. أما التنزيل الذي أوقفته أنت فيبقى موقوفًا.
- **Stop Boost mode** يظهر أثناء عمل Boost.
- **Stop Maglev** يغلق العمل في الخلفية حتى تفتح التطبيق مرة أخرى.

وأداة الإعدادات السريعة تفعل الشيء نفسه بلمسة: إيقاف الكل مؤقتًا أثناء عمل شيء، أو الاستئناف الكلي أثناء توقفه، أو فتح Maglev عند عدم تشغيل شيء.

## إبقاء التنزيلات مستمرة

إذا توقفت التنزيلات عند إطفاء الشاشة:

1. اسمح بالإشعارات لـMaglev. من دونها قد يوقف Android العمل في الخلفية أبكر.
2. افتح **Settings → Apps → Maglev → Battery** في Android واضبطه على **Unrestricted**.
3. إذا أضافت شركة هاتفك قاتل تطبيقات خاصًا بها، فابحث عنه على [dontkillmyapp.com](https://dontkillmyapp.com).
4. تحقق من أن قاعدة إيقاف لا تمسك التنزيل (Wi-Fi only أو VPN only أو البطارية أو الجدول).

سحب Maglev من Recents لا يوقف التنزيلات النشطة. أما **Stop Maglev** فيوقفها. راجع [تتوقف التنزيلات في الخلفية](/maglev/docs/troubleshooting/background) للقائمة الكاملة.

## بعد إعادة التشغيل

**Resume after restart** في **Settings → Adding and finishing** يحدّد هل يستأنف Maglev التنزيلات بعد إعادة تشغيل هاتفك. و**Close when done** يتيح لـMaglev أن يُغلق نفسه عندما ينتهي كل شيء.
