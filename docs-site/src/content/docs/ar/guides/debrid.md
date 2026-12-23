---
title: "خدمات Debrid مع Maglev"
description: "اربط حسابك في TorBox أو AllDebrid أو Real-Debrid أو Offcloud لتحويل التورنتات إلى تنزيلات مباشرة داخل Maglev من دون مشاركة الأقران."
sidebar:
  order: 16
---

<div class="maglev-tldr">
  <strong>إجابة سريعة:</strong> اربط حسابك في <strong>Settings → Debrid services</strong>، ثم اختر <strong>Debrid</strong> عند إضافة تورنت.
</div>

خدمة **debrid** تنزّل التورنت على خوادمها ثم تعطيك الملفات عبر رابط مباشر سريع. وهي خدمة مدفوعة تشترك فيها بنفسك. ويعمل Maglev بالطريقة نفسها من دونها.

## ربط خدمة

1. افتح **Settings → Debrid services**.
2. فعّل **Use debrid**.
3. اضغط خدمة تحت **Services**: **TorBox** أو **AllDebrid** أو **Real-Debrid** أو **Offcloud**.
4. سجّل الدخول على موقع الخدمة بالرمز أو PIN الذي يعرضه Maglev، أو ألصق مفتاح API.

كل خدمة debrid في Maglev معلّمة تجريبية. وتحتاج كل واحدة إلى خطة مدفوعة لديها تسمح بالوصول من التطبيقات، وقد لا تعمل مع كل حساب. تعمل حسابات TorBox Free على موقع TorBox؛ وخطة TorBox المدفوعة تتيح لـMaglev استخدامها.

## إضافة تورنت مع debrid

عند تفعيل **Use debrid**، يعرض Add torrent اختيارًا بين **Direct** و**Debrid · \<service\>**. **Direct** ينزّل من أشخاص يشاركون التورنت؛ و**Debrid** يطلب من الخدمة جلبه ثم يحفظ الملفات على هاتفك.

تحت **Settings → Debrid services → Adding torrents**:

- **Default for new torrents** هو الاختيار الذي يبدأ عليه Add torrent. ويمكنك تغييره لكل تورنت.
- **If the service doesn't have it** يختار ما يحدث عندما لم تخزّن الخدمة التورنت بعد: **Ask** أو **Fetch it there** (يستخدم أحد التنزيلات النشطة في حسابك) أو **Download directly**.
- **Remove from the service after download** يحرّر مساحة حسابك عندما تصل الملفات إلى هاتفك.

## الخصوصية

ترى الخدمة كل تورنت ترسله إليها وعنوان IP الخاص بك. ويرى الأقران الخدمة لا أنت. ومع Debrid لا يُبحث عن رابط الماجنت عبر الأقران.

## الحدود

- يمكن لخدمة debrid أن ترفض تورنتًا، أو تنفد أماكنها، أو تتعطّل. ويعرض Maglev التنزيل مباشرةً بدلًا من ذلك.
- قطع اتصال خدمة يوقف التنزيلات التي تستخدمها. وتبقى الملفات غير المكتملة في تنزيلاتك ولا يُحذف شيء.
- Debrid يعالج التورنتات. أما روابط الملفات والفيديو فتنزل بالطريقة المعتادة.
