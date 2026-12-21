# Android پر Maglev انسٹال کریں

_Android 7.0 یا اس سے نئی پر Maglev ایک منٹ سے کم میں انسٹال کریں، اپنے فون کے آرکیٹیکچر کے لیے درست APK چنیں، دستخطی کلید کی تصدیق کریں اور اپ ڈیٹ رہیں۔_

**فوری جواب:** Maglev-v1.7-universal.apk ڈاؤن لوڈ کریں (کسی بھی Android 7.0 یا اس سے نئی فون پر چلتی ہے)، اسے کھولیں اور **انسٹال کریں** پر ٹیپ کریں۔ مفت، اوپن سورس، اور کسی اکاؤنٹ کی ضرورت نہیں۔

## 4 مراحل میں انسٹال کریں

1. [Maglev ڈاؤن لوڈ صفحہ](https://harshdayal.dev/maglev#install) یا [GitHub پر تازہ ترین ریلیز](https://github.com/Kaos599/Maglev/releases/latest) کھولیں۔
2. اپنے فون کے لیے تجویز کردہ APK ڈاؤن لوڈ کریں (زیادہ تر فون `arm64-v8a` استعمال کرتے ہیں؛ اگر آپ کو شک ہو تو `universal` چنیں)۔
3. ڈاؤن لوڈ شدہ فائل کھولیں اور **انسٹال کریں** پر ٹیپ کریں۔ اگر Android پوچھے تو اپنے براؤزر یا فائل مینیجر کو اُس ذریعے سے ایپس انسٹال کرنے دیں۔
4. **Maglev** کھولیں اور پہلی بار کھلنے والی اسکرینوں کی پیروی کریں تاکہ نوٹیفکیشنز کی اجازت دیں اور اپنا ڈاؤن لوڈ فولڈر چنیں۔

## صرف سرکاری ذرائع پر اعتماد کریں

Maglev صرف [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) یا [harshdayal.dev/maglev](https://harshdayal.dev/maglev) سے انسٹال کریں۔

Maglev فونز، ٹیبلٹس، Chromebooks اور ایمولیٹرز کے لیے ایک Android ایپ ہے، Android 7.0 اور اس کے بعد پر۔ Android ایپ ہی واحد سرکاری Maglev ہے۔

## اپ ڈیٹس

نئی ریلیزز انسٹال کرنے کے لیے Maglev کے اندر **ترتیبات → اپ ڈیٹس → اپ ڈیٹس چیک کریں** کھولیں۔ ویڈیو سپورٹ ⁦(yt-dlp)⁩ Wi-Fi پر **ترتیبات → ویڈیو سائٹس** کے تحت الگ سے اپ ڈیٹ ہوتی ہے۔

## اعلی درجے کے اختیارات

  ### مجھے کون سی APK فائل چننی چاہیے؟ (چھوٹے ڈاؤن لوڈز)

GitHub پر ہر ریلیز میں چار فائلیں شامل ہوتی ہیں۔ موجودہ ورژن: **⁦1.7⁩**۔

        فائل
        اس کے لیے چنیں

      - `Maglev-v1.7-arm64-v8a.apk`: Most phones from the last six years
- `Maglev-v1.7-armeabi-v7a.apk`: Older 32-bit phones
- `Maglev-v1.7-x86_64.apk`: Chromebooks and emulators
- `Maglev-v1.7-universal.apk`: Any device, if you are not sure

  ### Obtainium کے ساتھ خودکار اپ ڈیٹ

اگر آپ Obtainium استعمال کرتے ہیں تو ریلیزز خودکار ٹریک کرنے کے لیے یہ ریپازٹری URL شامل کریں:

  ```
https://github.com/Kaos599/Maglev
```

  ### تصدیق کریں کہ فائل اصل ہے (SHA-256 فنگر پرنٹ)

ہر سرکاری Maglev APK ایک ہی سرٹیفکیٹ سے دستخط شدہ ہے۔ اس کا SHA-256 فنگر پرنٹ یہ ہے:

  ```
c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4
```

آپ GitHub ریلیز صفحے پر SHA256SUMS سے فائل کا ہیش بھی موازنہ کر سکتے ہیں، یا apksigner verify --print-certs &lt;file.apk&gt; چلا سکتے ہیں۔
