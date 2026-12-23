---
title: "নোটিফিকেশন ও ব্যাকগ্রাউন্ডে চালানো"
description: "স্ক্রিন বন্ধ থাকলেও ডাউনলোড চালিয়ে যান, নোটিফিকেশন কেমন দেখাবে বাছুন, আর নোটিফিকেশন ও Quick Settings নিয়ন্ত্রণ ব্যবহার করুন।"
sidebar:
  order: 20
---

Maglev একটি ফোরগ্রাউন্ড সার্ভিসে চলমান নোটিফিকেশনসহ ডাউনলোড চালায়। অ্যাপ থেকে বেরিয়ে গেলে বা স্ক্রিন বন্ধ করলে কাজ চালিয়ে যেতে Android ওই নোটিফিকেশন বাধ্যতামূলক করে।

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/notifications-and-background-01.webp" alt="Notifications সেটিংস: Pause all ও Stop Maglev-সহ সারাংশ নোটিশের প্রিভিউ, One summary ও One per download বাছাই, বড় ডাউনলোডের Own notification, Finished-download alerts আর Live progress in status bar।" width="540" height="1200" loading="lazy" />
</figure>

## নোটিফিকেশন কেমন দেখাবে বাছুন

**Settings → Notifications** খুলুন:

- **How downloads look in notifications**: **One summary** সবকিছু এক নোটিফিকেশনে এক প্রগ্রেস বারসহ রাখে। **One per download** প্রতিটি ডাউনলোডকে Pause ও Cancel-সহ নিজের বার দেয়, সর্বোচ্চ পাঁচটির জন্য।
- **Own notification for big downloads**: One summary ব্যবহার করলে 1 GB-এর বেশি ডাউনলোড নিজের নোটিফিকেশন পায়।
- **Finished-download alerts**: শেষ হওয়ার শব্দ আর ব্যানারের জন্য Android-এর নোটিফিকেশন সেটিংস খোলে।
- **Live progress in status bar** (Android 16 ও তার পরে): Android-এর Live Updates সেটিংস খোলে।

স্ক্রিনের প্রিভিউ প্রতিটি পছন্দ দেখায় যেমনটি দেখাবে।

## নোটিফিকেশনের নিয়ন্ত্রণ

চলমান নোটিফিকেশনে সর্বোচ্চ তিনটি কাজ থাকে:

- **Pause all** প্রতিটি চলমান ট্রান্সফার ধরে রাখে।
- **Resume all** Pause all থামানো ট্রান্সফারগুলো শুরু করে। আপনি নিজে পজ করা ডাউনলোড পজই থাকে।
- **Stop Boost mode** Boost চলাকালীন দেখায়।
- **Stop Maglev** আবার অ্যাপ খোলা পর্যন্ত ব্যাকগ্রাউন্ড কাজ বন্ধ করে দেয়।

Quick Settings টাইল এক ট্যাপেই একই কাজ করে: কিছু চললে সবকিছু পজ, পজ থাকলে সব রিজিউম, বা কিছু না চললে Maglev খোলে।

## ডাউনলোড চলতে থাকুক

স্ক্রিন বন্ধ হলে ডাউনলোড থেমে গেলে:

1. Maglev-এর জন্য নোটিফিকেশনের অনুমতি দিন। তা ছাড়া Android ব্যাকগ্রাউন্ড কাজ আরও তাড়াতাড়ি থামিয়ে দিতে পারে।
2. Android-এর **Settings → Apps → Maglev → Battery** খুলে **Unrestricted** সেট করুন।
3. আপনার ফোন নির্মাতা নিজের অ্যাপ-কিলার যোগ করে থাকলে [dontkillmyapp.com](https://dontkillmyapp.com)-এ তা খুঁজুন।
4. দেখুন কোনো পজ নিয়ম (Wi-Fi only, VPN only, ব্যাটারি, সময়সূচি) ট্রান্সফার ধরে রাখেনি কি না।

Recents থেকে Maglev সোয়াইপ করে সরালে সক্রিয় ডাউনলোড থামে না। **Stop Maglev** থামায়। পুরো চেকলিস্টের জন্য [ব্যাকগ্রাউন্ডে ডাউনলোড থেমে যায়](/maglev/docs/troubleshooting/background) দেখুন।

## রিস্টার্টের পরে

**Settings → Adding and finishing**-এ **Resume after restart** ঠিক করে ফোন রিস্টার্টের পর Maglev ডাউনলোড আবার চালু করবে কি না। **Close when done** সব শেষ হলে Maglev-কে নিজে থেকেই বন্ধ হতে দেয়।
