---
title: "خطأ: لم يبدأ المُنزِّل"
description: "إصلاح خطأ لم يبدأ المُنزِّل في Maglev على Android، مع فحوص خطوة بخطوة لقلة التخزين والتحديثات السيئة والأذونات وملفات APK الرسمية."
sidebar:
  order: 4
---

يعرض Maglev رسالة **The downloader didn't start** عندما يتعذّر على المُنزِّل المدمج تحميله أو تشغيله. ولا يعرض Maglev أبدًا تقدم تنزيل وهميًا في هذه الحالة.

## ما الذي تجربه

1. اضغط على **Start the downloader** (أو **Retry**) في الشاشة.
2. إذا ذكر الخطأ التخزين أو الأذونات، فاضغط على **Pick folder again** واختر `Download/Maglev` أو مجلدًا آخر قابلًا للكتابة.
3. أعد تشغيل هاتفك وافتح Maglev مجددًا.
4. أعد تثبيت أحدث ملف APK يطابق هاتفك من [GitHub Releases](https://github.com/Kaos599/Maglev/releases/latest) (`arm64-v8a` لمعظم الهواتف، أو `armeabi-v7a` للهواتف الأقدم ذات 32 بت، أو `universal`).

إذا استمر الفشل، اضغط على **Copy details** إن ظهر واتبع [الإبلاغ عن خطأ](/maglev/docs/troubleshooting/report-a-bug).
