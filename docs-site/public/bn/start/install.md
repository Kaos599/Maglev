# Android-এ Maglev ইনস্টল করুন

_Android 7.0 বা তার পরের ভার্সনে এক মিনিটেরও কম সময়ে Maglev ইনস্টল করুন, আপনার ফোনের আর্কিটেকচারের জন্য সঠিক APK বাছুন, সাইনিং কী যাচাই করুন আর আপডেটে থাকুন।_

**সংক্ষেপে:** Maglev-v1.7-universal.apk ডাউনলোড করুন (যেকোনো Android 7.0+ ফোনে চলে), এটি খুলে **ইনস্টল**-এ ট্যাপ করুন। ফ্রি, ওপেন সোর্স, আর কোনো অ্যাকাউন্ট লাগে না।

## 4 ধাপে ইনস্টল

1. [Maglev ডাউনলোড পেজ](https://harshdayal.dev/maglev#install) বা [GitHub-এ সর্বশেষ রিলিজ](https://github.com/Kaos599/Maglev/releases/latest) খুলুন।
2. আপনার ফোনের জন্য প্রস্তাবিত APK ডাউনলোড করুন (বেশিরভাগ ফোনে `arm64-v8a`; নিশ্চিত না হলে `universal` বেছে নিন)।
3. ডাউনলোড করা ফাইলটি খুলে **ইনস্টল**-এ ট্যাপ করুন। Android চাইলে আপনার ব্রাউজার বা ফাইল ম্যানেজারকে সেই সোর্স থেকে অ্যাপ ইনস্টল করার অনুমতি দিন।
4. **Maglev** খুলে প্রথমবারের স্ক্রিনগুলো অনুসরণ করুন, নোটিফিকেশনের অনুমতি দিন আর ডাউনলোড ফোল্ডার বেছে নিন।

## শুধু অফিসিয়াল সোর্সে ভরসা করুন

Maglev কেবল [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) বা [harshdayal.dev/maglev](https://harshdayal.dev/maglev) থেকে ইনস্টল করুন।

Maglev ফোন, ট্যাবলেট, Chromebook ও এমুলেটরের জন্য Android 7.0 ও তার পরের ভার্সনের একটি Android অ্যাপ। Android অ্যাপটিই একমাত্র অফিসিয়াল Maglev।

## আপডেট

নতুন রিলিজ ইনস্টল করতে Maglev-এর ভেতরে **সেটিংস → আপডেট → আপডেট দেখুন** খুলুন। ভিডিও সাপোর্ট (yt-dlp) Wi-Fi-তে আলাদাভাবে আপডেট হয়, **সেটিংস → ভিডিও সাইট**-এর অধীনে।

## উন্নত অপশন

  ### কোন APK ফাইলটি বাছব? (ছোট ডাউনলোড চাইলে)

GitHub-এর প্রতিটি রিলিজে চারটি ফাইল থাকে। বর্তমান ভার্সন: **1.7**।

        ফাইল
        এটি যার জন্য বাছুন

      - `Maglev-v1.7-arm64-v8a.apk`: Most phones from the last six years
- `Maglev-v1.7-armeabi-v7a.apk`: Older 32-bit phones
- `Maglev-v1.7-x86_64.apk`: Chromebooks and emulators
- `Maglev-v1.7-universal.apk`: Any device, if you are not sure

  ### Obtainium দিয়ে স্বয়ংক্রিয় আপডেট

Obtainium ব্যবহার করলে রিলিজগুলো স্বয়ংক্রিয়ভাবে ট্র্যাক করতে এই রিপোজিটরি URL যোগ করুন:

  ```
https://github.com/Kaos599/Maglev
```

  ### ফাইলটি আসল কিনা যাচাই করুন (SHA-256 ফিঙ্গারপ্রিন্ট)

প্রতিটি অফিসিয়াল Maglev APK একই সার্টিফিকেট দিয়ে সাইন করা হয়। এর SHA-256 ফিঙ্গারপ্রিন্ট:

  ```
c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4
```

GitHub রিলিজ পেজের SHA256SUMS-এর সঙ্গে ফাইলের হ্যাশও মিলিয়ে দেখতে পারেন, অথবা apksigner verify --print-certs &lt;file.apk&gt; চালাতে পারেন।
