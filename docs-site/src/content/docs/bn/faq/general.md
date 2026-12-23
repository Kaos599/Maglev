---
title: "Android-এর জন্য Maglev নিয়ে সাধারণ প্রশ্ন"
description: "Maglev-এর খরচ, নিরাপত্তা, বিজ্ঞাপন, ওপেন সোর্স কোড, সমর্থিত Android ভার্সন, iPhone-এ পাওয়া যায় কি না, অ্যাপ আপডেট আর নতুন ফোনে বদলানো নিয়ে উত্তর।"
sidebar:
  order: 1
---

## Maglev কি ফ্রি? এতে বিজ্ঞাপন বা ট্র্যাকিং আছে?

Maglev GPL-3.0 লাইসেন্সে ফ্রি ও ওপেন সোর্স। Maglev-এ কোনো বিজ্ঞাপন, কোনো অ্যানালিটিক্স নেই, আর কোনো অ্যাকাউন্ট লাগে না।

## Maglev-এর কি iPhone ভার্সন আছে?

Maglev ফোন, ট্যাবলেট, Chromebook ও এমুলেটরের জন্য Android 7.0 ও তার পরের ভার্সনের একটি Android অ্যাপ। Android অ্যাপটিই একমাত্র অফিসিয়াল Maglev।

## Maglev কোন কোন Android ভার্সনে চলে?

Maglev Android 7.0 বা তার পরের ভার্সনে চলে।

## কোন APK ফাইলটি ডাউনলোড করব?

বেশিরভাগ আধুনিক ফোন `arm64-v8a` ব্যবহার করে। পুরোনো 32-বিট ফোনে `armeabi-v7a`, Chromebook ও এমুলেটরে `x86_64`, আর `universal` যেকোনো Android ডিভাইসে চলে। [Maglev ইনস্টল করুন](/maglev/docs/start/install) দেখুন।

## Maglev ইনস্টল করা কি নিরাপদ?

Maglev GitHub-এ ওপেন সোর্স, আর প্রতিটি অফিসিয়াল APK একই সার্টিফিকেট দিয়ে সাইন করা হয়, তাই আপনি এর SHA-256 ফিঙ্গারপ্রিন্ট ও `SHA256SUMS` যাচাই করতে পারেন [Maglev ইনস্টল করুন](/maglev/docs/start/install)-এ।

## নতুন ফোনে আমার Maglev সেটআপ নিয়ে যেতে পারি?

Maglev-এ **সেটিংস → ব্যাকআপ ও রিস্টোর** আছে, যা দিয়ে আপনার সেটিংস এক্সপোর্ট করে নতুন ফোনে নিতে পারেন। API কী কখনও ব্যাকআপে থাকে না।

## Maglev অন্য ডাউনলোডার থেকে কীভাবে আলাদা?

অন্য Android ডাউনলোডারদের সঙ্গে পাশাপাশি Maglev তুলনা করুন [harshdayal.dev/maglev/compare](https://harshdayal.dev/maglev/compare)-এ।

## Maglev-কে আমি কীভাবে সহযোগিতা করব?

GitHub-এ প্রজেক্টটি স্টার দিন, স্পষ্ট বাগ রিপোর্ট করুন, বা [harshdayal.dev/maglev/sponsor](https://harshdayal.dev/maglev/sponsor) দেখুন।
