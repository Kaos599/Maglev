---
title: "تحديث Maglev ودعم الفيديو"
description: "حدّث تطبيق Maglev على Android، وجدّد دعم فيديو yt-dlp وقوائم التصفية والمصادر، وتحقّق من الإصدارات الموقّعة، وتحكم في فحوص التحديث التلقائية."
sidebar:
  order: 25
---

<div class="maglev-tldr">
  <strong>إجابة سريعة:</strong> تضم <strong>Settings → Updates</strong> تحديثات التطبيق ودعم الفيديو والقوائم. افحص الآن، أو دع Maglev يفحص مرة واحدة يوميًا.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/updates-01-app.webp" alt="إعدادات التحديثات: إصدار التطبيق 1.7، وCheck for updates (محدّث)، وأوضاع التحديث الثلاثة مع تحديد Download on Wi-Fi، ومفاتيح الفحص التلقائي." width="540" height="1200" loading="lazy" />
</figure>

يتحدّث Maglev بثلاث طرق منفصلة. ولكل منها صفها الخاص في **Settings → Updates**.

## التطبيق

- يعرض **App version** الإصدار الذي تشغّله.
- يبحث **Check for updates** عن إصدار أحدث الآن.
- يحدد **When an update is found** ما يحدث بعد ذلك: **Tell me** أو **Download on Wi-Fi, then ask** أو **Install automatically**.
- يتيح **Check automatically** لـ Maglev الفحص مرة واحدة يوميًا، حتى وهو مغلق.
- يستخدم **Check for updates another way** GitHub مباشرة عندما يتعذّر التحقق من معلومات التحديث الموقّعة. ولا يزال Maglev يفحص الملف قبل تثبيته، وتؤكد أنت التثبيت.
- يشغّل **Show new features after updates** نافذة What's new القصيرة أو يوقفها.

التحديثات موقّعة ويُتحقق منها. وإذا طلب Android السماح بتثبيت التطبيقات من Maglev، فاسمح بذلك لهذا المصدر: لا يثبّت Maglev إلا ما نزّله وتحقّق منه.

ثبّت Maglev فقط من [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) أو [harshdayal.dev/maglev](https://harshdayal.dev/maglev). النسخة التي يبنيها شخص آخر لا تستطيع تحديث نفسها، وتذكر صفحة التحديثات ذلك مع رابط إلى GitHub.

## دعم الفيديو

تغيّر مواقع الفيديو صفحاتها باستمرار، لذا يحدّث Maglev دعم الفيديو الخاص به (yt-dlp) بشكل منفصل:

1. افتح **Settings → Video sites**.
2. يبحث **Check now** عن دعم فيديو أحدث، ويثبّت **Update now** ما يجده.

تستخدم التحديثات التلقائية Wi-Fi فقط. ويتيح **Update on mobile data** لها استخدام باقة بياناتك أيضًا، وقد يستخدم **Update now** اليدوي بيانات الجوال لأنك طلبت ذلك.

## القوائم

قوائم حجب الإعلانات ومصادر البحث والمتعقّبات ملفات منزَّلة، لذا تتحدّث دون تحديث التطبيق:

- يشغّل **Update lists automatically** الفحص اليومي أو يوقفه.
- يعرض **Filter lists** آخر تحديث لها. ويجدّد **Update now** محتواها.
- يفعل **Search sources and trackers** الشيء نفسه لبحث التورنت.

يُعاد محاولة تنزيل قائمة تعذّر تنزيلها لاحقًا، ولا تُطبَّق قائمة معطوبة أبدًا: يحتفظ Maglev بآخر قائمة سليمة.
