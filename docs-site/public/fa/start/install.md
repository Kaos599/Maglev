# نصب Maglev روی Android

_Maglev را روی Android 7.0 یا بالاتر در کمتر از یک دقیقه نصب کنید، APK مناسب معماری گوشی‌تان را انتخاب کنید، کلید امضا را بررسی کنید و به‌روز بمانید._

**پاسخ کوتاه:** Maglev-v1.7-universal.apk را دانلود کنید (روی هر گوشی ⁦Android 7.0+⁩ کار می‌کند)، آن را باز کنید و **نصب** را بزنید. رایگان، متن‌باز و بدون نیاز به حساب.

## نصب در ۴ گام

1. [صفحه دانلود Maglev](https://harshdayal.dev/maglev#install) یا [آخرین نسخه در GitHub](https://github.com/Kaos599/Maglev/releases/latest) را باز کنید.
2. APK پیشنهادی گوشی خود را دانلود کنید (بیشتر گوشی‌ها از `arm64-v8a` استفاده می‌کنند؛ اگر مطمئن نیستید `universal` را انتخاب کنید).
3. فایل دانلودشده را باز کنید و **نصب** را بزنید. اگر Android پرسید، به مرورگر یا مدیر فایل خود اجازه نصب برنامه از آن منبع را بدهید.
4. **Maglev** را باز کنید و صفحه‌های اولین اجرا را دنبال کنید تا اعلان‌ها را اجازه دهید و پوشه دانلود را انتخاب کنید.

## فقط به منابع رسمی اعتماد کنید

Maglev را فقط از [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) یا [harshdayal.dev/maglev](https://harshdayal.dev/maglev) نصب کنید.

Maglev یک برنامه Android برای گوشی‌ها، تبلت‌ها، کروم‌بوک‌ها و شبیه‌سازها است، روی Android 7.0 و بالاتر. برنامه Android تنها Maglev رسمی است.

## به‌روزرسانی‌ها

برای نصب نسخه‌های جدید، داخل Maglev به **تنظیمات ← به‌روزرسانی‌ها ← بررسی به‌روزرسانی** بروید. پشتیبانی ویدیو ⁦(yt-dlp)⁩ جداگانه روی Wi-Fi از **تنظیمات ← سایت‌های ویدیو** به‌روز می‌شود.

## گزینه‌های پیشرفته

  ### کدام فایل APK را انتخاب کنم؟ (دانلود کوچک‌تر)

هر نسخه در GitHub شامل چهار فایل است. نسخه کنونی **1.7** است.

        فایل
        برای چه چیزی انتخابش کنم

      - `Maglev-v1.7-arm64-v8a.apk`: Most phones from the last six years
- `Maglev-v1.7-armeabi-v7a.apk`: Older 32-bit phones
- `Maglev-v1.7-x86_64.apk`: Chromebooks and emulators
- `Maglev-v1.7-universal.apk`: Any device, if you are not sure

  ### به‌روزرسانی خودکار با Obtainium

اگر از Obtainium استفاده می‌کنید، این نشانی مخزن را برای پیگیری خودکار نسخه‌ها اضافه کنید:

  ```
https://github.com/Kaos599/Maglev
```

  ### بررسی اصل بودن فایل (اثر انگشت SHA-256)

هر APK رسمی Maglev با همان گواهی امضا شده است. اثر انگشت SHA-256 آن این است:

  ```
c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4
```

همچنین می‌توانید هش فایل را با SHA256SUMS در صفحه نسخه GitHub مقایسه کنید، یا apksigner verify --print-certs &lt;file.apk&gt; را اجرا کنید.
